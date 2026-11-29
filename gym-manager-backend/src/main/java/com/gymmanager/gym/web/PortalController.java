package com.gymmanager.gym.web;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.gymmanager.gym.common.ApiException;
import com.gymmanager.gym.common.FileStorage;
import com.gymmanager.gym.domain.MemberAccount;
import com.gymmanager.gym.rules.Rules;
import com.gymmanager.gym.security.MemberAuthentication;
import com.gymmanager.gym.security.MemberQrService;
import com.gymmanager.gym.security.PortalAccountService;
import com.gymmanager.gym.service.ClubState;
import com.gymmanager.gym.service.ClubStateService;
import com.gymmanager.gym.service.MemberService;
import com.gymmanager.gym.service.PdfService;
import com.gymmanager.gym.service.Views.MemberView;
import com.gymmanager.gym.service.Views.PaymentView;
import com.gymmanager.gym.service.Views.SubscriptionView;
import com.gymmanager.gym.settings.ClubConfig;
import com.gymmanager.gym.web.dto.Requests.ChangePasswordRequest;
import com.gymmanager.gym.web.dto.Requests.PortalLoginRequest;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Pattern;

/**
 * Member area ("Espace adhérent"). Everything is read for the member of the session, never for an id sent by the
 * client. SecurityConfig keeps staff sessions out, PortalSessionInterceptor checks the access on each call.
 */
@RestController
@RequestMapping("/api/portal")
@RequiredArgsConstructor
public class PortalController {
    static final String DEVICE_COOKIE = "GM_DEVICE";
    private static final Pattern DEVICE_ID = Pattern.compile("[A-Za-z0-9_-]{43}");

    private final PortalAccountService accounts;
    private final SecurityContextRepository contextRepository;
    private final ClubStateService state;
    private final MemberService members;
    private final PdfService pdf;
    private final FileStorage files;
    private final MemberQrService qr;

    /**
     * {@code member}: the same computed view as the staff's member card, without the staff's notes.
     * {@code whatsappClub}: renewal request to the club, null when the club has no phone.
     */
    public record PortalMe(Long memberId, String code, String firstName, String lastName, String phone, boolean hasPhoto,
                           boolean mustChangePassword, String clubName, String currency, LocalDate today,
                           @JsonIgnoreProperties({"notes"}) MemberView member, String whatsappClub, MyDevice device) {
    }

    /** The member's registered device; {@code since}: club time. */
    public record MyDevice(String label, LocalDateTime since, int changesLeft) {
    }

    /** A subscription period as the member sees it: none of the staff's bookkeeping (who, notes, cancel reasons). */
    public record MySubscription(Long id, String packName, LocalDate startDate, LocalDate endDate, int months, BigDecimal amount,
                                 BigDecimal paid, BigDecimal balance, Rules.PaymentStatus paymentStatus, boolean current,
                                 List<MyPayment> payments) {
        static MySubscription of(SubscriptionView s) {
            return new MySubscription(s.id(), s.packName(), s.startDate(), s.endDate(), s.months(), s.amount(), s.paid(), s.balance(),
                    s.paymentStatus(), s.current(), s.payments().stream().map(MyPayment::of).toList());
        }
    }

    public record MyPayment(Long id, String receiptNumber, BigDecimal amount, String methodLabel, LocalDate paidOn, boolean cancelled) {
        static MyPayment of(PaymentView p) {
            return new MyPayment(p.id(), p.receiptNumber(), p.amount(), p.methodLabel(), p.paidOn(), p.cancelled());
        }
    }

    /** QR code of the member card; {@code renewIn}: ms before the card asks for the next one, {@code validFor}: ms before it is refused. */
    public record MyQr(String token, long renewIn, long validFor) {
    }

    public record MyActivity(Long id, String name, LocalDateTime startsAt, String location, boolean past) {
    }

    @PostMapping("/login")
    public PortalMe login(@RequestBody PortalLoginRequest r, HttpServletRequest req, HttpServletResponse res) {
        String deviceId = deviceId(req, res);
        PortalAccountService.SignIn signIn = accounts.login(r.phone(), r.country(), r.password(), req.getRemoteAddr(),
                deviceId, deviceLabel(req.getHeader(HttpHeaders.USER_AGENT)));
        if (signIn.approvalRequired()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Votre compte est déjà enregistré sur un autre appareil et votre changement "
                    + "d'appareil a été utilisé. Demandez à l'accueil du club d'autoriser celui-ci : votre demande lui a été transmise. "
                    + "Sur le web, un appareil est un navigateur : changer de navigateur, effacer ses données ou utiliser la navigation "
                    + "privée compte comme un nouvel appareil.", null, "DEVICE_APPROVAL_REQUIRED");
        }
        Long memberId = signIn.memberId();
        HttpSession old = req.getSession(false);
        if (old != null) old.invalidate();
        req.getSession(true); // new session id (protection against session fixation)
        SecurityContext ctx = SecurityContextHolder.createEmptyContext();
        ctx.setAuthentication(new MemberAuthentication(memberId, signIn.sessionToken()));
        SecurityContextHolder.setContext(ctx);
        contextRepository.saveContext(ctx, req, res);
        return me(memberId);
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(HttpServletRequest req) {
        HttpSession s = req.getSession(false);
        if (s != null) s.invalidate();
        SecurityContextHolder.clearContext();
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/me")
    public PortalMe me() {
        return me(memberId());
    }

    /** A fresh token for the QR code, bound to this session: the club's scan opens the card while it is the member's current one. */
    @GetMapping("/qr")
    public MyQr qr() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (!(auth instanceof MemberAuthentication member)) throw sessionExpired();
        MemberQrService.Issued issued = qr.issue(member.getMemberId(), member.getSessionToken());
        return new MyQr(issued.token(), issued.renewIn(), issued.validFor());
    }

    @PostMapping("/change-password")
    public PortalMe changePassword(@RequestBody ChangePasswordRequest r) {
        Long id = memberId();
        accounts.changePassword(id, r.currentPassword(), r.newPassword());
        return me(id);
    }

    @GetMapping("/subscriptions")
    public List<MySubscription> subscriptions() {
        Long id = memberId();
        return state.load().subscriptions().stream().filter(s -> s.memberId().equals(id))
                .sorted((a, b) -> b.startDate().compareTo(a.startDate())).map(MySubscription::of).toList();
    }

    /** Only a receipt of the member's own, not cancelled payments; any other id is "not found". */
    @GetMapping("/payments/{id}/receipt.pdf")
    public ResponseEntity<byte[]> receipt(@PathVariable Long id, @RequestParam(defaultValue = "false") boolean download) {
        Long memberId = memberId();
        ClubState st = state.load();
        PaymentView p = st.payments().stream()
                .filter(x -> x.id().equals(id) && x.memberId().equals(memberId) && !x.cancelled()).findFirst()
                .orElseThrow(() -> ApiException.notFound("Paiement introuvable."));
        return PaymentController.receiptResponse(st, p, pdf, download);
    }

    @GetMapping("/photo")
    public ResponseEntity<Resource> photo() {
        return AdminController.image(files, members.photoName(memberId()));
    }

    @PostMapping("/photo")
    public PortalMe uploadPhoto(@RequestParam("file") MultipartFile file) {
        Long id = memberId();
        members.setPhoto(id, file);
        return me(id);
    }

    @DeleteMapping("/photo")
    public PortalMe deletePhoto() {
        Long id = memberId();
        members.deletePhoto(id);
        return me(id);
    }

    /** The activities the member is registered to, past ones included. */
    @GetMapping("/activities")
    public List<MyActivity> activities() {
        Long id = memberId();
        ClubState st = state.load();
        MemberView m = st.member(id).orElseThrow(() -> ApiException.notFound("Adhérent introuvable."));
        return st.activities().stream().filter(a -> m.activityIds().contains(a.id()))
                .sorted((a, b) -> b.startsAt().compareTo(a.startsAt()))
                .map(a -> new MyActivity(a.id(), a.name(), a.startsAt(), a.location(), a.past())).toList();
    }

    private PortalMe me(Long memberId) {
        ClubState st = state.load();
        MemberView m = st.member(memberId).orElseThrow(PortalController::sessionExpired);
        MemberAccount a = accounts.account(memberId);
        if (a == null) throw sessionExpired();
        ClubConfig cfg = st.cfg();
        String pack = m.pack() == null ? "" : " « " + m.pack().name() + " »";
        String renewal = "Bonjour, je suis " + m.fullName() + " (adhérent " + m.code() + "). Je souhaite renouveler mon abonnement" + pack + ".";
        String whatsapp = cfg.clubPhone() == null || cfg.clubPhone().isBlank() ? null : Rules.whatsappLink(cfg.dialCode(), cfg.clubPhone(), renewal);
        PortalAccountService.DeviceInfo device = accounts.access(memberId).device();
        return new PortalMe(m.id(), m.code(), m.firstName(), m.lastName(), m.phone(), m.hasPhoto(), a.isMustChangePassword(),
                cfg.clubName(), cfg.currency(), st.today(), m, whatsapp,
                device == null ? null : new MyDevice(device.label(), device.since(), a.getDeviceChangesLeft()));
    }

    /** The browser's GM_DEVICE cookie, set when missing (or unreadable) so that it is known at its next sign-in. */
    private static String deviceId(HttpServletRequest req, HttpServletResponse res) {
        String id = req.getCookies() == null ? null : Arrays.stream(req.getCookies())
                .filter(c -> DEVICE_COOKIE.equals(c.getName()) && c.getValue() != null && DEVICE_ID.matcher(c.getValue()).matches())
                .map(Cookie::getValue).findFirst().orElse(null);
        if (id != null) return id;
        id = PortalAccountService.newDeviceId();
        res.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from(DEVICE_COOKIE, id).httpOnly(true).sameSite("Strict")
                .secure(req.isSecure()).path("/api/portal").maxAge(Duration.ofDays(400)).build().toString());
        return id;
    }

    /** A readable name for a device, e.g. "iPhone · Safari", from its User-Agent. */
    static String deviceLabel(String userAgent) {
        if (userAgent == null || userAgent.isBlank()) return "Appareil inconnu";
        String ua = userAgent;
        String device = ua.contains("iPhone") ? "iPhone"
                : ua.contains("iPad") ? "iPad"
                : ua.contains("Android") ? (ua.contains("Mobile") ? "Téléphone Android" : "Tablette Android")
                : ua.contains("Windows") ? "PC Windows"
                : ua.contains("Macintosh") || ua.contains("Mac OS X") ? "Mac"
                : ua.contains("CrOS") ? "Chromebook"
                : ua.contains("Linux") ? "PC Linux"
                : "Appareil inconnu";
        String browser = ua.contains("SamsungBrowser/") ? "Samsung Internet"
                : ua.contains("Edg/") || ua.contains("EdgA/") || ua.contains("EdgiOS/") ? "Edge"
                : ua.contains("OPR/") || ua.contains("Opera") ? "Opera"
                : ua.contains("Firefox/") || ua.contains("FxiOS/") ? "Firefox"
                : ua.contains("Chrome/") || ua.contains("CriOS/") ? "Chrome"
                : ua.contains("Safari/") ? "Safari"
                : null;
        return browser == null ? device : device + " · " + browser;
    }

    private static ApiException sessionExpired() {
        return new ApiException(HttpStatus.UNAUTHORIZED, "Votre session a expiré, veuillez vous reconnecter.", null, "UNAUTHENTICATED");
    }

    private static Long memberId() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth instanceof MemberAuthentication member) return member.getMemberId();
        throw sessionExpired();
    }
}
