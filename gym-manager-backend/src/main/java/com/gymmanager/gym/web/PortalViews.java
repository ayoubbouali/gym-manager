package com.gymmanager.gym.web;

import com.gymmanager.gym.common.ApiException;
import com.gymmanager.gym.domain.MemberAccount;
import com.gymmanager.gym.rules.Rules;
import com.gymmanager.gym.security.PortalAccountService;
import com.gymmanager.gym.service.ClubState;
import com.gymmanager.gym.service.Views.MemberView;
import com.gymmanager.gym.settings.ClubConfig;
import com.gymmanager.gym.web.PortalController.MyActivity;
import com.gymmanager.gym.web.PortalController.MyDevice;
import com.gymmanager.gym.web.PortalController.MySubscription;
import com.gymmanager.gym.web.PortalController.PortalMe;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Objects;

/** What the member area shows a member, built from one club state; shared by the API and the change stream. */
@Component
@RequiredArgsConstructor
public class PortalViews {
    private final PortalAccountService accounts;

    public PortalMe me(Long memberId, ClubState st) {
        MemberView m = st.member(memberId).orElseThrow(PortalController::sessionExpired);
        MemberAccount a = accounts.account(memberId);
        if (a == null) throw PortalController.sessionExpired();
        ClubConfig cfg = st.cfg();
        String pack = m.pack() == null ? "" : " « " + m.pack().name() + " »";
        String renewal = "Bonjour, je suis " + m.fullName() + " (adhérent " + m.code() + "). Je souhaite renouveler mon abonnement" + pack + ".";
        String whatsapp = cfg.clubPhone() == null || cfg.clubPhone().isBlank() ? null : Rules.whatsappLink(cfg.dialCode(), cfg.clubPhone(), renewal);
        PortalAccountService.DeviceInfo device = accounts.access(memberId).device();
        return new PortalMe(m.id(), m.code(), m.firstName(), m.lastName(), m.phone(), m.hasPhoto(), a.isMustChangePassword(),
                cfg.clubName(), cfg.currency(), st.today(), m, whatsapp,
                device == null ? null : new MyDevice(device.label(), device.since(), a.getDeviceChangesLeft()));
    }

    public List<MySubscription> subscriptions(Long memberId, ClubState st) {
        return st.subscriptions().stream().filter(s -> s.memberId().equals(memberId))
                .sorted((a, b) -> b.startDate().compareTo(a.startDate())).map(MySubscription::of).toList();
    }

    /** The activities the member is registered to, past ones included. */
    public List<MyActivity> activities(Long memberId, ClubState st) {
        MemberView m = st.member(memberId).orElseThrow(() -> ApiException.notFound("Adhérent introuvable."));
        return st.activities().stream().filter(a -> m.activityIds().contains(a.id()))
                .sorted((a, b) -> b.startsAt().compareTo(a.startsAt()))
                .map(a -> new MyActivity(a.id(), a.name(), a.startsAt(), a.location(), a.past())).toList();
    }

    /**
     * Changes with anything the member area shows this member, the public schedule included ({@code siteVersion}).
     * The staff's notes are part of the member view: editing one only causes a needless reload.
     */
    public String version(Long memberId, ClubState st, String siteVersion) {
        return Integer.toHexString(Objects.hash(me(memberId, st), subscriptions(memberId, st), activities(memberId, st), siteVersion));
    }
}
