package com.gymmanager.gym.web;

import com.gymmanager.gym.common.ApiException;
import com.gymmanager.gym.common.FileStorage;
import com.gymmanager.gym.security.LoginThrottle;
import com.gymmanager.gym.security.PasswordResetService;
import com.gymmanager.gym.security.UserService;
import com.gymmanager.gym.security.UserService.UserView;
import com.gymmanager.gym.web.dto.Requests.AccountUpdateRequest;
import com.gymmanager.gym.web.dto.Requests.ChangePasswordRequest;
import com.gymmanager.gym.web.dto.Requests.LoginRequest;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.security.Principal;
import java.util.Locale;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {
    private final AuthenticationManager authManager;
    private final SecurityContextRepository contextRepository;
    private final UserService users;
    private final PasswordResetService passwordReset;
    private final FileStorage files;
    private final LoginThrottle throttle;

    @PostMapping("/login")
    public UserView login(@RequestBody LoginRequest r, HttpServletRequest req, HttpServletResponse res) {
        if (r.username() == null || r.username().isBlank() || r.password() == null) {
            throw ApiException.badRequest("Saisissez votre identifiant et votre mot de passe.");
        }
        String username = r.username().trim();
        String identifier = "staff:" + username.toLowerCase(Locale.ROOT);
        LoginThrottle.Attempt attempt = throttle.acquire(identifier, req.getRemoteAddr());
        Authentication auth = authenticateOrTemp(username, r.password());
        throttle.success(attempt);
        HttpSession old = req.getSession(false);
        if (old != null) old.invalidate();
        req.getSession(true); // new session id (protection against session fixation)
        SecurityContext ctx = SecurityContextHolder.createEmptyContext();
        ctx.setAuthentication(auth);
        SecurityContextHolder.setContext(ctx);
        contextRepository.saveContext(ctx, req, res);
        return users.byUsername(auth.getName());
    }

    private Authentication authenticateOrTemp(String username, String password) {
        Authentication auth;
        try {
            auth = authenticate(username, password);
            passwordReset.clearPending(auth.getName());
        } catch (BadCredentialsException e) {
            // emailed temporary password: promoted to the current password, then the normal login runs
            if (!passwordReset.consumeTemp(username, password)) throw badCredentials();
            try {
                auth = authenticate(username, password);
            } catch (AuthenticationException e2) {
                throw badCredentials();
            }
        } catch (AuthenticationException e) {
            throw badCredentials();
        }
        return auth;
    }

    private Authentication authenticate(String username, String password) {
        return authManager.authenticate(UsernamePasswordAuthenticationToken.unauthenticated(username, password));
    }

    private static ApiException badCredentials() {
        return new ApiException(HttpStatus.UNAUTHORIZED, "Identifiant ou mot de passe incorrect, ou compte désactivé.", null, "BAD_CREDENTIALS");
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(HttpServletRequest req) {
        HttpSession s = req.getSession(false);
        if (s != null) s.invalidate();
        SecurityContextHolder.clearContext();
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/me")
    public UserView me(Principal principal) {
        return users.byUsername(principal.getName());
    }

    @PutMapping("/me")
    public UserView updateMe(@RequestBody AccountUpdateRequest r, Principal principal) {
        return users.updateOwnAccount(principal.getName(), r);
    }

    @GetMapping("/me/photo")
    public ResponseEntity<Resource> photo(Principal principal) {
        return AdminController.image(files, users.photoName(principal.getName()));
    }

    @PostMapping("/me/photo")
    public UserView uploadPhoto(@RequestParam("file") MultipartFile file, Principal principal) {
        return users.setOwnPhoto(principal.getName(), file);
    }

    @DeleteMapping("/me/photo")
    public UserView deletePhoto(Principal principal) {
        return users.deleteOwnPhoto(principal.getName());
    }

    @PostMapping("/change-password")
    public UserView changePassword(@RequestBody ChangePasswordRequest r, Principal principal) {
        users.changeOwnPassword(principal.getName(), r.currentPassword(), r.newPassword());
        return users.byUsername(principal.getName());
    }
}
