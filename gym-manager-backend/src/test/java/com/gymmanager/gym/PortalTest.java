package com.gymmanager.gym;

import com.gymmanager.gym.AcceptanceTest.MutableClock;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.core.io.ClassPathResource;
import jakarta.servlet.http.Cookie;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.net.URLDecoder;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Member area: sign-in, access managed from the member card, and the separation from the staff application. */
@SpringBootTest
@AutoConfigureMockMvc
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_EACH_TEST_METHOD)
class PortalTest {

    @TestConfiguration
    static class FixedClock {
        @Bean
        @Primary
        MutableClock fixedClock() {
            return new MutableClock(new AtomicReference<>(Instant.parse("2026-11-18T10:00:00Z")), ZoneOffset.UTC);
        }
    }

    private static final Pattern CODE = Pattern.compile("code provisoire : (\\S+)");

    @Autowired
    MockMvc mvc;
    @Autowired
    MutableClock clock;
    @Autowired
    JdbcTemplate jdbc;

    MockHttpSession admin;

    @BeforeEach
    void loginAdmin() throws Exception {
        admin = (MockHttpSession) mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content(AcceptanceTest.json(Map.of("username", "admin", "password", "admin123"))))
                .andExpect(status().isOk()).andReturn().getRequest().getSession();
        call(admin, post("/api/auth/change-password"), Map.of("currentPassword", "admin123", "newPassword", "Admin2026"))
                .andExpect(status().isOk());
    }

    // ------------------------------------------------------------------ helpers

    ResultActions call(MockHttpSession s, MockHttpServletRequestBuilder b, Object body) throws Exception {
        if (s != null) b.session(s);
        if (body != null) b.contentType(MediaType.APPLICATION_JSON).content(AcceptanceTest.json(body));
        return mvc.perform(b);
    }

    <T> T read(ResultActions r, String path) throws Exception {
        return JsonPath.read(r.andReturn().getResponse().getContentAsString(), path);
    }

    long memberId(String code) throws Exception {
        List<Number> ids = read(call(admin, get("/api/members"), null), "$[?(@.code=='" + code + "')].id");
        return ids.getFirst().longValue();
    }

    /** Phone of the first member matching a JsonPath filter, e.g. "@.paid > 0". */
    String phoneWhere(String filter) throws Exception {
        List<String> phones = read(call(admin, get("/api/members"), null), "$[?(" + filter + ")].phone");
        assertThat(phones).as(filter).isNotEmpty();
        return phones.getFirst();
    }

    String memberCode(String phone) throws Exception {
        List<String> codes = read(call(admin, get("/api/members"), null), "$[?(@.phone=='" + phone + "')].code");
        return codes.getFirst();
    }

    /** Creates (or renews) the access and returns the temporary code carried by the WhatsApp link. */
    String createAccess(long memberId) throws Exception {
        String link = read(call(admin, post("/api/members/" + memberId + "/portal-access"), null).andExpect(status().isOk()), "$.whatsappLink");
        Matcher m = CODE.matcher(URLDecoder.decode(link.substring(link.indexOf("?text=") + 6), StandardCharsets.UTF_8));
        assertThat(m.find()).as(link).isTrue();
        return m.group(1);
    }

    /** A device: the GM_DEVICE cookie of a browser (43 base64url characters, like the ones the server issues). */
    static Cookie device(char c) {
        return new Cookie("GM_DEVICE", String.valueOf(c).repeat(43));
    }

    /** The member's usual browser, used by every sign-in that does not name another one. */
    static final Cookie PHONE = device('p');

    ResultActions portalLogin(String phone, String password) throws Exception {
        return portalLogin(phone, password, PHONE);
    }

    ResultActions portalLogin(String phone, String password, Cookie device) throws Exception {
        MockHttpServletRequestBuilder b = post("/api/portal/login").header(HttpHeaders.USER_AGENT,
                "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
        if (device != null) b.cookie(device);
        return call(null, b, Map.of("phone", phone, "password", password));
    }

    MockHttpSession session(ResultActions r) {
        return (MockHttpSession) r.andReturn().getRequest().getSession();
    }

    /** First sign-in with the code, then the password choice. */
    MockHttpSession memberWithPassword(String phone, long memberId, String password) throws Exception {
        return memberWithPassword(phone, memberId, password, PHONE);
    }

    MockHttpSession memberWithPassword(String phone, long memberId, String password, Cookie device) throws Exception {
        MockHttpSession s = session(portalLogin(phone, createAccess(memberId), device).andExpect(status().isOk()));
        call(s, post("/api/portal/change-password"), Map.of("newPassword", password)).andExpect(status().isOk());
        return s;
    }

    // ------------------------------------------------------------------ tests

    @Test
    @DisplayName("Le pays choisi à la connexion sert à lire le numéro national ; la liste des pays est publique")
    void loginCountry() throws Exception {
        call(null, get("/api/public/phone-countries"), null).andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.code == 'MA')].dialCode").value("212"))
                .andExpect(jsonPath("$[?(@.code == 'FR')].dialCode").value("33"));
        long id = memberId(memberCode("0646913810"));
        jdbc.update("UPDATE members SET phone = '+33612345678' WHERE id = ?", id);
        String temp = createAccess(id);
        call(null, post("/api/portal/login"), Map.of("phone", "06 12 34 56 78", "country", "MA", "password", temp))
                .andExpect(status().isUnauthorized());
        call(null, post("/api/portal/login"), Map.of("phone", "06 12 34 56 78", "country", "FR", "password", temp))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("Première connexion avec le code, téléphone saisi en national ou en E.164, puis choix du mot de passe obligatoire")
    void firstLogin() throws Exception {
        String code = memberCode("0646913810");
        long id = memberId(code);
        call(admin, get("/api/members/by-code/" + code), null).andExpect(jsonPath("$.portalAccess.status").value("NONE"));
        String temp = createAccess(id);
        call(admin, get("/api/members/by-code/" + code), null).andExpect(jsonPath("$.portalAccess.status").value("PENDING"));

        MockHttpSession s = session(portalLogin("06 46 91 38 10", temp).andExpect(status().isOk())
                .andExpect(jsonPath("$.mustChangePassword").value(true)).andExpect(jsonPath("$.code").value(code)));
        call(s, get("/api/portal/subscriptions"), null).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("MUST_CHANGE_PASSWORD"));
        call(s, post("/api/portal/change-password"), Map.of("newPassword", "court")).andExpect(status().isBadRequest());
        call(s, post("/api/portal/change-password"), Map.of("newPassword", "Adherent2026")).andExpect(status().isOk())
                .andExpect(jsonPath("$.mustChangePassword").value(false));
        call(s, get("/api/portal/subscriptions"), null).andExpect(status().isOk());
        call(admin, get("/api/members/by-code/" + code), null).andExpect(jsonPath("$.portalAccess.status").value("ACTIVE"))
                .andExpect(jsonPath("$.portalAccess.lastLoginAt").isNotEmpty());

        // the code was used: only the chosen password works now, typed in E.164 this time
        portalLogin("+212646913810", temp).andExpect(status().isUnauthorized());
        portalLogin("+212646913810", "Adherent2026").andExpect(status().isOk()).andExpect(jsonPath("$.mustChangePassword").value(false));
    }

    @Test
    @DisplayName("L'accueil de l'adhérent montre les mêmes valeurs que sa fiche côté gestion, sans les notes internes")
    void homeMatchesMemberCard() throws Exception {
        String code = memberCode("0646913810");
        long id = memberId(code);
        call(admin, patch("/api/members/" + id + "/notes"),
                Map.of("notes", "Note interne au club")).andExpect(status().isOk());
        call(admin, put("/api/settings"), Map.of("values", Map.of("club.phone", "0522000000"))).andExpect(status().isOk());
        MockHttpSession s = memberWithPassword("0646913810", id, "Adherent2026");
        String card = call(admin, get("/api/members/by-code/" + code), null).andReturn().getResponse().getContentAsString();
        String me = call(s, get("/api/portal/me"), null).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        for (String field : List.of("remainingDays", "endDate", "state", "situation", "balance", "paymentStatus", "pack.name", "sports[*].name")) {
            Object expected = JsonPath.read(card, "$.member." + field);
            assertThat((Object) JsonPath.read(me, "$.member." + field)).as(field).isEqualTo(expected);
        }
        assertThat(me).doesNotContain("Note interne au club");
        assertThat((String) JsonPath.read(me, "$.whatsappClub")).startsWith("https://wa.me/");
    }

    @Test
    @DisplayName("Un code de plus de 72 h est refusé avec la réponse générique")
    void expiredCode() throws Exception {
        String temp = createAccess(memberId(memberCode("0646913810")));
        clock.advance(Duration.ofHours(72).plusMinutes(1));
        portalLogin("0646913810", temp).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("BAD_CREDENTIALS"));
    }

    @Test
    @DisplayName("Les échecs avec un code expiré comptent : au 6e, 429")
    void expiredCodeFailuresCount() throws Exception {
        String temp = createAccess(memberId(memberCode("0646913810")));
        clock.advance(Duration.ofHours(73));
        for (int i = 0; i < 5; i++) portalLogin("0646913810", temp).andExpect(status().isUnauthorized());
        portalLogin("0646913810", temp).andExpect(status().isTooManyRequests());
    }

    @Test
    @DisplayName("Un code utilisé sans choisir de mot de passe cesse de fonctionner 72 h après son envoi")
    void promotedCodeExpires() throws Exception {
        String temp = createAccess(memberId(memberCode("0646913810")));
        clock.advance(Duration.ofHours(1));
        portalLogin("0646913810", temp).andExpect(status().isOk()).andExpect(jsonPath("$.mustChangePassword").value(true));
        portalLogin("0646913810", temp).andExpect(status().isOk());
        clock.advance(Duration.ofHours(72));
        portalLogin("0646913810", temp).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("BAD_CREDENTIALS"));

        // a new code replaces the used one instead of giving it the new expiry
        String second = createAccess(memberId(memberCode("0646913810")));
        portalLogin("0646913810", temp).andExpect(status().isUnauthorized());
        portalLogin("0646913810", second).andExpect(status().isOk()).andExpect(jsonPath("$.mustChangePassword").value(true));
    }

    @Test
    @DisplayName("Au 6e mot de passe faux, l'adhérent reçoit 429 ; même limite pour la connexion du personnel")
    void throttled() throws Exception {
        createAccess(memberId(memberCode("0646913810")));
        for (int i = 0; i < 5; i++) portalLogin("0646913810", "Mauvais" + i).andExpect(status().isUnauthorized());
        portalLogin("+212646913810", "Mauvais").andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.message").value("Trop de tentatives, réessayez dans quelques minutes."));
        // the window slides: after 15 minutes, the member may try again
        clock.advance(Duration.ofMinutes(16));
        portalLogin("0646913810", "Mauvais").andExpect(status().isUnauthorized());

        for (int i = 0; i < 5; i++) {
            call(null, post("/api/auth/login"), Map.of("username", "accueil", "password", "mauvais")).andExpect(status().isUnauthorized());
        }
        call(null, post("/api/auth/login"), Map.of("username", "accueil", "password", "mauvais")).andExpect(status().isTooManyRequests());
    }

    @Test
    @DisplayName("Un accès révoqué ou un adhérent supprimé ferme la session au prochain appel")
    void revokedOrDeleted() throws Exception {
        long sara = memberId(memberCode("0646913810"));
        MockHttpSession s = memberWithPassword("0646913810", sara, "Adherent2026");
        call(admin, delete("/api/members/" + sara + "/portal-access"), null).andExpect(status().isNoContent());
        call(s, get("/api/portal/me"), null).andExpect(status().isUnauthorized());
        assertThat(s.isInvalid()).isTrue();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM member_accounts", Long.class)).isZero();

        String unpaid = phoneWhere("@.paid == 0");
        long omar = memberId(memberCode(unpaid));
        MockHttpSession o = memberWithPassword(unpaid, omar, "Adherent2026");
        call(admin, delete("/api/members/" + omar), null).andExpect(status().isNoContent());
        call(o, get("/api/portal/subscriptions"), null).andExpect(status().isUnauthorized());
        assertThat(o.isInvalid()).isTrue();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM member_accounts", Long.class)).isZero();
    }

    @Test
    @DisplayName("Cloisonnement : l'adhérent n'atteint pas l'API de gestion, le personnel n'atteint pas l'espace adhérent")
    void separation() throws Exception {
        MockHttpSession s = memberWithPassword("0646913810", memberId(memberCode("0646913810")), "Adherent2026");
        call(s, get("/api/members"), null).andExpect(status().isForbidden());
        call(s, get("/api/auth/me"), null).andExpect(status().isForbidden());
        call(s, get("/api/dashboard"), null).andExpect(status().isForbidden());
        call(s, post("/api/payments"), Map.of("memberId", 1, "amount", 1, "method", "ESPECES")).andExpect(status().isForbidden());
        // the session is kept
        call(s, get("/api/portal/me"), null).andExpect(status().isOk());

        call(admin, get("/api/portal/me"), null).andExpect(status().isForbidden());
        call(admin, get("/api/portal/subscriptions"), null).andExpect(status().isForbidden());
        call(admin, get("/api/members"), null).andExpect(status().isOk());
        call(null, get("/api/portal/me"), null).andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("Reçus : le sien s'ouvre comme côté gestion, celui d'un autre adhérent est introuvable")
    void receipts() throws Exception {
        String phone = phoneWhere("@.paid > 0");
        long id = memberId(memberCode(phone));
        MockHttpSession s = memberWithPassword(phone, id, "Adherent2026");
        String subscriptions = call(s, get("/api/portal/subscriptions"), null).andReturn().getResponse().getContentAsString();
        for (String internal : List.of("\"createdBy\"", "\"note\"", "\"updatedBy\"", "\"cancelledBy\"", "\"cancelReason\"")) {
            assertThat(subscriptions).as(internal).doesNotContain(internal);
        }
        List<Number> mine = JsonPath.read(subscriptions, "$[*].payments[?(@.cancelled == false)].id");
        assertThat(mine).isNotEmpty();
        long own = mine.getFirst().longValue();
        byte[] portal = call(s, get("/api/portal/payments/" + own + "/receipt.pdf"), null).andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.APPLICATION_PDF)).andReturn().getResponse().getContentAsByteArray();
        byte[] staff = call(admin, get("/api/payments/" + own + "/receipt.pdf"), null).andReturn().getResponse().getContentAsByteArray();
        assertThat(AcceptanceTest.pdfText(portal)).isEqualTo(AcceptanceTest.pdfText(staff));

        List<Number> others = read(call(admin, get("/api/payments?from=2020-01-01&to=2026-11-18"), null), "$[?(@.memberId != " + id + ")].id");
        call(s, get("/api/portal/payments/" + others.getFirst() + "/receipt.pdf"), null).andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("Accès créé deux fois : nouveau code, l'ancien mot de passe vaut jusqu'à l'utilisation du code")
    void accessCreatedTwice() throws Exception {
        String code = memberCode("0646913810");
        long id = memberId(code);
        memberWithPassword("0646913810", id, "Adherent2026");
        String second = createAccess(id);
        call(admin, get("/api/members/by-code/" + code), null).andExpect(jsonPath("$.portalAccess.status").value("ACTIVE"));
        portalLogin("0646913810", second).andExpect(status().isOk()).andExpect(jsonPath("$.mustChangePassword").value(true));
        portalLogin("0646913810", "Adherent2026").andExpect(status().isUnauthorized());

        // a used code still awaiting the password choice is not a chosen password: a new code replaces it
        String third = createAccess(id);
        portalLogin("0646913810", second).andExpect(status().isUnauthorized());
        portalLogin("0646913810", third).andExpect(status().isOk());
    }

    @Test
    @DisplayName("Deux adhérents ne peuvent pas avoir un accès sur le même numéro")
    void uniquePhone() throws Exception {
        long sara = memberId(memberCode("0646913810"));
        long omar = memberId(memberCode("0623756669"));
        createAccess(sara);
        jdbc.update("UPDATE members SET phone = '+212646913810' WHERE id = ?", omar);
        call(admin, post("/api/members/" + omar + "/portal-access"), null).andExpect(status().isConflict());
    }

    @Test
    @DisplayName("L'adhérent gère sa propre photo")
    void photo() throws Exception {
        long id = memberId(memberCode("0646913810"));
        MockHttpSession s = memberWithPassword("0646913810", id, "Adherent2026");
        var png = new MockMultipartFile("file", "photo.png", "image/png", new ClassPathResource("static/test-cache/pixel.png").getContentAsByteArray());
        mvc.perform(multipart("/api/portal/photo").file(png).session(s)).andExpect(status().isOk()).andExpect(jsonPath("$.hasPhoto").value(true));
        call(s, get("/api/portal/photo"), null).andExpect(status().isOk()).andExpect(content().contentType("image/png"));
        call(admin, get("/api/members/" + id + "/photo"), null).andExpect(status().isOk());
        call(s, delete("/api/portal/photo"), null).andExpect(status().isOk()).andExpect(jsonPath("$.hasPhoto").value(false));
        call(s, get("/api/portal/photo"), null).andExpect(status().isNotFound());
    }

    // ------------------------------------------------------------------ one session, one device

    @Test
    @DisplayName("Deuxième connexion : la première session reçoit 401 SESSION_REPLACED et est invalidée")
    void secondSignInReplacesSession() throws Exception {
        MockHttpSession first = memberWithPassword("0646913810", memberId(memberCode("0646913810")), "Adherent2026");
        call(first, get("/api/portal/me"), null).andExpect(status().isOk());
        MockHttpSession second = session(portalLogin("0646913810", "Adherent2026").andExpect(status().isOk()));
        call(first, get("/api/portal/me"), null).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("SESSION_REPLACED"))
                .andExpect(jsonPath("$.message").value("Vous avez été déconnecté : votre compte est maintenant utilisé sur un autre appareil."));
        assertThat(first.isInvalid()).isTrue();
        call(second, get("/api/portal/me"), null).andExpect(status().isOk());

        // same rule when the second sign-in comes from another device (the free change)
        MockHttpSession third = session(portalLogin("0646913810", "Adherent2026", device('t')).andExpect(status().isOk()));
        call(second, get("/api/portal/subscriptions"), null).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("SESSION_REPLACED"));
        call(third, get("/api/portal/subscriptions"), null).andExpect(status().isOk());
    }

    @Test
    @DisplayName("Premier appareil : posé en cookie s'il manque, il devient l'appareil actif avec 1 changement restant")
    void firstDevice() throws Exception {
        String code = memberCode("0646913810");
        long id = memberId(code);
        String temp = createAccess(id);
        var login = portalLogin("0646913810", temp, null).andExpect(status().isOk())
                .andExpect(jsonPath("$.device.label").value("iPhone · Safari"))
                .andExpect(jsonPath("$.device.since").isNotEmpty())
                .andExpect(jsonPath("$.device.changesLeft").value(1)).andReturn().getResponse();
        String setCookie = login.getHeaders(HttpHeaders.SET_COOKIE).stream().filter(h -> h.startsWith("GM_DEVICE=")).findFirst().orElseThrow();
        assertThat(setCookie).contains("HttpOnly").contains("SameSite=Strict").contains("Path=/api/portal").contains("Max-Age=34560000");
        String value = setCookie.substring("GM_DEVICE=".length(), setCookie.indexOf(';'));
        assertThat(value).matches("[A-Za-z0-9_-]{43}");
        assertThat(jdbc.queryForObject("SELECT device_hash FROM member_devices", String.class)).hasSize(64).isNotEqualTo(value);

        call(admin, get("/api/members/by-code/" + code), null)
                .andExpect(jsonPath("$.portalAccess.device.label").value("iPhone · Safari"))
                .andExpect(jsonPath("$.portalAccess.device.lastSeenAt").isNotEmpty())
                .andExpect(jsonPath("$.portalAccess.pendingDevice").isEmpty())
                .andExpect(jsonPath("$.portalAccess.deviceChangesLeft").value(1));
        // the cookie it received identifies it: no change is used
        MockHttpSession s = session(portalLogin("0646913810", temp, new Cookie("GM_DEVICE", value)).andExpect(status().isOk()));
        call(s, post("/api/portal/change-password"), Map.of("newPassword", "Adherent2026")).andExpect(status().isOk())
                .andExpect(jsonPath("$.device.changesLeft").value(1));
    }

    @Test
    @DisplayName("Changement libre : un autre appareil devient l'appareil actif, il reste 0 changement")
    void freeChange() throws Exception {
        String code = memberCode("0646913810");
        memberWithPassword("0646913810", memberId(code), "Adherent2026");
        portalLogin("0646913810", "Adherent2026", device('t')).andExpect(status().isOk())
                .andExpect(jsonPath("$.device.changesLeft").value(0));
        call(admin, get("/api/members/by-code/" + code), null).andExpect(jsonPath("$.portalAccess.deviceChangesLeft").value(0));
        assertThat(jdbc.queryForList("SELECT status FROM member_devices ORDER BY id", String.class)).containsExactly("RETIRED", "ACTIVE");
        // the active device signs in as usual
        portalLogin("0646913810", "Adherent2026", device('t')).andExpect(status().isOk());
    }

    @Test
    @DisplayName("Troisième appareil : 403 DEVICE_APPROVAL_REQUIRED sans session, demande visible sur la fiche ; l'ancien appareil est traité de même")
    void thirdDeviceRefused() throws Exception {
        String code = memberCode("0646913810");
        MockHttpSession s = memberWithPassword("0646913810", memberId(code), "Adherent2026");
        MockHttpSession tablet = session(portalLogin("0646913810", "Adherent2026", device('t')).andExpect(status().isOk()));
        var refused = portalLogin("0646913810", "Adherent2026", device('x')).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("DEVICE_APPROVAL_REQUIRED"));
        assertThat(refused.andReturn().getRequest().getSession(false)).satisfiesAnyOf(
                x -> assertThat(x).isNull(), x -> assertThat(x.getAttributeNames().hasMoreElements()).isFalse());
        // the active device keeps its session
        call(tablet, get("/api/portal/me"), null).andExpect(status().isOk());
        call(admin, get("/api/members/by-code/" + code), null)
                .andExpect(jsonPath("$.portalAccess.pendingDevice.label").value("iPhone · Safari"))
                .andExpect(jsonPath("$.portalAccess.pendingDevice.requestedAt").isNotEmpty());

        // the former device was retired: it is another device too, and its request replaces the older one
        portalLogin("0646913810", "Adherent2026", PHONE).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("DEVICE_APPROVAL_REQUIRED"));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM member_devices WHERE status = 'PENDING'", Long.class)).isOne();
        call(s, get("/api/portal/me"), null).andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("Autorisation du club : appareil actif, 1 changement, sessions fermées ; l'adhérent se connecte depuis cet appareil")
    void approval() throws Exception {
        String code = memberCode("0646913810");
        long id = memberId(code);
        memberWithPassword("0646913810", id, "Adherent2026");
        MockHttpSession tablet = session(portalLogin("0646913810", "Adherent2026", device('t')).andExpect(status().isOk()));
        call(admin, post("/api/members/" + id + "/portal-access/device-approval"), null).andExpect(status().isConflict());
        portalLogin("0646913810", "Adherent2026", device('x')).andExpect(status().isForbidden());

        call(admin, post("/api/members/" + id + "/portal-access/device-approval"), null).andExpect(status().isOk())
                .andExpect(jsonPath("$.pendingDevice").isEmpty())
                .andExpect(jsonPath("$.device.label").value("iPhone · Safari"))
                .andExpect(jsonPath("$.deviceChangesLeft").value(1));
        call(tablet, get("/api/portal/me"), null).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("SESSION_REPLACED"));
        portalLogin("0646913810", "Adherent2026", device('x')).andExpect(status().isOk()).andExpect(jsonPath("$.device.changesLeft").value(1));

        // a member has no say in it
        MockHttpSession member = session(portalLogin("0646913810", "Adherent2026", device('x')));
        call(member, post("/api/members/" + id + "/portal-access/device-approval"), null).andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("Navigateur neuf refusé : le cookie GM_DEVICE posé sur le 403 est celui que le club autorise, puis la connexion passe")
    void freshBrowserApprovedByCookie() throws Exception {
        long id = memberId(memberCode("0646913810"));
        memberWithPassword("0646913810", id, "Adherent2026");
        portalLogin("0646913810", "Adherent2026", device('t')).andExpect(status().isOk());

        var refused = portalLogin("0646913810", "Adherent2026", null).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("DEVICE_APPROVAL_REQUIRED")).andReturn().getResponse();
        String setCookie = refused.getHeaders(HttpHeaders.SET_COOKIE).stream().filter(h -> h.startsWith("GM_DEVICE=")).findFirst().orElseThrow();
        Cookie issued = new Cookie("GM_DEVICE", setCookie.substring("GM_DEVICE=".length(), setCookie.indexOf(';')));

        call(admin, post("/api/members/" + id + "/portal-access/device-approval"), null).andExpect(status().isOk());
        portalLogin("0646913810", "Adherent2026", issued).andExpect(status().isOk()).andExpect(jsonPath("$.device.changesLeft").value(1));
    }

    @Test
    @DisplayName("Mauvais mot de passe sur un nouvel appareil : 401 générique, aucune demande créée, l'échec compte ; un refus d'appareil ne compte pas")
    void wrongPasswordOnNewDevice() throws Exception {
        memberWithPassword("0646913810", memberId(memberCode("0646913810")), "Adherent2026");
        portalLogin("0646913810", "Adherent2026", device('t')).andExpect(status().isOk());
        for (int i = 0; i < 5; i++) {
            portalLogin("0646913810", "Mauvais" + i, device('x')).andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("BAD_CREDENTIALS"));
        }
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM member_devices WHERE status = 'PENDING'", Long.class)).isZero();
        portalLogin("0646913810", "Adherent2026", device('x')).andExpect(status().isTooManyRequests());

        clock.advance(Duration.ofMinutes(16));
        for (int i = 0; i < 6; i++) {
            portalLogin("0646913810", "Adherent2026", device('x')).andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("DEVICE_APPROVAL_REQUIRED"));
        }
    }

    @Test
    @DisplayName("Renvoyer un code ne touche ni à l'appareil ni au compteur ; la révocation efface les appareils")
    void resendAndRevoke() throws Exception {
        String code = memberCode("0646913810");
        long id = memberId(code);
        memberWithPassword("0646913810", id, "Adherent2026");
        portalLogin("0646913810", "Adherent2026", device('t')).andExpect(status().isOk());
        createAccess(id);
        call(admin, get("/api/members/by-code/" + code), null).andExpect(jsonPath("$.portalAccess.deviceChangesLeft").value(0))
                .andExpect(jsonPath("$.portalAccess.device").isNotEmpty());
        call(admin, delete("/api/members/" + id + "/portal-access"), null).andExpect(status().isNoContent());
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM member_devices", Long.class)).isZero();
    }

    @Test
    @DisplayName("Libellé lisible de l'appareil tiré du User-Agent")
    void deviceLabels() throws Exception {
        long id = memberId(memberCode("0646913810"));
        String temp = createAccess(id);
        call(null, post("/api/portal/login").cookie(device('a')).header(HttpHeaders.USER_AGENT,
                        "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36"),
                Map.of("phone", "0646913810", "password", temp)).andExpect(jsonPath("$.device.label").value("Téléphone Android · Chrome"));
    }

    // ------------------------------------------------------------------ live updates

    /** Events of a type received so far on an open stream, waiting up to 3 s for {@code expected} of them. */
    int events(MvcResult stream, String name, int expected) throws Exception {
        long until = System.currentTimeMillis() + 3000;
        int n;
        do {
            n = stream.getResponse().getContentAsString().split("event:" + name + "\n", -1).length - 1;
            if (n >= expected) return n;
            Thread.sleep(50);
        } while (System.currentTimeMillis() < until);
        return n;
    }

    @Test
    @DisplayName("Espace adhérent en direct : un paiement saisi par le club est signalé à l'adhérent seulement, la révocation ferme le flux")
    void liveUpdates() throws Exception {
        String phone = "0646913810";
        long id = memberId(memberCode(phone));
        MockHttpSession s = memberWithPassword(phone, id, "Adherent2026");
        MvcResult stream = call(s, get("/api/portal/events"), null).andExpect(request().asyncStarted()).andReturn();
        assertThat(events(stream, "portal", 1)).as("version initiale").isEqualTo(1);

        long other = memberId(memberCode(phoneWhere("@.phone != '" + phone + "' && @.subscriptionId")));
        call(admin, post("/api/payments"), Map.of("memberId", other, "amount", 1, "method", "ESPECES")).andExpect(status().isOk());
        Thread.sleep(1500);
        assertThat(events(stream, "portal", 1)).as("paiement d'un autre adhérent").isEqualTo(1);

        call(admin, post("/api/payments"), Map.of("memberId", id, "amount", 1, "method", "ESPECES")).andExpect(status().isOk());
        assertThat(events(stream, "portal", 2)).as("paiement de l'adhérent").isEqualTo(2);

        call(admin, delete("/api/members/" + id + "/portal-access"), null).andExpect(status().isNoContent());
        assertThat(events(stream, "ended", 1)).as("accès révoqué").isEqualTo(1);
    }

    // ------------------------------------------------------------------ dynamic QR code

    String qrToken(MockHttpSession member) throws Exception {
        return read(call(member, get("/api/portal/qr"), null).andExpect(status().isOk()), "$.token");
    }

    ResultActions scan(MockHttpSession staff, String token) throws Exception {
        return call(staff, get("/api/members/scan/" + token), null);
    }

    ResultActions expired(ResultActions r) throws Exception {
        return r.andExpect(status().isGone()).andExpect(jsonPath("$.code").value("QR_EXPIRED"))
                .andExpect(jsonPath("$.message").value("QR code expiré : demandez à l'adhérent de le présenter à nouveau."));
    }

    MockHttpSession staffWith(String username, String... permissions) throws Exception {
        long role = ((Number) read(call(admin, post("/api/roles"), Map.of("name", "Rôle " + username, "permissions", List.of(permissions)))
                .andExpect(status().isOk()), "$.id")).longValue();
        call(admin, post("/api/users"), Map.of("username", username, "password", "Temp2026xx", "roleId", role)).andExpect(status().isOk());
        MockHttpSession s = (MockHttpSession) call(null, post("/api/auth/login"), Map.of("username", username, "password", "Temp2026xx"))
                .andExpect(status().isOk()).andReturn().getRequest().getSession();
        call(s, post("/api/auth/change-password"), Map.of("currentPassword", "Temp2026xx", "newPassword", "Perm2026xx")).andExpect(status().isOk());
        return s;
    }

    @Test
    @DisplayName("QR valide : le scan renvoie le code et le résumé de l'adhérent, aussi pour un rôle qui n'a que la fiche adhérent")
    void qrValid() throws Exception {
        String code = memberCode("0646913810");
        MockHttpSession s = memberWithPassword("0646913810", memberId(code), "Adherent2026");
        String token = qrToken(s);
        assertThat(token).matches("[A-Za-z0-9_-]+").hasSizeLessThanOrEqualTo(43);
        scan(admin, token).andExpect(status().isOk()).andExpect(jsonPath("$.code").value(code))
                .andExpect(jsonPath("$.member.code").value(code)).andExpect(jsonPath("$.member.state").isString())
                .andExpect(jsonPath("$.member.hasPhoto").isBoolean());
        scan(staffWith("lecteur", "MEMBER_CARD"), token).andExpect(status().isOk()).andExpect(jsonPath("$.code").value(code));
    }

    @Test
    @DisplayName("QR scanné tard : la période précédente est acceptée, au-delà (capture d'écran) 410 QR code expiré")
    void qrLateAndScreenshot() throws Exception {
        String code = memberCode("0646913810");
        MockHttpSession s = memberWithPassword("0646913810", memberId(code), "Adherent2026");
        clock.advance(Duration.ofMillis(4_900));
        String token = qrToken(s);
        clock.advance(Duration.ofSeconds(5));
        scan(admin, token).andExpect(status().isOk()).andExpect(jsonPath("$.code").value(code));
        assertThat(qrToken(s)).isNotEqualTo(token);
        clock.advance(Duration.ofSeconds(5));
        expired(scan(admin, token));
        clock.advance(Duration.ofSeconds(5));
        expired(scan(admin, token));
    }

    @Test
    @DisplayName("QR émis en fin de période : renewIn jusqu'à la fin de la période, validFor jusqu'à la fin de la suivante ; accepté jusque-là, refusé après")
    void qrTiming() throws Exception {
        String code = memberCode("0646913810");
        MockHttpSession s = memberWithPassword("0646913810", memberId(code), "Adherent2026");
        call(s, get("/api/portal/qr"), null).andExpect(jsonPath("$.renewIn").value(5000)).andExpect(jsonPath("$.validFor").value(10000));
        clock.advance(Duration.ofMillis(4_900));
        ResultActions r = call(s, get("/api/portal/qr"), null).andExpect(status().isOk())
                .andExpect(jsonPath("$.renewIn").value(100)).andExpect(jsonPath("$.validFor").value(5100));
        String token = read(r, "$.token");
        clock.advance(Duration.ofMillis(5_099));
        scan(admin, token).andExpect(status().isOk()).andExpect(jsonPath("$.code").value(code));
        clock.advance(Duration.ofMillis(1));
        expired(scan(admin, token));
    }

    @Test
    @DisplayName("QR falsifié : signature modifiée, autre adhérent ou jeton illisible → 410")
    void qrForged() throws Exception {
        long id = memberId(memberCode("0646913810"));
        MockHttpSession s = memberWithPassword("0646913810", id, "Adherent2026");
        String token = qrToken(s);
        byte[] raw = Base64.getUrlDecoder().decode(token);
        byte[] signature = raw.clone();
        signature[raw.length - 1] ^= 1;
        expired(scan(admin, Base64.getUrlEncoder().withoutPadding().encodeToString(signature)));
        byte[] other = raw.clone();
        ByteBuffer.wrap(other).putLong(memberId(memberCode("0623756669")));
        expired(scan(admin, Base64.getUrlEncoder().withoutPadding().encodeToString(other)));
        expired(scan(admin, "pas-un-jeton"));
        expired(scan(admin, token.substring(1)));
        scan(admin, token).andExpect(status().isOk());
    }

    @Test
    @DisplayName("QR émis avant une connexion sur un autre appareil → 410")
    void qrSessionReplaced() throws Exception {
        MockHttpSession s = memberWithPassword("0646913810", memberId(memberCode("0646913810")), "Adherent2026");
        String token = qrToken(s);
        MockHttpSession other = session(portalLogin("0646913810", "Adherent2026", device('t')).andExpect(status().isOk()));
        expired(scan(admin, token));
        call(s, get("/api/portal/qr"), null).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("SESSION_REPLACED"));
        scan(admin, qrToken(other)).andExpect(status().isOk());
    }

    @Test
    @DisplayName("QR d'un adhérent dont l'accès est révoqué → 410")
    void qrRevoked() throws Exception {
        long id = memberId(memberCode("0646913810"));
        MockHttpSession s = memberWithPassword("0646913810", id, "Adherent2026");
        String token = qrToken(s);
        call(admin, delete("/api/members/" + id + "/portal-access"), null).andExpect(status().isNoContent());
        expired(scan(admin, token));
    }

    @Test
    @DisplayName("Scan réservé au personnel ayant MEMBERS ou MEMBER_CARD : 403 sinon ; le QR est réservé à l'adhérent")
    void qrPermissions() throws Exception {
        MockHttpSession s = memberWithPassword("0646913810", memberId(memberCode("0646913810")), "Adherent2026");
        String token = qrToken(s);
        scan(staffWith("intendant", "CHARGES"), token).andExpect(status().isForbidden());
        scan(s, token).andExpect(status().isForbidden());
        scan(null, token).andExpect(status().isUnauthorized());
        call(admin, get("/api/portal/qr"), null).andExpect(status().isForbidden());
    }
}
