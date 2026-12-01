package com.gymmanager.gym.web;

import com.gymmanager.gym.common.ApiException;
import com.gymmanager.gym.common.FileStorage;
import com.gymmanager.gym.security.MemberQrService;
import com.gymmanager.gym.security.PortalAccountService;
import com.gymmanager.gym.security.PortalAccountService.AccessCreated;
import com.gymmanager.gym.security.PortalAccountService.PortalAccess;
import com.gymmanager.gym.service.ClubState;
import com.gymmanager.gym.service.ClubStateService;
import com.gymmanager.gym.service.MemberService;
import com.gymmanager.gym.service.PaymentService;
import com.gymmanager.gym.service.Views.ActivityView;
import com.gymmanager.gym.service.Views.MemberView;
import com.gymmanager.gym.web.dto.Requests.ActiveRequest;
import com.gymmanager.gym.web.dto.Requests.MemberCheckRequest;
import com.gymmanager.gym.web.dto.Requests.MemberPreviewRequest;
import com.gymmanager.gym.web.dto.Requests.MemberRequest;
import com.gymmanager.gym.web.dto.Requests.NoteReminderAction;
import com.gymmanager.gym.web.dto.Requests.NotesRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

import java.util.List;

@RestController
@RequestMapping("/api/members")
@RequiredArgsConstructor
public class MemberController {
    private final ClubStateService state;
    private final MemberService service;
    private final PaymentService payments;
    private final FileStorage files;
    private final PortalAccountService portal;
    private final MemberQrService qr;

    @GetMapping
    public List<MemberView> list() {
        return state.load().members();
    }

    public record MemberCard(MemberView member, List<ActivityView> activities, String alertMessage, String whatsappLink,
                             List<com.gymmanager.gym.service.Views.SubscriptionView> subscriptions, java.time.LocalDate renewalStart,
                             PortalAccess portalAccess) {
    }

    /** Member card by code (e.g. A003): direct access by URL. */
    @GetMapping("/by-code/{code}")
    public MemberCard byCode(@PathVariable String code) {
        ClubState st = state.load();
        MemberView m = st.members().stream().filter(x -> x.code().equalsIgnoreCase(code)).findFirst()
                .orElseThrow(() -> ApiException.notFound("Aucun adhérent avec le code " + code + "."));
        var alert = ClubStateService.alertFor(m, st.cfg());
        boolean showWhatsapp = m.situation() == com.gymmanager.gym.rules.Rules.Situation.EXPIRED
                || m.situation() == com.gymmanager.gym.rules.Rules.Situation.SOON;
        var periods = st.subscriptions().stream().filter(s -> s.memberId().equals(m.id()))
                .sorted((a, b) -> b.startDate().compareTo(a.startDate())).toList();
        return new MemberCard(m, st.activities().stream().filter(a -> m.activityIds().contains(a.id())).toList(),
                showWhatsapp ? alert.message() : null, showWhatsapp ? alert.link() : null,
                periods, periods.isEmpty() ? st.today() : com.gymmanager.gym.rules.Rules.renewalStart(periods.getFirst().endDate(), st.today()),
                portal.access(m.id()));
    }

    /** {@code member} carries what the desk checks at a glance: photo, state, days left, balance. */
    public record ScannedMember(String code, MemberView member) {
    }

    /** The member behind a scanned QR code; 410 once it is no longer the one on the member's screen. */
    @GetMapping("/scan/{token}")
    public ScannedMember scan(@PathVariable String token) {
        String code = qr.verify(token).orElseThrow(() -> new ApiException(HttpStatus.GONE,
                "QR code expiré : demandez à l'adhérent de le présenter à nouveau.", null, "QR_EXPIRED"));
        MemberView m = state.load().members().stream().filter(x -> x.code().equalsIgnoreCase(code)).findFirst()
                .orElseThrow(() -> ApiException.notFound("Aucun adhérent avec le code " + code + "."));
        return new ScannedMember(code, m);
    }

    /** Creates the member area access, or sends a new temporary code; the WhatsApp link carries it to the member. */
    @PostMapping("/{id}/portal-access")
    public AccessCreated createPortalAccess(@PathVariable Long id) {
        return portal.createAccess(id, ServletUriComponentsBuilder.fromCurrentContextPath().build().toUriString());
    }

    /** Approves the device the member was refused on: it becomes their device and their open sessions close. */
    @PostMapping("/{id}/portal-access/device-approval")
    public PortalAccess approvePortalDevice(@PathVariable Long id) {
        return portal.approveDevice(id);
    }

    @DeleteMapping("/{id}/portal-access")
    public ResponseEntity<Void> revokePortalAccess(@PathVariable Long id) {
        portal.revoke(id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/check")
    public MemberService.IdentityCheck check(@RequestBody MemberCheckRequest r) {
        return service.checkIdentity(r);
    }

    @PostMapping("/preview")
    public MemberService.Preview preview(@RequestBody MemberPreviewRequest r) {
        return service.preview(r);
    }

    @PostMapping
    public MemberView create(@RequestBody MemberRequest r, java.security.Principal user) {
        Long id = payments.enroll(r, user.getName()).getId();
        return state.load().member(id).orElseThrow();
    }

    @PutMapping("/{id}")
    public MemberView update(@PathVariable Long id, @RequestBody MemberRequest r, java.security.Principal user) {
        service.save(id, r, user.getName());
        return state.load().member(id).orElseThrow();
    }

    @PatchMapping("/{id}/active")
    public ResponseEntity<Void> active(@PathVariable Long id, @RequestBody ActiveRequest r) {
        service.setActive(id, Boolean.TRUE.equals(r.active()));
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/note-reminders")
    public List<MemberService.NoteReminder> noteReminders() {
        return service.noteReminders();
    }

    @PostMapping("/note-reminders")
    public ResponseEntity<Void> treatNoteReminders(@RequestBody List<NoteReminderAction> actions) {
        service.treatNoteReminders(actions);
        return ResponseEntity.noContent().build();
    }

    @PatchMapping("/{id}/notes")
    public MemberView notes(@PathVariable Long id, @RequestBody NotesRequest r) {
        service.setNotes(id, r.notes());
        return state.load().member(id).orElseThrow();
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        service.delete(id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{id}/photo")
    public ResponseEntity<Resource> photo(@PathVariable Long id) {
        String name = service.photoName(id);
        return files.find(name)
                .<ResponseEntity<Resource>>map(p -> ResponseEntity.ok().contentType(FileStorage.mediaType(name))
                        .cacheControl(CacheControl.noCache().cachePrivate()).body(new FileSystemResource(p)))
                .orElse(ResponseEntity.notFound().build());
    }

    @PostMapping("/{id}/photo")
    public MemberView uploadPhoto(@PathVariable Long id, @RequestParam("file") MultipartFile file) {
        service.setPhoto(id, file);
        return state.load().member(id).orElseThrow();
    }

    @DeleteMapping("/{id}/photo")
    public ResponseEntity<Void> deletePhoto(@PathVariable Long id) {
        service.deletePhoto(id);
        return ResponseEntity.noContent().build();
    }
}
