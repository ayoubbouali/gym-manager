package com.gymmanager.gym.domain;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.LocalDateTime;

/** A browser a member signed in from (or tried to), known by the SHA-256 hash of its GM_DEVICE cookie. Times are UTC. */
@Entity
@Table(name = "member_devices")
@Getter @Setter @NoArgsConstructor
public class MemberDevice {
    public enum Status { ACTIVE, PENDING, RETIRED }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private Long accountId;
    private String deviceHash;
    private String label;
    @Enumerated(EnumType.STRING)
    private Status status;
    /** When the device entered its current status. */
    private LocalDateTime createdAt;
    private LocalDateTime lastSeenAt;
}
