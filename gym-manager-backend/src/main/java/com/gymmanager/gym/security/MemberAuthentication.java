package com.gymmanager.gym.security;

import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.util.List;

/**
 * Session of a member in the member area. A class of its own, so that nothing written for staff accounts
 * ({@link PermissionRefreshFilter}, {@link SessionUserInterceptor}) ever takes it for one.
 */
public class MemberAuthentication extends AbstractAuthenticationToken {
    public static final String AUTHORITY = "ROLE_MEMBER";

    private final Long memberId;

    public MemberAuthentication(Long memberId) {
        super(List.of(new SimpleGrantedAuthority(AUTHORITY)));
        this.memberId = memberId;
        setAuthenticated(true);
    }

    public Long getMemberId() {
        return memberId;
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
