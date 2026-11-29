package com.gymmanager.gym.security;

import com.gymmanager.gym.common.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashMap;
import java.util.Map;

/**
 * Failed sign-ins over a sliding 15-minute window, in memory (single instance), shared by the staff and the member
 * logins: past 5 failures for an identifier or 20 for an IP address, further attempts are refused before the
 * password is even checked. Each attempt is counted as a failure when it starts (so parallel attempts cannot all
 * slip under the limit) and withdrawn if it succeeds; a success also clears the identifier's failures.
 */
@Component
public class LoginThrottle {
    static final Duration WINDOW = Duration.ofMinutes(15);
    static final int MAX_PER_IDENTIFIER = 5;
    static final int MAX_PER_IP = 20;

    /** An attempt counted in advance, to hand back to {@link #success} when the credentials are right. */
    public record Attempt(String identifier, String ip, Instant at) {
    }

    private final Clock clock;
    private final Map<String, Deque<Instant>> failures = new HashMap<>();

    public LoginThrottle(Clock clock) {
        this.clock = clock;
    }

    /** Throws 429 when the identifier or the IP has used up its failures; otherwise counts this attempt as one. */
    public synchronized Attempt acquire(String identifier, String ip) {
        Instant now = clock.instant();
        if (failures.size() > 10_000) {
            failures.values().forEach(q -> prune(q, now));
            failures.values().removeIf(Deque::isEmpty);
        }
        Deque<Instant> byId = failures.computeIfAbsent(idKey(identifier), k -> new ArrayDeque<>());
        Deque<Instant> byIp = failures.computeIfAbsent(ipKey(ip), k -> new ArrayDeque<>());
        prune(byId, now);
        prune(byIp, now);
        if (byId.size() >= MAX_PER_IDENTIFIER || byIp.size() >= MAX_PER_IP) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Trop de tentatives, réessayez dans quelques minutes.", null, "TOO_MANY_ATTEMPTS");
        }
        byId.addLast(now);
        byIp.addLast(now);
        return new Attempt(identifier, ip, now);
    }

    /** Withdraws the attempt from the IP's count and clears the identifier's failures. */
    public synchronized void success(Attempt attempt) {
        failures.remove(idKey(attempt.identifier()));
        Deque<Instant> byIp = failures.get(ipKey(attempt.ip()));
        if (byIp != null) byIp.removeLastOccurrence(attempt.at());
    }

    private static String idKey(String identifier) {
        return "id:" + identifier;
    }

    private static String ipKey(String ip) {
        return "ip:" + (ip == null ? "?" : ip);
    }

    private static void prune(Deque<Instant> q, Instant now) {
        Instant limit = now.minus(WINDOW);
        while (!q.isEmpty() && !q.peekFirst().isAfter(limit)) q.pollFirst();
    }
}
