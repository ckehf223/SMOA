package com.smoa.intake;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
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
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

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
    static final Instant START = Instant.parse("2026-03-01T00:00:00Z");

    @TestConfiguration
    static class Fixtures {
        @Bean Clock viewerClock() { return mock(Clock.class); }
        @Bean SystemSettingsMapper mockSettings() { return mock(SystemSettingsMapper.class); }
        @Bean YeobeakApplicationService viewerData() { return mock(YeobeakApplicationService.class); }
        @Bean ApplicationViewerAccess viewerAccess(SystemSettingsMapper mapper, SmoaProperties props,
                PasswordEncoder encoder, ContactVault vault, Clock viewerClock) {
            return new ApplicationViewerAccess(mapper, new LibraryContext(props), encoder, vault, props, viewerClock);
        }
        @Bean ApplicationViewerController viewerController(ApplicationViewerAccess access, YeobeakApplicationService data) {
            return new ApplicationViewerController(access, data);
        }
        @Bean ApplicationViewerAdminController viewerAdmin(ApplicationViewerAccess access) {
            return new ApplicationViewerAdminController(access);
        }
    }

    @Autowired SystemSettingsMapper settings;
    @Autowired YeobeakApplicationService data;
    @Autowired Clock viewerClock;
    private final AtomicReference<String> stored = new AtomicReference<>();

    @BeforeEach void init() {
        reset(settings, data, viewerClock);
        when(viewerClock.instant()).thenReturn(START);
        when(settings.selectViewerSetting("SYSTEM")).thenAnswer(inv -> stored.get());
        when(settings.saveViewerSetting(eq("SYSTEM"), anyString(), any())).thenAnswer(inv -> {
            stored.set(inv.getArgument(1)); return 1;
        });
        when(data.viewerPage(anyMap())).thenReturn(new YeobeakApplicationService.ViewerPage(List.of(), 0, 1, 25));
        var item = new YeobeakApplicationService.ViewerItem(ID, START.toString(), "가상 신청인", null, "9999", null, null, "추천인");
        when(data.viewerDetail(ID)).thenReturn(new YeobeakApplicationService.ViewerDetail(item, null, null, null,
                null, null, null, null, "01000009999"));
        when(data.viewerPhone(ID)).thenReturn(new YeobeakApplicationService.ViewerPhone("01000009999"));
    }

    private TestClient enabled() throws Exception {
        var admin = loggedInAdmin();
        var result = admin.put(ADMIN, Map.of("enabled", true, "password", SECRET))
                .andExpect(status().isOk()).andExpect(jsonPath("$.enabled").value(true));
        assertThat(admin.json(result).size()).isOne();
        assertThat(stored.get()).isNotEmpty().doesNotContain(SECRET, "$2");
        return admin;
    }

    private TestClient enter(TestClient viewer) throws Exception {
        viewer.refreshCsrf();
        String before = viewer.sessionId();
        viewer.post(BASE + "login", Map.of("password", SECRET))
                .andExpect(status().isOk()).andExpect(jsonPath("$.active").value(true));
        assertThat(viewer.sessionId()).isNotEqualTo(before);
        viewer.refreshCsrf();
        return viewer;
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
        viewer.put(ADMIN, Map.of("enabled", true, "password", SECRET)).andExpect(status().isUnauthorized());
        var staff = loggedIn(createAccount(createPackage("가상", Map.of(), org())));
        staff.get(ADMIN).andExpect(status().isForbidden());
        staff.put(ADMIN, Map.of("enabled", true, "password", SECRET)).andExpect(status().isForbidden());
        var admin = loggedInAdmin();
        admin.perform(MockMvcRequestBuilders.put(ADMIN)).andExpect(status().isForbidden());
        for (String invalid : List.of("", "short", "a".repeat(11), "한".repeat(25), " " + SECRET)) {
            admin.put(ADMIN, Map.of("enabled", true, "password", invalid)).andExpect(status().isBadRequest());
        }
        admin.put(ADMIN, Map.of("enabled", true)).andExpect(status().isBadRequest());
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
        verify(data, never()).viewerPhone(any());
        viewer.post(BASE + "copy", ITEM).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", org.hamcrest.Matchers.containsString("no-store")))
                .andExpect(jsonPath("$.phone").value("01000009999"));
        verify(data).viewerPhone(ID);
        viewer.post(BASE + "logout", Map.of()).andExpect(status().isNoContent());
        viewer.post(BASE + "copy", ITEM).andExpect(status().isUnauthorized());
        enter(admin).post(BASE + "logout", Map.of()).andExpect(status().isNoContent());
        admin.get(ADMIN).andExpect(status().isOk());
    }

    @Test void rotationAndStoppingRevokeExistingTicketsWithoutNewLogin() throws Exception {
        var admin = enabled();
        var one = enter(client());
        var two = enter(client());
        admin.put(ADMIN, Map.of("enabled", true, "password", UUID.randomUUID().toString())).andExpect(status().isOk());
        one.post(BASE + "detail", ITEM).andExpect(status().isUnauthorized());
        one.post(BASE + "copy", ITEM).andExpect(status().isUnauthorized());
        two.get(BASE + "session").andExpect(jsonPath("$.active").value(false));
        two.post(BASE + "login", Map.of("password", SECRET)).andExpect(status().isUnauthorized());
        admin.put(ADMIN, Map.of("enabled", true, "password", SECRET)).andExpect(status().isOk());
        enter(one);
        admin.put(ADMIN, Map.of("enabled", false)).andExpect(status().isOk());
        one.post(BASE + "page", Map.of()).andExpect(status().isUnauthorized());
        one.get(BASE + "session").andExpect(jsonPath("$.enabled").value(false));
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
        verify(data, never()).viewerPhone(any());
    }

    @Test void repeatedFailuresAndExcessiveFullPhoneReadsAreLimited() throws Exception {
        enabled();
        var viewer = client();
        viewer.refreshCsrf();
        for (int i = 0; i < 5; ++i) {
            viewer.post(BASE + "login", Map.of("password", UUID.randomUUID().toString())).andExpect(status().isUnauthorized());
        }
        viewer.post(BASE + "login", Map.of("password", SECRET)).andExpect(status().isTooManyRequests());
        var other = enter(client());
        for (int i = 0; i < 30; ++i) other.post(BASE + "detail", ITEM).andExpect(status().isOk());
        other.post(BASE + "detail", ITEM).andExpect(status().isTooManyRequests());
        verify(data, times(30)).viewerDetail(ID);
        for (int i = 0; i < 30; ++i) other.post(BASE + "copy", ITEM).andExpect(status().isOk());
        other.post(BASE + "copy", ITEM).andExpect(status().isTooManyRequests());
        other.post(BASE + "page", Map.of()).andExpect(status().isOk());
        verify(data, times(30)).viewerPhone(ID);
    }
}
