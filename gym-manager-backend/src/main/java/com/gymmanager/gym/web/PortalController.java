package com.gymmanager.gym.web;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.gymmanager.gym.common.ApiException;
import com.gymmanager.gym.common.FileStorage;
import com.gymmanager.gym.domain.MemberAccount;
import com.gymmanager.gym.rules.Rules;
import com.gymmanager.gym.security.MemberAuthentication;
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
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/**
 * Member area ("Espace adhérent"). Everything is read for the member of the session, never for an id sent by the
 * client. SecurityConfig keeps staff sessions out, PortalSessionInterceptor checks the access on each call.
 */
@RestController
@RequestMapping("/api/portal")
@RequiredArgsConstructor
public class PortalController {
    private final PortalAccountService accounts;
    private final SecurityContextRepository contextRepository;
    private final ClubStateService state;
    private final MemberService members;
    private final PdfService pdf;
    private final FileStorage files;

    /**
     * {@code member}: the same computed view as the staff's member card, without the staff's notes.
     * {@code whatsappClub}: renewal request to the club, null when the club has no phone.
     */
    public record PortalMe(Long memberId, String code, String firstName, String lastName, String phone, boolean hasPhoto,
                           boolean mustChangePassword, String clubName, String currency, LocalDate today,
                           @JsonIgnoreProperties({"notes"}) MemberView member, String whatsappClub) {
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

    public record MyActivity(Long id, String name, LocalDateTime startsAt, String location, boolean past) {
    }

    @PostMapping("/login")
    public PortalMe login(@RequestBody PortalLoginRequest r, HttpServletRequest req, HttpServletResponse res) {
        Long memberId = accounts.login(r.phone(), r.country(), r.password(), req.getRemoteAddr());
        HttpSession old = req.getSession(false);
        if (old != null) old.invalidate();
        req.getSession(true); // new session id (protection against session fixation)
        SecurityContext ctx = SecurityContextHolder.createEmptyContext();
        ctx.setAuthentication(new MemberAuthentication(memberId));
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
        return new PortalMe(m.id(), m.code(), m.firstName(), m.lastName(), m.phone(), m.hasPhoto(), a.isMustChangePassword(),
                cfg.clubName(), cfg.currency(), st.today(), m, whatsapp);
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
