package com.gymmanager.gym.security;

import com.gymmanager.gym.common.ApiException;
import com.gymmanager.gym.domain.MemberAccount;
import com.gymmanager.gym.repository.MemberAccountRepository;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

import java.util.Set;

/**
 * On each member area call: the access must still exist (a revoked access or a deleted member closes the session),
 * the session must be the account's only one (its token is replaced at each sign-in), and only me, change-password and logout are open while the password chosen at first sign-in is pending.
 */
@Component
public class PortalSessionInterceptor implements HandlerInterceptor {
    private static final Set<String> OPEN_WHILE_PENDING = Set.of("/api/portal/me", "/api/portal/change-password", "/api/portal/logout");

    private final MemberAccountRepository accounts;

    public PortalSessionInterceptor(MemberAccountRepository accounts) {
        this.accounts = accounts;
    }

    @Override
    public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        // SecurityConfig only lets member sessions through
        if (!(auth instanceof MemberAuthentication member)) return true;
        MemberAccount a = accounts.findByMemberId(member.getMemberId()).orElse(null);
        if (a == null) {
            close(req);
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Votre session a expiré, veuillez vous reconnecter.", null, "UNAUTHENTICATED");
        }
        // one session per member: a later sign-in, or the club approving a new device, replaced this one
        if (a.getSessionToken() == null || !a.getSessionToken().equals(member.getSessionToken())) {
            close(req);
            throw new ApiException(HttpStatus.UNAUTHORIZED,
                    "Vous avez été déconnecté : votre compte est maintenant utilisé sur un autre appareil.", null, "SESSION_REPLACED");
        }
        if (a.isMustChangePassword() && !OPEN_WHILE_PENDING.contains(req.getRequestURI())) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Vous devez choisir votre mot de passe avant de continuer.", null, "MUST_CHANGE_PASSWORD");
        }
        return true;
    }

    private static void close(HttpServletRequest req) {
        HttpSession s = req.getSession(false);
        if (s != null) s.invalidate();
        SecurityContextHolder.clearContext();
    }
}
