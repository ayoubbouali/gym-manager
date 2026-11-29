package com.gymmanager.gym.domain;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.LocalDateTime;

/** Access of a member to the member area. Times are UTC. */
@Entity
@Table(name = "member_accounts")
@Getter @Setter @NoArgsConstructor
public class MemberAccount {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private Long memberId;
    /** Null until the first temporary code is used. */
    private String passwordHash;
    private boolean mustChangePassword = true;
    /** Pending temporary code sent by WhatsApp (BCrypt hash); valid alongside passwordHash. */
    private String tempCodeHash;
    private LocalDateTime tempCodeExpiresAt;
    private LocalDateTime createdAt;
    private LocalDateTime lastLoginAt;
    /** Token of the only session allowed, the one opened by the latest sign-in; null closes every session. */
    private String sessionToken;
    /** Device changes the member may still make without the club's approval. */
    private int deviceChangesLeft = 1;

    public void clearTempCode() {
        tempCodeHash = null;
        tempCodeExpiresAt = null;
    }
}
