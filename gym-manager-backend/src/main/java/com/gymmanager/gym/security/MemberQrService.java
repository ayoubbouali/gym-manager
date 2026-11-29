package com.gymmanager.gym.security;

import com.gymmanager.gym.domain.Member;
import com.gymmanager.gym.domain.MemberAccount;
import com.gymmanager.gym.repository.MemberAccountRepository;
import com.gymmanager.gym.repository.MemberRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.Arrays;
import java.util.Base64;
import java.util.Optional;

/**
 * Tokens of the member card's QR code: member id + 5-second period, signed with a key drawn at startup and bound to the
 * member's current session. Nothing is stored: a token is only accepted during its period and the next one, while the
 * session that asked for it is still the member's only one. A restart changes the key, so every token in flight expires.
 */
@Service
public class MemberQrService {
    private static final int PERIOD_SECONDS = 5;
    private static final long PERIOD_MS = PERIOD_SECONDS * 1000L;
    private static final int MAC_BYTES = 16;
    private static final int TOKEN_BYTES = Long.BYTES + Long.BYTES + MAC_BYTES;

    private final MemberAccountRepository accounts;
    private final MemberRepository members;
    private final Clock clock;
    private final SecretKeySpec key;

    public MemberQrService(MemberAccountRepository accounts, MemberRepository members, Clock clock) {
        this.accounts = accounts;
        this.members = members;
        this.clock = clock;
        byte[] secret = new byte[32];
        new SecureRandom().nextBytes(secret);
        this.key = new SecretKeySpec(secret, "HmacSHA256");
    }

    /** {@code renewIn}: ms until the current period ends; {@code validFor}: ms until the token stops being accepted. */
    public record Issued(String token, long renewIn, long validFor) {
    }

    /** A token for the current period, bound to the session that asks for it. */
    public Issued issue(long memberId, String sessionToken) {
        long now = clock.millis();
        long period = now / PERIOD_MS;
        ByteBuffer b = ByteBuffer.allocate(TOKEN_BYTES).putLong(memberId).putLong(period).put(mac(memberId, period, sessionToken));
        return new Issued(Base64.getUrlEncoder().withoutPadding().encodeToString(b.array()),
                (period + 1) * PERIOD_MS - now, (period + 2) * PERIOD_MS - now);
    }

    /** The member's code when the token is genuine, of the current or the previous period, and its session is still the current one. */
    @Transactional(readOnly = true)
    public Optional<String> verify(String token) {
        byte[] raw;
        try {
            raw = Base64.getUrlDecoder().decode(token);
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
        if (raw.length != TOKEN_BYTES) return Optional.empty();
        ByteBuffer b = ByteBuffer.wrap(raw);
        long memberId = b.getLong();
        long period = b.getLong();
        byte[] mac = Arrays.copyOfRange(raw, Long.BYTES * 2, TOKEN_BYTES);
        long now = period();
        if (period != now && period != now - 1) return Optional.empty();
        MemberAccount a = accounts.findByMemberId(memberId).orElse(null);
        if (a == null || a.getSessionToken() == null) return Optional.empty();
        if (!MessageDigest.isEqual(mac, mac(memberId, period, a.getSessionToken()))) return Optional.empty();
        return members.findById(memberId).map(Member::getCode);
    }

    private long period() {
        return clock.millis() / PERIOD_MS;
    }

    private byte[] mac(long memberId, long period, String sessionToken) {
        try {
            Mac m = Mac.getInstance("HmacSHA256");
            m.init(key);
            m.update(ByteBuffer.allocate(Long.BYTES * 2).putLong(memberId).putLong(period).array());
            m.update(sessionToken.getBytes(StandardCharsets.UTF_8));
            return Arrays.copyOf(m.doFinal(), MAC_BYTES);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
