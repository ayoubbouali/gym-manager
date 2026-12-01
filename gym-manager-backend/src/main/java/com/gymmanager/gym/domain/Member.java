package com.gymmanager.gym.domain;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.LocalDate;
import java.util.LinkedHashSet;
import java.util.Set;

@Entity
@Table(name = "members")
@Getter @Setter @NoArgsConstructor
public class Member {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private String code;
    private String lastName;
    private String firstName;
    private String phone;
    private LocalDate birthDate;
    /** National identity card number, normalized (upper case, no spaces); null when not given. */
    private String cin;
    /** First registration at the club. Subscription periods (renewals) are in {@link Subscription}. */
    private LocalDate registrationDate;

    @Enumerated(EnumType.STRING)
    private Insurance insurance = Insurance.IMPAYE;

    /** File name of the photo in the uploads directory (never the image itself). */
    private String photo;
    private String notes = "";
    /** Day the note was last written; null for a note older than the reminders. */
    private LocalDate notesUpdatedOn;
    /** A note postponed from the reminder comes back on this day. */
    private LocalDate notesRemindOn;
    private boolean active = true;
    /** Start of the automatic deletion delay of a deactivated member (RG-PURGE). */
    private LocalDate deactivatedOn;
    /** Start of the automatic deletion delay of a member left without any subscription period (RG-PURGE). */
    private LocalDate noSubscriptionSince;

    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "member_sports", joinColumns = @JoinColumn(name = "member_id"))
    @Column(name = "sport_id")
    private Set<Long> sportIds = new LinkedHashSet<>();
}
