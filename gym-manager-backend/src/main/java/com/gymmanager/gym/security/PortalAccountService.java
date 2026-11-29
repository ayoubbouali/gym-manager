package com.gymmanager.gym.security;

import com.gymmanager.gym.common.ApiException;
import com.gymmanager.gym.domain.Member;
import com.gymmanager.gym.domain.MemberAccount;
import com.gymmanager.gym.domain.MemberDevice;
import com.gymmanager.gym.repository.MemberAccountRepository;
import com.gymmanager.gym.repository.MemberDeviceRepository;
import com.gymmanager.gym.repository.MemberRepository;
import com.gymmanager.gym.rules.Rules;
import com.gymmanager.gym.settings.ClubConfig;
import com.gymmanager.gym.settings.RegionalCatalog;
import com.gymmanager.gym.settings.SettingsService;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Member area accounts: the club creates an access from the member card and sends a temporary code by WhatsApp;
 * the member signs in with their phone (compared in E.164) and that code, then chooses a password.
 * One session and one registered device per account: a sign-in from another device uses the account's free device
 * change, then needs the club's approval.
 */
@Service
@Transactional
public class PortalAccountService {
    static final Duration CODE_VALIDITY = Duration.ofHours(72);

    public enum AccessStatus { NONE, PENDING, ACTIVE }

    /**
     * {@code PENDING}: created, but the member has not chosen a password yet. {@code pendingDevice}: a device refused
     * at sign-in, awaiting the club's approval. Times are the club's.
     */
    public record PortalAccess(AccessStatus status, LocalDateTime lastLoginAt, DeviceInfo device, PendingDevice pendingDevice,
                               Integer deviceChangesLeft) {
        static final PortalAccess NONE = new PortalAccess(AccessStatus.NONE, null, null, null, null);
    }

    /** The registered device: {@code since} it became the active one, {@code lastSeenAt} its latest sign-in. */
    public record DeviceInfo(String label, LocalDateTime since, LocalDateTime lastSeenAt) {
    }

    public record PendingDevice(String label, LocalDateTime requestedAt) {
    }

    /** A successful sign-in, or a device refused ({@code sessionToken} null) and recorded for the club's approval. */
    public record SignIn(Long memberId, String sessionToken) {
        public boolean approvalRequired() {
            return sessionToken == null;
        }
    }

    /** Credentials that matched; {@code withCode}: the temporary code, to be promoted to the password. */
    private record Match(MemberAccount account, boolean withCode) {
    }

    private static final SecureRandom RANDOM = new SecureRandom();

    /** {@code whatsappLink}: message to the member with the temporary code, opened by the staff. */
    public record AccessCreated(PortalAccess portalAccess, String whatsappLink) {
    }

    private final MemberAccountRepository accounts;
    private final MemberDeviceRepository devices;
    private final MemberRepository members;
    private final PasswordEncoder encoder;
    private final SettingsService settings;
    private final LoginThrottle throttle;
    private final EntityManager em;
    private final Clock clock;
    /** Compared against when the phone is unknown, so that the answer takes as long as for a known one. */
    private final String dummyHash;

    public PortalAccountService(MemberAccountRepository accounts, MemberDeviceRepository devices, MemberRepository members,
                                PasswordEncoder encoder, SettingsService settings, LoginThrottle throttle, EntityManager em, Clock clock) {
        this.accounts = accounts;
        this.devices = devices;
        this.members = members;
        this.encoder = encoder;
        this.settings = settings;
        this.throttle = throttle;
        this.em = em;
        this.clock = clock;
        this.dummyHash = encoder.encode(PasswordResetService.newTempPassword());
    }

    private static ApiException badCredentials() {
        return new ApiException(HttpStatus.UNAUTHORIZED, "Numéro de téléphone ou mot de passe incorrect.", null, "BAD_CREDENTIALS");
    }

    // ---------------------------------------------------------------- sign-in

    /**
     * Checks the credentials, then the device rule. Failures are counted by {@link LoginThrottle} and always get the
     * same answer; a refused device is not a failure. {@code deviceId}: the GM_DEVICE cookie value.
     */
    public SignIn login(String phone, String phoneCountry, String password, String ip, String deviceId, String deviceLabel) {
        if (phone == null || phone.isBlank() || password == null || password.isEmpty()) {
            throw ApiException.badRequest("Saisissez votre numéro de téléphone et votre mot de passe.");
        }
        String country = settings.config().country();
        // the typed number is read in the country picked on the sign-in page, stored ones in the club's
        String canonical = RegionalCatalog.canonicalPhone(phone, RegionalCatalog.isCountry(phoneCountry) ? phoneCountry : country);
        String identifier = "member:" + (canonical != null ? canonical : phone.replaceAll("\\s", ""));
        LoginThrottle.Attempt attempt = throttle.acquire(identifier, ip);
        Match match = canonical == null ? null : authenticate(canonical, password, country);
        if (match == null) throw badCredentials();
        throttle.success(attempt);
        MemberAccount a = lock(match.account());
        LocalDateTime now = now();
        if (!admitDevice(a, sha256(deviceId), deviceLabel, now)) return new SignIn(a.getMemberId(), null);
        if (match.withCode()) {
            a.setPasswordHash(a.getTempCodeHash());
            a.setMustChangePassword(true);
        }
        // signing in with the current password cancels a code sent meanwhile
        a.setTempCodeHash(null);
        a.setLastLoginAt(now);
        a.setSessionToken(newToken());
        return new SignIn(a.getMemberId(), a.getSessionToken());
    }

    private Match authenticate(String canonical, String password, String country) {
        List<MemberAccount> candidates = withCanonicalPhone(country).entrySet().stream()
                .filter(e -> canonical.equals(e.getValue())).map(Map.Entry::getKey).toList();
        if (candidates.isEmpty()) encoder.matches(password, dummyHash);
        LocalDateTime now = now();
        for (MemberAccount a : candidates) {
            // the expiry is kept until a password is chosen: a promoted code expires like the code itself
            boolean expired = a.getTempCodeExpiresAt() != null && !now.isBefore(a.getTempCodeExpiresAt());
            if (a.getPasswordHash() != null && !(a.isMustChangePassword() && expired)
                    && encoder.matches(password, a.getPasswordHash())) {
                return new Match(a, false);
            }
            if (a.getTempCodeHash() == null || a.getTempCodeExpiresAt() == null) continue;
            if (expired) {
                a.setTempCodeHash(null);
                continue;
            }
            if (encoder.matches(password, a.getTempCodeHash())) return new Match(a, true);
        }
        return null;
    }

    /**
     * The device rule: the first device becomes the active one; another one replaces it while a change is left
     * (the former one is retired, coming back to it uses a change); otherwise it is recorded as the pending request,
     * replacing any older one, and refused.
     */
    private boolean admitDevice(MemberAccount a, String hash, String label, LocalDateTime now) {
        List<MemberDevice> known = devices.findByAccountId(a.getId());
        MemberDevice self = known.stream().filter(d -> d.getDeviceHash().equals(hash)).findFirst().orElseGet(() -> {
            MemberDevice d = new MemberDevice();
            d.setAccountId(a.getId());
            d.setDeviceHash(hash);
            return d;
        });
        MemberDevice active = known.stream().filter(d -> d.getStatus() == MemberDevice.Status.ACTIVE).findFirst().orElse(null);
        self.setLabel(label);
        self.setLastSeenAt(now);
        boolean admitted = true;
        if (active == null) {
            setStatus(self, MemberDevice.Status.ACTIVE, now);
        } else if (active != self) {
            if (a.getDeviceChangesLeft() > 0) {
                setStatus(active, MemberDevice.Status.RETIRED, now);
                // written first: the database allows a single ACTIVE device per account
                em.flush();
                setStatus(self, MemberDevice.Status.ACTIVE, now);
                a.setDeviceChangesLeft(a.getDeviceChangesLeft() - 1);
            } else {
                known.stream().filter(d -> d != self && d.getStatus() == MemberDevice.Status.PENDING).forEach(devices::delete);
                // written first: the database allows a single PENDING device per account
                em.flush();
                setStatus(self, MemberDevice.Status.PENDING, now);
                admitted = false;
            }
        }
        devices.save(self);
        return admitted;
    }

    /**
     * Locks the account row and reloads it, so that concurrent sign-ins and the club's approval apply the device rule
     * one after the other, each on the state the previous one committed.
     */
    private MemberAccount lock(MemberAccount a) {
        em.refresh(a, LockModeType.PESSIMISTIC_WRITE);
        return a;
    }

    private static void setStatus(MemberDevice d, MemberDevice.Status status, LocalDateTime now) {
        if (d.getStatus() == status) return;
        d.setStatus(status);
        d.setCreatedAt(now);
    }

    /** The club approves the pending device: it becomes the active one, a change is left again, open sessions close. */
    public PortalAccess approveDevice(Long memberId) {
        MemberAccount a = accounts.findByMemberId(memberId)
                .map(this::lock).orElseThrow(() -> ApiException.notFound("Cet adhérent n'a pas d'accès à l'espace adhérent."));
        List<MemberDevice> known = devices.findByAccountId(a.getId());
        MemberDevice pending = known.stream().filter(d -> d.getStatus() == MemberDevice.Status.PENDING).findFirst()
                .orElseThrow(() -> ApiException.conflict("Aucune demande de nouvel appareil n'est en attente."));
        LocalDateTime now = now();
        known.stream().filter(d -> d.getStatus() == MemberDevice.Status.ACTIVE).forEach(d -> setStatus(d, MemberDevice.Status.RETIRED, now));
        // written first: the database allows a single ACTIVE device per account
        em.flush();
        setStatus(pending, MemberDevice.Status.ACTIVE, now);
        a.setDeviceChangesLeft(1);
        a.setSessionToken(null);
        return access(a);
    }

    /** Every account with the E.164 form of its member's phone (null when unreadable). */
    private Map<MemberAccount, String> withCanonicalPhone(String country) {
        List<MemberAccount> all = accounts.findAll();
        Map<Long, Member> byId = members.findAllById(all.stream().map(MemberAccount::getMemberId).toList()).stream()
                .collect(Collectors.toMap(Member::getId, Function.identity()));
        Map<MemberAccount, String> out = new LinkedHashMap<>();
        for (MemberAccount a : all) {
            Member m = byId.get(a.getMemberId());
            out.put(a, m == null ? null : RegionalCatalog.canonicalPhone(m.getPhone(), country));
        }
        return out;
    }

    @Transactional(readOnly = true)
    public MemberAccount account(Long memberId) {
        return accounts.findByMemberId(memberId).orElse(null);
    }

    /** While the change is forced (first sign-in with a code), the current password is not asked again. */
    public void changePassword(Long memberId, String current, String next) {
        MemberAccount a = accounts.findByMemberId(memberId).orElseThrow(() -> ApiException.notFound("Accès introuvable."));
        if (!a.isMustChangePassword() && (current == null || a.getPasswordHash() == null || !encoder.matches(current, a.getPasswordHash()))) {
            throw ApiException.invalid("currentPassword", "Mot de passe actuel incorrect.");
        }
        String err = UserService.passwordError(next);
        if (err != null) throw ApiException.invalid("newPassword", err);
        if (a.getPasswordHash() != null && encoder.matches(next, a.getPasswordHash())) {
            throw ApiException.invalid("newPassword", "Le nouveau mot de passe doit être différent de l'actuel.");
        }
        a.setPasswordHash(encoder.encode(next));
        a.clearTempCode();
        a.setMustChangePassword(false);
    }

    // ---------------------------------------------------------------- access managed by the staff

    @Transactional(readOnly = true)
    public PortalAccess access(Long memberId) {
        return accounts.findByMemberId(memberId).map(this::access).orElse(PortalAccess.NONE);
    }

    private PortalAccess access(MemberAccount a) {
        boolean active = a.getPasswordHash() != null && !a.isMustChangePassword();
        List<MemberDevice> known = devices.findByAccountId(a.getId());
        DeviceInfo device = known.stream().filter(d -> d.getStatus() == MemberDevice.Status.ACTIVE).findFirst()
                .map(d -> new DeviceInfo(d.getLabel(), clubTime(d.getCreatedAt()), clubTime(d.getLastSeenAt()))).orElse(null);
        PendingDevice pending = known.stream().filter(d -> d.getStatus() == MemberDevice.Status.PENDING).findFirst()
                .map(d -> new PendingDevice(d.getLabel(), clubTime(d.getLastSeenAt()))).orElse(null);
        return new PortalAccess(active ? AccessStatus.ACTIVE : AccessStatus.PENDING, clubTime(a.getLastLoginAt()), device, pending,
                a.getDeviceChangesLeft());
    }

    private LocalDateTime clubTime(LocalDateTime utc) {
        return utc == null ? null : utc.atOffset(ZoneOffset.UTC).atZoneSameInstant(settings.config().timezone()).toLocalDateTime();
    }

    /**
     * Creates the access, or sends a new code for an existing one: its password keeps working until the code is
     * used. Refused when another member with an access has the same phone, since the phone identifies the member.
     */
    public AccessCreated createAccess(Long memberId, String origin) {
        Member m = members.findById(memberId).orElseThrow(() -> ApiException.notFound("Adhérent introuvable."));
        ClubConfig cfg = settings.config();
        String canonical = RegionalCatalog.canonicalPhone(m.getPhone(), cfg.country());
        if (canonical == null) {
            throw ApiException.badRequest("Le numéro de téléphone de l'adhérent est invalide : corrigez-le avant de créer son accès.");
        }
        withCanonicalPhone(cfg.country()).entrySet().stream()
                .filter(e -> !Objects.equals(e.getKey().getMemberId(), memberId) && canonical.equals(e.getValue()))
                .findFirst()
                .ifPresent(e -> {
                    String other = members.findById(e.getKey().getMemberId()).map(Member::getCode).orElse("?");
                    throw ApiException.conflict("Ce numéro de téléphone est déjà celui de l'accès de l'adhérent " + other
                            + " : chaque accès doit avoir son propre numéro.");
                });
        MemberAccount a = accounts.findByMemberId(memberId).orElseGet(() -> {
            MemberAccount n = new MemberAccount();
            n.setMemberId(memberId);
            n.setCreatedAt(now());
            n.setMustChangePassword(true);
            return n;
        });
        // a used code still awaiting the password choice is replaced, not extended by the new expiry
        if (a.isMustChangePassword()) a.setPasswordHash(null);
        String code = PasswordResetService.newTempPassword();
        a.setTempCodeHash(encoder.encode(code));
        a.setTempCodeExpiresAt(now().plus(CODE_VALIDITY));
        accounts.save(a);
        String message = "Bonjour " + m.getFirstName() + ", votre espace adhérent " + cfg.clubName() + " est prêt : "
                + origin + "/connexion\n"
                + "Connectez-vous avec votre numéro de téléphone et ce code provisoire : " + code + "\n"
                + "Il est valable " + CODE_VALIDITY.toHours() + " h ; vous choisirez ensuite votre mot de passe.";
        return new AccessCreated(access(a), Rules.whatsappLink(cfg.dialCode(), m.getPhone(), message));
    }

    public void revoke(Long memberId) {
        if (!members.existsById(memberId)) throw ApiException.notFound("Adhérent introuvable.");
        accounts.findByMemberId(memberId).ifPresent(accounts::delete);
    }

    /** A new random device id, the value of the GM_DEVICE cookie. */
    public static String newDeviceId() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String newToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }

    private static String sha256(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private LocalDateTime now() {
        return LocalDateTime.now(clock.withZone(ZoneOffset.UTC));
    }
}
