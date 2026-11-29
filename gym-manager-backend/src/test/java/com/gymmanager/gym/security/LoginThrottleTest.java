package com.gymmanager.gym.security;

import com.gymmanager.gym.common.ApiException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class LoginThrottleTest {
    private final LoginThrottle throttle = new LoginThrottle(Clock.fixed(Instant.parse("2026-11-18T10:00:00Z"), ZoneOffset.UTC));

    private static void assertTooMany(Runnable r) {
        assertThatThrownBy(r::run).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(e.getStatus()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }

    @Test
    @DisplayName("20 échecs depuis une même IP, sur des identifiants différents : la tentative suivante reçoit 429")
    void ipLimit() {
        for (int i = 0; i < LoginThrottle.MAX_PER_IP; i++) throttle.acquire("member:+2126000000" + i, "10.0.0.1");
        assertTooMany(() -> throttle.acquire("member:autre", "10.0.0.1"));
        // another IP is not affected
        throttle.acquire("member:autre", "10.0.0.2");
    }

    @Test
    @DisplayName("Une tentative est comptée dès son début : des tentatives simultanées ne dépassent pas la limite")
    void attemptsAreReserved() {
        for (int i = 0; i < LoginThrottle.MAX_PER_IDENTIFIER; i++) throttle.acquire("staff:admin", "10.0.0.1");
        assertTooMany(() -> throttle.acquire("staff:admin", "10.0.0.3"));
    }

    @Test
    @DisplayName("Une connexion réussie efface les échecs de l'identifiant et ne compte pas pour l'IP")
    void successReleases() {
        for (int i = 0; i < LoginThrottle.MAX_PER_IDENTIFIER - 1; i++) throttle.acquire("staff:admin", "10.0.0.1");
        throttle.success(throttle.acquire("staff:admin", "10.0.0.1"));
        throttle.acquire("staff:admin", "10.0.0.1");
        for (int i = 0; i < LoginThrottle.MAX_PER_IP; i++) throttle.success(throttle.acquire("staff:u" + i, "10.0.0.9"));
        throttle.acquire("staff:x", "10.0.0.9");
    }
}
