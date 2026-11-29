package com.gymmanager.gym.security;

import com.gymmanager.gym.common.ApiException;
import com.gymmanager.gym.domain.Member;
import com.gymmanager.gym.domain.MemberAccount;
import com.gymmanager.gym.repository.MemberAccountRepository;
import com.gymmanager.gym.repository.MemberRepository;
import com.gymmanager.gym.rules.Rules;
import com.gymmanager.gym.settings.ClubConfig;
import com.gymmanager.gym.settings.RegionalCatalog;
import com.gymmanager.gym.settings.SettingsService;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Member area accounts: the club creates an access from the member card and sends a temporary code by WhatsApp;
 * the member signs in with their phone (compared in E.164) and that code, then chooses a password.
 */
@Service
@Transactional
public class PortalAccountService {
    static final Duration CODE_VALIDITY = Duration.ofHours(72);

    public enum AccessStatus { NONE, PENDING, ACTIVE }

    /** {@code PENDING}: created, but the member has not chosen a password yet. {@code lastLoginAt}: club time. */
    public record PortalAccess(AccessStatus status, LocalDateTime lastLoginAt) {
        static final PortalAccess NONE = new PortalAccess(AccessStatus.NONE, null);
    }

    /** {@code whatsappLink}: message to the member with the temporary code, opened by the staff. */
    public record AccessCreated(PortalAccess portalAccess, String whatsappLink) {
    }

    private final MemberAccountRepository accounts;
    private final MemberRepository members;
    private final PasswordEncoder encoder;
    private final SettingsService settings;
    private final LoginThrottle throttle;
    private final Clock clock;
    /** Compared against when the phone is unknown, so that the answer takes as long as for a known one. */
    private final String dummyHash;

    public PortalAccountService(MemberAccountRepository accounts, MemberRepository members, PasswordEncoder encoder,
                                SettingsService settings, LoginThrottle throttle, Clock clock) {
        this.accounts = accounts;
        this.members = members;
        this.encoder = encoder;
        this.settings = settings;
        this.throttle = throttle;
        this.clock = clock;
        this.dummyHash = encoder.encode(PasswordResetService.newTempPassword());
    }

    private static ApiException badCredentials() {
        return new ApiException(HttpStatus.UNAUTHORIZED, "Numéro de téléphone ou mot de passe incorrect.", null, "BAD_CREDENTIALS");
    }

    // ---------------------------------------------------------------- sign-in

    /** Returns the member id; failures are counted by {@link LoginThrottle} and always get the same answer. */
    public Long login(String phone, String phoneCountry, String password, String ip) {
        if (phone == null || phone.isBlank() || password == null || password.isEmpty()) {
            throw ApiException.badRequest("Saisissez votre numéro de téléphone et votre mot de passe.");
        }
        String country = settings.config().country();
        // the typed number is read in the country picked on the sign-in page, stored ones in the club's
        String canonical = RegionalCatalog.canonicalPhone(phone, RegionalCatalog.isCountry(phoneCountry) ? phoneCountry : country);
        String identifier = "member:" + (canonical != null ? canonical : phone.replaceAll("\\s", ""));
        LoginThrottle.Attempt attempt = throttle.acquire(identifier, ip);
        Long memberId = canonical == null ? null : authenticate(canonical, password, country);
        if (memberId == null) throw badCredentials();
        throttle.success(attempt);
        return memberId;
    }

    private Long authenticate(String canonical, String password, String country) {
        List<MemberAccount> candidates = withCanonicalPhone(country).entrySet().stream()
                .filter(e -> canonical.equals(e.getValue())).map(Map.Entry::getKey).toList();
        if (candidates.isEmpty()) encoder.matches(password, dummyHash);
        LocalDateTime now = now();
        for (MemberAccount a : candidates) {
            // the expiry is kept until a password is chosen: a promoted code expires like the code itself
            boolean expired = a.getTempCodeExpiresAt() != null && !now.isBefore(a.getTempCodeExpiresAt());
            if (a.getPasswordHash() != null && !(a.isMustChangePassword() && expired)
                    && encoder.matches(password, a.getPasswordHash())) {
                // signing in with the current password cancels a code sent meanwhile
                a.setTempCodeHash(null);
                a.setLastLoginAt(now);
                return a.getMemberId();
            }
            if (a.getTempCodeHash() == null || a.getTempCodeExpiresAt() == null) continue;
            if (expired) {
                a.setTempCodeHash(null);
                continue;
            }
            if (encoder.matches(password, a.getTempCodeHash())) {
                a.setPasswordHash(a.getTempCodeHash());
                a.setTempCodeHash(null);
                a.setMustChangePassword(true);
                a.setLastLoginAt(now);
                return a.getMemberId();
            }
        }
        return null;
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
        LocalDateTime last = a.getLastLoginAt() == null ? null
                : a.getLastLoginAt().atOffset(ZoneOffset.UTC).atZoneSameInstant(settings.config().timezone()).toLocalDateTime();
        return new PortalAccess(active ? AccessStatus.ACTIVE : AccessStatus.PENDING, last);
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

    private LocalDateTime now() {
        return LocalDateTime.now(clock.withZone(ZoneOffset.UTC));
    }
}
