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
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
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

    ResultActions portalLogin(String phone, String password) throws Exception {
        return call(null, post("/api/portal/login"), Map.of("phone", phone, "password", password));
    }

    MockHttpSession session(ResultActions r) {
        return (MockHttpSession) r.andReturn().getRequest().getSession();
    }

    /** First sign-in with the code, then the password choice. */
    MockHttpSession memberWithPassword(String phone, long memberId, String password) throws Exception {
        MockHttpSession s = session(portalLogin(phone, createAccess(memberId)).andExpect(status().isOk()));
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
}
