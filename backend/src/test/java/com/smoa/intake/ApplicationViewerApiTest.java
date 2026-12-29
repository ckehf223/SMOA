package com.smoa.intake;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.security.crypto.password.Pbkdf2PasswordEncoder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import com.smoa.account.UnitOfWork;
import com.smoa.intake.persistence.YeobeakIntakeMapper;
import com.smoa.config.LibraryContext;
import com.smoa.config.SmoaProperties;
import com.smoa.crypto.ContactVault;
import com.smoa.settings.persistence.SystemSettingsMapper;
import com.smoa.support.ApiTestBase;
import com.smoa.support.TestClient;
import com.smoa.web.ApplicationViewerAdminController;

@Import(ApplicationViewerApiTest.Fixtures.class)
class ApplicationViewerApiTest extends ApiTestBase {
    static final String ADMIN = "/api/admin/application-viewer";
    static final String BASE = "/api/application-viewer/";
    static final String ID = UUID.randomUUID().toString();
    static final Map<String, String> ITEM = Map.of("applicationId", ID);
    static final String SECRET = UUID.randomUUID().toString();
    static final String PERSONAL = "가".repeat(8);
    static final String USER = "가상인도자";
    static final String OTHER = "다른인도자";
    static final Instant START = Instant.parse("2026-03-01T00:00:00Z");

    @TestConfiguration
    static class Fixtures {
        @Bean YeobeakIntakeMapper viewerRoster() { return mock(YeobeakIntakeMapper.class); }
        @Bean Clock viewerClock() { return mock(Clock.class); }
        @Bean SystemSettingsMapper mockSettings() { return mock(SystemSettingsMapper.class); }
        @Bean YeobeakApplicationService viewerData() { return mock(YeobeakApplicationService.class); }
        @Bean ApplicationViewerAccess viewerAccess(SystemSettingsMapper mapper, SmoaProperties props,
                ContactVault vault, Clock viewerClock, YeobeakIntakeMapper roster, UnitOfWork tx) {
            return new ApplicationViewerAccess(mapper, new LibraryContext(props), roster, vault, props, tx, viewerClock,
                    Pbkdf2PasswordEncoder.defaultsForSpringSecurity_v5_8(), SECRET);
        }
        @Bean ApplicationViewerController viewerController(ApplicationViewerAccess access, YeobeakApplicationService data) {
            return new ApplicationViewerController(access, data);
        }
        @Bean ApplicationViewerAdminController viewerAdmin(ApplicationViewerAccess access) {
            return new ApplicationViewerAdminController(access);
        }
    }

    @Autowired YeobeakIntakeMapper roster;
    @Autowired SystemSettingsMapper settings;
    @Autowired ContactVault vault;
    final Map<Long,String> passwords = new HashMap<>();
    final Map<Long,String> grants = new HashMap<>();
    @Autowired YeobeakApplicationService data;
    @Autowired Clock viewerClock;
    private final AtomicReference<String> stored = new AtomicReference<>();

    @BeforeEach void init() {
        reset(settings, data, viewerClock, roster);
        when(roster.viewerMembers(anyString(), eq("L3"))).thenReturn(List.of(member(41L, USER), member(42L, OTHER),
                member(43L, "동명이인"), member(44L, "동명이인"), Map.of("regionCode", "L2", "name", "다른지역", "memberId", 45L)));
        when(settings.lockViewerSetting("SYSTEM")).thenAnswer(inv -> stored.get());
        when(settings.selectViewerGrant(eq("SYSTEM"), anyLong())).thenAnswer(inv -> grants.get((long)inv.getArgument(1)));
        when(settings.viewerGrants("SYSTEM")).thenAnswer(inv -> grants.entrySet().stream()
                .filter(e -> !"off".equals(e.getValue()))
                .map(e -> Map.<String, Object>of("employeeId", e.getKey().toString(), "grantValue", e.getValue())).toList());
        when(settings.saveViewerGrant(eq("SYSTEM"), anyLong(), anyString(), any())).thenAnswer(inv -> {
            grants.put(inv.getArgument(1), inv.getArgument(2)); return 1;
        });
        when(settings.selectViewerPassword(eq("SYSTEM"), anyLong())).thenAnswer(inv -> passwords.get((long)inv.getArgument(1)));
        when(settings.saveViewerPassword(eq("SYSTEM"), anyLong(), anyString(), any())).thenAnswer(inv -> {
            passwords.put(inv.getArgument(1), inv.getArgument(2)); return 1;
        });
        when(settings.changedViewerIds("SYSTEM")).thenAnswer(inv -> passwords.keySet().stream()
                .filter(id -> passwords.get(id).startsWith("P:")).toList());
        when(viewerClock.instant()).thenReturn(START);
        when(settings.selectViewerSetting("SYSTEM")).thenAnswer(inv -> stored.get());
        when(settings.saveViewerSetting(eq("SYSTEM"), anyString(), any())).thenAnswer(inv -> {
            stored.set(inv.getArgument(1)); return 1;
        });
        when(data.viewerPage(anyLong(), anyMap())).thenReturn(new YeobeakApplicationService.ViewerPage(List.of(), 0, 1, 25));
        var item = new YeobeakApplicationService.ViewerItem(ID, START.toString(), "가상 신청인", null, "9999", null, null, "추천인");
        when(data.viewerDetail(41L, ID)).thenReturn(new YeobeakApplicationService.ViewerDetail(item, null, null, null,
                null, null, null, null, "01000009999"));
        when(data.viewerPhone(41L, ID)).thenReturn(new YeobeakApplicationService.ViewerPhone("01000009999"));
    }

    private static void share(TestClient admin, long id, boolean enabled) throws Exception {
        admin.put(ADMIN + "/members/" + id, Map.of("enabled", enabled)).andExpect(status().isOk());
    }

    private TestClient enabled() throws Exception {
        var admin = loggedInAdmin();
        var result = admin.put(ADMIN, Map.of("enabled", true))
                .andExpect(status().isOk()).andExpect(jsonPath("$.enabled").value(true));
        assertThat(admin.json(result).size()).isOne();
        assertThat(vault.openText(stored.get(), "SMOA:v1:SYSTEM:APPLICATION_VIEWER_V2")).matches("on:[0-9a-f-]{36}");
        assertThat(stored.get()).isNotEmpty().doesNotContain(SECRET, "$2");
        for (long id : List.of(41L, 42L, 44L)) share(admin, id, true);
        return admin;
    }

    static Map<String, Object> member(long id, String name) {
        return Map.of("memberId", id, "name", name, "districtName", "가상구역", "regionCode", "L3");
    }
    static Map<String, String> credentials(String name, String password) {
        return Map.of("username", name, "password", password);
    }
    private TestClient initial(TestClient viewer, String username) throws Exception {
        viewer.refreshCsrf();
        String before = viewer.sessionId();
        viewer.post(BASE + "login", credentials(username, SECRET)).andExpect(status().isOk())
                .andExpect(jsonPath("$.changeRequired").value(true)).andExpect(jsonPath("$.active").value(false));
        assertThat(viewer.sessionId()).isNotEqualTo(before);
        viewer.refreshCsrf();
        return viewer;
    }
    private TestClient enter(TestClient viewer) throws Exception {
        if (passwords.getOrDefault(41L, "").startsWith("P:")) {
            viewer.refreshCsrf();
            viewer.post(BASE + "login", credentials(USER, PERSONAL)).andExpect(status().isOk()).andExpect(jsonPath("$.active").value(true));
        } else {
            initial(viewer, USER);
            viewer.post(BASE + "password", Map.of("newPassword", PERSONAL)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.active").value(true)).andExpect(jsonPath("$.changeRequired").value(false));
        }
        viewer.refreshCsrf();
        return viewer;
    }

    @Test void globalAndPersonalAccessAreBothRequiredAndResetDoesNotGrantAccess() throws Exception {
        var admin = loggedInAdmin();
        var viewer = client();
        viewer.refreshCsrf();
        admin.get(ADMIN + "/members").andExpect(jsonPath("$[?(@.enabled == true)]").isEmpty());
        share(admin, 42, true);
        viewer.post(BASE + "login", credentials(OTHER, SECRET)).andExpect(status().isUnauthorized());
        admin.put(ADMIN, Map.of("enabled", true)).andExpect(status().isOk());
        var global = stored.get();
        viewer.post(BASE + "login", credentials(USER, SECRET)).andExpect(status().isUnauthorized());
        admin.put(ADMIN + "/reset", Map.of("employeeId", 41)).andExpect(status().isOk());
        viewer.post(BASE + "login", credentials(USER, SECRET)).andExpect(status().isUnauthorized());
        grants.put(41L, grants.get(42L));
        viewer.post(BASE + "login", credentials(USER, SECRET)).andExpect(status().isUnauthorized());
        admin.get(ADMIN + "/members").andExpect(jsonPath("$[0].enabled").value(false))
                .andExpect(jsonPath("$[1].enabled").value(true)).andExpect(jsonPath("$[1].grantValue").doesNotExist());
        share(admin, 41, true);
        initial(viewer, USER);
        share(admin, 41, false);
        viewer.post(BASE + "password", Map.of("newPassword", PERSONAL)).andExpect(status().isUnauthorized());
        assertThat(passwords.get(41L)).startsWith("I:");
        assertThat(stored.get()).isEqualTo(global);
        verifyNoInteractions(data);
    }

    @Test void disablingInvalidatesOnlyThatMemberIncludingAcrossReenableAndKeepsTheirPassword() throws Exception {
        var admin = enabled();
        var page = enter(client());
        var detail = enter(client());
        var copy = enter(client());
        var statusCheck = enter(client());
        var dormant = enter(client());
        var other = initial(client(), OTHER);
        var original = passwords.get(41L);
        share(admin, 41, true);
        page.get(BASE + "session").andExpect(jsonPath("$.active").value(true));
        share(admin, 41, false);
        page.post(BASE + "page", Map.of()).andExpect(status().isUnauthorized());
        detail.post(BASE + "detail", ITEM).andExpect(status().isUnauthorized());
        copy.post(BASE + "copy", ITEM).andExpect(status().isUnauthorized());
        statusCheck.get(BASE + "session").andExpect(jsonPath("$.active").value(false))
                .andExpect(jsonPath("$.name").doesNotExist());
        page.post(BASE + "login", credentials(USER, PERSONAL)).andExpect(status().isUnauthorized());
        other.post(BASE + "password", Map.of("newPassword", PERSONAL)).andExpect(status().isOk());
        admin.get(ADMIN + "/members").andExpect(jsonPath("$[0].enabled").value(false))
                .andExpect(jsonPath("$[0].changed").value(true)).andExpect(jsonPath("$[1].enabled").value(true));
        share(admin, 41, true);
        dormant.post(BASE + "detail", ITEM).andExpect(status().isUnauthorized());
        assertThat(passwords.get(41L)).isEqualTo(original);
        enter(page);
        other.get(BASE + "session").andExpect(jsonPath("$.active").value(true));
        verifyNoInteractions(data);
    }

    @Test void previousSharedPasswordAndFirstLoginCannotReadBeforePersonalChange() throws Exception {
        var admin = enabled();
        var first = client();
        first.refreshCsrf();
        first.post(BASE + "login", Map.of("password", SECRET)).andExpect(status().isUnauthorized());
        first.post(BASE + "login", credentials("다른지역", SECRET)).andExpect(status().isUnauthorized());
        first.post(BASE + "login", credentials("동명이인", SECRET)).andExpect(status().isUnauthorized());
        initial(first, USER);
        var second = initial(client(), USER);
        first.perform(MockMvcRequestBuilders.post(BASE + "password").header(TestClient.CSRF_HEADER, first.csrf())
                .header("X-Viewer-Session", UUID.randomUUID().toString()).contentType("application/json")
                .content("{\"newPassword\":\"가상비밀번호변경검증\"}")).andExpect(status().isUnauthorized());
        first.get(BASE + "session").andExpect(jsonPath("$.changeRequired").value(true));
        for (String action : List.of("page", "detail", "copy")) first.post(BASE + action, ITEM).andExpect(status().isUnauthorized());
        verifyNoInteractions(data);
        first.postWithoutCsrf(BASE + "password", Map.of("newPassword", PERSONAL)).andExpect(status().isForbidden());
        for (var invalid : List.of("가".repeat(7), SECRET)) {
            first.post(BASE + "password", Map.of("newPassword", invalid)).andExpect(status().isBadRequest());
        }
        first.post(BASE + "password", Map.of("newPassword", PERSONAL)).andExpect(status().isOk());
        assertThat(passwords.get(41L)).doesNotContain(PERSONAL, SECRET);
        second.post(BASE + "password", Map.of("newPassword", PERSONAL)).andExpect(status().isUnauthorized());
        second.post(BASE + "login", credentials(USER, SECRET)).andExpect(status().isUnauthorized());
        first.post(BASE + "password", Map.of("newPassword", SECRET + "X")).andExpect(status().isBadRequest());
        String longPassword = "나".repeat(40);
        first.post(BASE + "password", Map.of("currentPassword", PERSONAL, "newPassword", longPassword)).andExpect(status().isOk());
        first.post(BASE + "login", credentials(USER, PERSONAL)).andExpect(status().isUnauthorized());
        first.post(BASE + "login", credentials(USER, longPassword)).andExpect(status().isOk()).andExpect(jsonPath("$.active").value(true));
        admin.get(ADMIN + "/members").andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(4))
                .andExpect(jsonPath("$[0].changed").value(true)).andExpect(jsonPath("$[2].username").value("동명이인#43"))
                .andExpect(jsonPath("$[0].hash").doesNotExist());
        first.post(BASE + "login", credentials("동명이인#43", SECRET)).andExpect(status().isUnauthorized());
        initial(client(), "동명이인#44");
    }

    @Test void resetRevokesOnlyOneEmployeeAndSelectionCannotOverrideSessionOwner() throws Exception {
        var admin = enabled();
        var one = enter(client());
        var two = initial(client(), OTHER);
        two.post(BASE + "password", Map.of("newPassword", PERSONAL)).andExpect(status().isOk());
        two.refreshCsrf();
        two.post(BASE + "page", Map.of()).andExpect(status().isOk());
        verify(data).viewerPage(42L, Map.of());
        when(data.viewerDetail(42L, ID)).thenThrow(com.smoa.common.ApiException.notFound("없음"));
        when(data.viewerPhone(42L, ID)).thenThrow(com.smoa.common.ApiException.notFound("없음"));
        for (var path : List.of("detail", "copy")) {
            two.post(BASE + path, Map.of("applicationId", ID, "employeeId", 41L)).andExpect(status().is4xxClientError());
            two.post(BASE + path, ITEM).andExpect(status().isNotFound());
        }
        verify(data, never()).viewerPhone(41L, ID);
        verify(data, never()).viewerDetail(41L, ID);
        two.put(ADMIN + "/reset", Map.of("employeeId", 41)).andExpect(status().isUnauthorized());
        admin.put(ADMIN + "/reset", Map.of("employeeId", 45)).andExpect(status().isNotFound());
        admin.put(ADMIN + "/reset", Map.of("employeeId", 41)).andExpect(status().isOk());
        one.post(BASE + "detail", ITEM).andExpect(status().isUnauthorized());
        two.get(BASE + "session").andExpect(jsonPath("$.active").value(true));
        one.post(BASE + "login", credentials(USER, PERSONAL)).andExpect(status().isUnauthorized());
        initial(one, USER);
        when(roster.viewerMembers(anyString(), eq("L3"))).thenReturn(List.of(member(41L, USER)));
        two.post(BASE + "page", Map.of()).andExpect(status().isUnauthorized());
    }

    @Test void eligibilityFollowsKoreanMidnightForLoginPasswordResetAndEveryRead() throws Exception {
        var admin = enabled();
        var before = Instant.parse("2026-03-01T14:59:59Z");
        when(viewerClock.instant()).thenReturn(before);
        when(roster.viewerMembers("20260301", "L3")).thenReturn(List.of(member(41L, USER), member(42L, OTHER)));
        when(roster.viewerMembers("20260302", "L3")).thenReturn(List.of(
                Map.of("memberId", 55L, "name", "신규소속", "regionCode", "L3"),
                Map.of("memberId", 41L, "name", USER, "regionCode", "L4")));
        var first = enter(client());
        var pending = initial(client(), OTHER);
        var newcomer = client();
        newcomer.refreshCsrf();
        newcomer.post(BASE + "login", credentials("신규소속", SECRET)).andExpect(status().isUnauthorized());
        when(viewerClock.instant()).thenReturn(before.plusSeconds(1));
        first.post(BASE + "detail", ITEM).andExpect(status().isUnauthorized());
        first.post(BASE + "login", credentials(USER, PERSONAL)).andExpect(status().isUnauthorized());
        pending.post(BASE + "password", Map.of("newPassword", PERSONAL)).andExpect(status().isUnauthorized());
        admin.put(ADMIN + "/reset", Map.of("employeeId", 42)).andExpect(status().isNotFound());
        admin.get(ADMIN + "/members").andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].username").value("신규소속")).andExpect(jsonPath("$[0].enabled").value(false));
        newcomer.post(BASE + "login", credentials("신규소속", SECRET)).andExpect(status().isUnauthorized());
        admin.put(ADMIN + "/members/41", Map.of("enabled", true)).andExpect(status().isNotFound());
        share(admin, 55, true);
        initial(newcomer, "신규소속");
        verifyNoInteractions(data);
    }

    @Test void publicViewerUsesOneCleanAddressAndRedirectsOldLinksWithoutQueryParameters() throws Exception {
        var viewer = client();
        viewer.get("/applications").andExpect(status().isOk())
                .andExpect(content().contentTypeCompatibleWith("text/html"))
                .andExpect(content().string(org.hamcrest.Matchers.containsString("/assets/js/application-viewer.js")))
                .andExpect(header().string("Cache-Control", org.hamcrest.Matchers.containsString("no-store")));
        for (String asset : List.of("js/date-picker.js", "js/ui.js", "css/date-picker.css")) {
            viewer.get("/assets/" + asset).andExpect(status().isOk());
        }
        viewer.perform(MockMvcRequestBuilders.head("/applications")).andExpect(status().isOk());
        for (String url : List.of("/applications.html", "/applications.html?old=1", "/applications/")) {
            viewer.get(url).andExpect(status().isPermanentRedirect()).andExpect(redirectedUrl("/applications"));
        }
        viewer.perform(MockMvcRequestBuilders.head("/applications.html"))
                .andExpect(status().isPermanentRedirect()).andExpect(redirectedUrl("/applications"));
        viewer.get("/applications/extra").andExpect(status().isUnauthorized());
        verifyNoInteractions(settings, data);
    }

    @Test void closedByDefaultAndOnlySuperAdminMayConfigure() throws Exception {
        var viewer = client();
        viewer.get("/applications").andExpect(status().isOk());
        viewer.get(BASE + "session").andExpect(status().isOk()).andExpect(jsonPath("$.enabled").value(false))
                .andExpect(jsonPath("$.active").value(false));
        viewer.refreshCsrf();
        viewer.post(BASE + "login", Map.of("password", SECRET)).andExpect(status().isUnauthorized());
        viewer.get(ADMIN).andExpect(status().isUnauthorized());
        viewer.put(ADMIN, Map.of("enabled", true)).andExpect(status().isUnauthorized());
        viewer.put(ADMIN + "/members/41", Map.of("enabled", true)).andExpect(status().isUnauthorized());
        var staff = loggedIn(createAccount(createPackage("가상", Map.of(), org())));
        staff.get(ADMIN).andExpect(status().isForbidden());
        staff.get(ADMIN + "/members").andExpect(status().isForbidden());
        staff.put(ADMIN + "/members/41", Map.of("enabled", true)).andExpect(status().isForbidden());
        staff.put(ADMIN + "/reset", Map.of("employeeId", 41)).andExpect(status().isForbidden());
        staff.put(ADMIN, Map.of("enabled", true)).andExpect(status().isForbidden());
        var admin = loggedInAdmin();
        admin.perform(MockMvcRequestBuilders.put(ADMIN)).andExpect(status().isForbidden());
        admin.perform(MockMvcRequestBuilders.put(ADMIN + "/members/41").contentType("application/json")
                .content("{\"enabled\":true}")).andExpect(status().isForbidden());
        admin.put(ADMIN + "/members/41", Map.of("enabled", "true")).andExpect(status().isBadRequest());
        admin.put(ADMIN + "/members/41", Map.of()).andExpect(status().isBadRequest());
        admin.put(ADMIN + "/members/41", Map.of("enabled", true, "employeeId", 42)).andExpect(status().isBadRequest());
        admin.put(ADMIN + "/members/45", Map.of("enabled", true)).andExpect(status().isNotFound());
        assertThat(grants).isEmpty();
        admin.put(ADMIN, Map.of("enabled", true, "password", SECRET)).andExpect(status().isBadRequest());
        admin.put(ADMIN, Map.of("enabled", "true")).andExpect(status().isBadRequest());
        admin.put(ADMIN, Map.of()).andExpect(status().isBadRequest());
        admin.put(ADMIN + "/reset", Map.of("employeeId", 41)).andExpect(status().isOk());
        viewer.post(BASE + "login", credentials(USER, SECRET)).andExpect(status().isUnauthorized());
        assertThat(stored.get()).isNull();
        verifyNoInteractions(data);
    }

    @Test void sessionIsDedicatedToReadsAndCsrfIsRequiredEvenForSingleCopy() throws Exception {
        var admin = enabled();
        var viewer = client();
        viewer.refreshCsrf();
        viewer.postWithoutCsrf(BASE + "login", Map.of("password", SECRET)).andExpect(status().isForbidden());
        for (String path : List.of("page", "detail", "copy")) {
            viewer.post(BASE + path, ITEM).andExpect(status().isUnauthorized());
            admin.post(BASE + path, ITEM).andExpect(status().isForbidden());
        }
        verifyNoInteractions(data);
        enter(viewer);
        viewer.get("/api/auth/me").andExpect(status().isUnauthorized());
        viewer.get("/api/programs/yeobeakApplications/page").andExpect(status().isUnauthorized());
        viewer.get(ADMIN).andExpect(status().isUnauthorized());
        viewer.post(BASE + "export", ITEM).andExpect(status().isUnauthorized());
        viewer.get(BASE + "copy").andExpect(status().isUnauthorized());
        viewer.postWithoutCsrf(BASE + "detail", ITEM).andExpect(status().isForbidden());
        viewer.postWithoutCsrf(BASE + "copy", ITEM).andExpect(status().isForbidden());
        viewer.post(BASE + "page", Map.of()).andExpect(status().isOk()).andExpect(jsonPath("$.total").value(0));
        viewer.post(BASE + "detail", ITEM).andExpect(status().isOk())
                .andExpect(jsonPath("$.phone").value("01000009999"))
                .andExpect(header().string("Cache-Control", org.hamcrest.Matchers.containsString("no-store")));
        verify(data, never()).viewerPhone(anyLong(), any());
        viewer.post(BASE + "copy", ITEM).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", org.hamcrest.Matchers.containsString("no-store")))
                .andExpect(jsonPath("$.phone").value("01000009999"));
        verify(data).viewerPhone(41L, ID);
        viewer.post(BASE + "logout", Map.of()).andExpect(status().isNoContent());
        viewer.post(BASE + "copy", ITEM).andExpect(status().isUnauthorized());
        enter(admin).post(BASE + "logout", Map.of()).andExpect(status().isNoContent());
        admin.get(ADMIN).andExpect(status().isOk());
    }

    @Test void legacySharingStateIsRetainedButItsInitialPasswordIsIgnored() throws Exception {
        var admin = loggedInAdmin();
        String old = UUID.randomUUID().toString();
        String hash = Pbkdf2PasswordEncoder.defaultsForSpringSecurity_v5_8().encode(old);
        String aad = "SMOA:v1:SYSTEM:APPLICATION_VIEWER_V2";
        stored.set(vault.sealText("on:" + UUID.randomUUID() + ":" + hash, aad));
        admin.get(ADMIN).andExpect(jsonPath("$.enabled").value(true)).andExpect(jsonPath("$.configured").doesNotExist());
        var viewer = client();
        viewer.refreshCsrf();
        viewer.post(BASE + "login", credentials(USER, old)).andExpect(status().isUnauthorized());
        viewer.post(BASE + "login", credentials(USER, SECRET)).andExpect(status().isUnauthorized());
        share(admin, 41, true);
        initial(viewer, USER);
        stored.set(vault.sealText("off:" + UUID.randomUUID() + ":" + hash, aad));
        viewer.get(BASE + "session").andExpect(jsonPath("$.enabled").value(false));
        admin.put(ADMIN, Map.of("enabled", true)).andExpect(status().isOk());
        initial(viewer, USER);
    }

    @Test void stoppingRevokesExistingTicketsAndKeepsPersonalPasswords() throws Exception {
        var admin = enabled();
        var one = enter(client());
        var two = enter(client());
        var original = passwords.get(41L);
        admin.put(ADMIN, Map.of("enabled", true)).andExpect(status().isOk());
        one.get(BASE + "session").andExpect(jsonPath("$.active").value(true));
        admin.put(ADMIN, Map.of("enabled", false)).andExpect(status().isOk());
        one.post(BASE + "detail", ITEM).andExpect(status().isUnauthorized());
        one.post(BASE + "copy", ITEM).andExpect(status().isUnauthorized());
        two.get(BASE + "session").andExpect(jsonPath("$.active").value(false));
        two.post(BASE + "login", credentials(USER, SECRET)).andExpect(status().isUnauthorized());
        assertThat(passwords.get(41L)).isEqualTo(original);
        admin.put(ADMIN + "/reset", Map.of("employeeId", 42)).andExpect(status().isOk());
        one.post(BASE + "page", Map.of()).andExpect(status().isUnauthorized());
        one.get(BASE + "session").andExpect(jsonPath("$.enabled").value(false));
        admin.put(ADMIN, Map.of("enabled", true)).andExpect(status().isOk());
        initial(two, OTHER);
        one.post(BASE + "login", credentials(USER, SECRET)).andExpect(status().isUnauthorized());
        enter(one);
        verifyNoInteractions(data);
    }

    @Test void checksDoNotExtendIdleTimeAndActivityCannotExtendAbsoluteExpiry() throws Exception {
        enabled();
        var viewer = enter(client());
        when(viewerClock.instant()).thenReturn(START.plus(Duration.ofMinutes(29)));
        viewer.get(BASE + "session").andExpect(jsonPath("$.active").value(true));
        when(viewerClock.instant()).thenReturn(START.plus(Duration.ofMinutes(30)));
        viewer.post(BASE + "detail", ITEM).andExpect(status().isUnauthorized());
        enter(viewer);
        for (int minutes = 20; minutes < 480; minutes += 20) {
            when(viewerClock.instant()).thenReturn(START.plus(Duration.ofMinutes(30 + minutes)));
            viewer.post(BASE + "page", Map.of()).andExpect(status().isOk());
        }
        when(viewerClock.instant()).thenReturn(START.plus(Duration.ofMinutes(510)));
        viewer.post(BASE + "copy", ITEM).andExpect(status().isUnauthorized());
        verify(data, never()).viewerPhone(anyLong(), any());
    }

    @Test void repeatedFailuresAndExcessiveFullPhoneReadsAreLimited() throws Exception {
        enabled();
        var viewer = client();
        viewer.refreshCsrf();
        for (int i = 0; i < 5; ++i) {
            viewer.post(BASE + "login", credentials(USER, UUID.randomUUID().toString())).andExpect(status().isUnauthorized());
        }
        viewer.post(BASE + "login", credentials(USER, SECRET)).andExpect(status().isTooManyRequests());
        var other = enter(client());
        for (int i = 0; i < 30; ++i) other.post(BASE + "detail", ITEM).andExpect(status().isOk());
        other.post(BASE + "detail", ITEM).andExpect(status().isTooManyRequests());
        verify(data, times(30)).viewerDetail(41L, ID);
        for (int i = 0; i < 30; ++i) other.post(BASE + "copy", ITEM).andExpect(status().isOk());
        other.post(BASE + "copy", ITEM).andExpect(status().isTooManyRequests());
        other.post(BASE + "page", Map.of()).andExpect(status().isOk());
        verify(data, times(30)).viewerPhone(41L, ID);
    }
}
