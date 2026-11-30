package com.gymmanager.gym.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

import java.util.Set;

/**
 * Any successful write on the admin API may change what the showcase site shows (a price, a schedule, a member
 * filling a class…) and what a member sees in their area (a payment, a period): rather than tagging every service,
 * both are rebuilt and compared after each one.
 */
@Component
public class SiteChangeInterceptor implements HandlerInterceptor {
    private static final Set<String> READS = Set.of("GET", "HEAD", "OPTIONS");

    private final PublicSiteService site;
    private final PortalLiveService portal;

    public SiteChangeInterceptor(PublicSiteService site, PortalLiveService portal) {
        this.site = site;
        this.portal = portal;
    }

    @Override
    public void afterCompletion(HttpServletRequest req, HttpServletResponse res, Object handler, Exception ex) {
        if (ex == null && res.getStatus() < 400 && !READS.contains(req.getMethod())) {
            site.changed();
            portal.changed();
        }
    }
}
