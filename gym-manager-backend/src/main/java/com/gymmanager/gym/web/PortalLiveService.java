package com.gymmanager.gym.web;

import com.gymmanager.gym.domain.MemberAccount;
import com.gymmanager.gym.security.PortalAccountService;
import com.gymmanager.gym.service.ClubState;
import com.gymmanager.gym.service.ClubStateService;
import jakarta.annotation.PreDestroy;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Pushes to each open member area page that what it shows changed: after each staff write (the same hook as the
 * showcase site, {@link SiteChangeInterceptor}), the version of every connected member is computed again and only
 * the members whose own data changed are told. A session closed meanwhile (access revoked, sign-in elsewhere) gets
 * an "ended" event instead.
 */
@Slf4j
@Service
public class PortalLiveService {
    /** Longer than the showcase site's debounce, so that its rebuilt version (the schedule) is already there. */
    private static final long DEBOUNCE_MS = 800;
    private static final long STREAM_TIMEOUT_MS = Duration.ofMinutes(30).toMillis();
    private static final int MAX_SUBSCRIBERS = 2000;
    /** A few tabs of the same member; more are refused. */
    private static final int MAX_PER_MEMBER = 5;

    private final ClubStateService state;
    private final PortalViews views;
    private final PortalAccountService accounts;
    private final PublicSiteService site;

    static final class Subscriber {
        final Long memberId;
        final String sessionToken;
        final SseEmitter emitter;
        volatile String version;

        Subscriber(Long memberId, String sessionToken, SseEmitter emitter) {
            this.memberId = memberId;
            this.sessionToken = sessionToken;
            this.emitter = emitter;
        }
    }

    private final Set<Subscriber> subscribers = ConcurrentHashMap.newKeySet();
    private final AtomicBoolean refreshPending = new AtomicBoolean();
    private final ScheduledExecutorService debounce = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "portal-live-refresh");
        t.setDaemon(true);
        return t;
    });

    public PortalLiveService(ClubStateService state, PortalViews views, PortalAccountService accounts, PublicSiteService site) {
        this.state = state;
        this.views = views;
        this.accounts = accounts;
        this.site = site;
    }

    /** Opens the stream of a member's session; the first event carries the current version. */
    public SseEmitter subscribe(Long memberId, String sessionToken) {
        SseEmitter emitter = new SseEmitter(STREAM_TIMEOUT_MS);
        long same = subscribers.stream().filter(s -> s.memberId.equals(memberId)).count();
        if (subscribers.size() >= MAX_SUBSCRIBERS || same >= MAX_PER_MEMBER) {
            emitter.complete();
            return emitter;
        }
        Subscriber sub = new Subscriber(memberId, sessionToken, emitter);
        emitter.onCompletion(() -> subscribers.remove(sub));
        emitter.onTimeout(() -> subscribers.remove(sub));
        emitter.onError(e -> subscribers.remove(sub));
        subscribers.add(sub);
        sub.version = views.version(memberId, state.load(), site.current().version());
        send(sub, SseEmitter.event().name("portal").data(sub.version));
        return emitter;
    }

    /** Something may have changed: computes the versions again shortly, and notifies the members whose data differs. */
    public void changed() {
        if (subscribers.isEmpty() || !refreshPending.compareAndSet(false, true)) return;
        debounce.schedule(() -> {
            refreshPending.set(false);
            try {
                refresh();
            } catch (RuntimeException e) {
                log.warn("Member area refresh failed", e);
            }
        }, DEBOUNCE_MS, TimeUnit.MILLISECONDS);
    }

    /** Catches what no staff request changes (the day turning, which moves the days left; nightly jobs). */
    @Scheduled(fixedDelay = 60_000, initialDelay = 60_000)
    void tick() {
        changed();
    }

    /** Proxies (Cloudflare) close a silent connection after about 100 s. */
    @Scheduled(fixedDelay = 25_000, initialDelay = 25_000)
    void heartbeat() {
        for (Subscriber s : subscribers) send(s, SseEmitter.event().comment("ping"));
    }

    /** Members notified, for the tests. */
    synchronized List<Long> refresh() {
        List<Long> notified = new ArrayList<>();
        if (subscribers.isEmpty()) return notified;
        ClubState st = state.load();
        String siteVersion = site.current().version();
        Map<Long, String> versions = new HashMap<>();
        for (Subscriber s : subscribers) {
            MemberAccount a = accounts.account(s.memberId);
            if (a == null || a.getSessionToken() == null || !a.getSessionToken().equals(s.sessionToken)) {
                end(s);
                continue;
            }
            String v;
            try {
                v = versions.computeIfAbsent(s.memberId, id -> views.version(id, st, siteVersion));
            } catch (RuntimeException e) {
                // the member was deleted
                end(s);
                continue;
            }
            if (!v.equals(s.version)) {
                s.version = v;
                send(s, SseEmitter.event().name("portal").data(v));
                notified.add(s.memberId);
            }
        }
        return notified;
    }

    private void end(Subscriber s) {
        subscribers.remove(s);
        try {
            s.emitter.send(SseEmitter.event().name("ended").data(""));
            s.emitter.complete();
        } catch (IOException | IllegalStateException e) {
            s.emitter.completeWithError(e);
        }
    }

    private void send(Subscriber s, SseEmitter.SseEventBuilder event) {
        try {
            s.emitter.send(event);
        } catch (IOException | IllegalStateException e) {
            subscribers.remove(s);
            s.emitter.completeWithError(e);
        }
    }

    int subscriberCount() {
        return subscribers.size();
    }

    @PreDestroy
    void stop() {
        debounce.shutdownNow();
        subscribers.forEach(s -> s.emitter.complete());
    }
}
