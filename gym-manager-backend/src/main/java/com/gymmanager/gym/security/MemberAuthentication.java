package com.gymmanager.gym.security;

import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.util.List;

/**
 * Session of a member in the member area. A class of its own, so that nothing written for staff accounts
 * ({@link PermissionRefreshFilter}, {@link SessionUserInterceptor}) ever takes it for one.
 * {@code sessionToken} must match the account's: a later sign-in replaces it and closes this session.
 */
public class MemberAuthentication extends AbstractAuthenticationToken {
    public static final String AUTHORITY = "ROLE_MEMBER";

    private final Long memberId;
    private final String sessionToken;

    public MemberAuthentication(Long memberId, String sessionToken) {
        super(List.of(new SimpleGrantedAuthority(AUTHORITY)));
        this.memberId = memberId;
        this.sessionToken = sessionToken;
        setAuthenticated(true);
    }

    public Long getMemberId() {
        return memberId;
    }

    public String getSessionToken() {
        return sessionToken;
    }

    @Override
    public Object getCredentials() {
        return null;
    }

    @Override
    public Object getPrincipal() {
        return memberId;
    }

    @Override
    public String getName() {
        return "member:" + memberId;
    }
}
