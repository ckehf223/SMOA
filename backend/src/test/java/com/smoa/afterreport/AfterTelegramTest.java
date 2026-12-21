package com.smoa.afterreport;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.time.LocalDate;
import java.util.Map;
import java.util.concurrent.LinkedBlockingQueue;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.smoa.access.AccessService;
import com.smoa.afterreport.AfterTelegramService.Change;
import com.smoa.callingsheet.memory.MemoryNotionPreferenceRepository;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.crypto.ContactVault;
import com.smoa.support.ApiTestBase;

class AfterTelegramTest extends ApiTestBase {
    @Autowired AccessService access;
    @Autowired AfterReportService reports;
    @Autowired ContactVault vault;
    @Autowired ObjectProvider<LibraryContext> library;
    private final ObjectMapper json = new ObjectMapper();

    @Test void endpointsRequireAdminAndCsrf() throws Exception {
        enableProgramDuringTest("afterAll");
        String path = "/api/admin/after-telegram";
        var reader = loggedIn(createAccount(createPackage("분석", perms("afterAll", ro()), org("R1", "D1"))));
        reader.get(path).andExpect(status().isForbidden());
        reader.get(path + "/preview").andExpect(status().isForbidden());
        reader.get("/api/programs/afterAll/options").andExpect(jsonPath("$.canSchedule").value(false));
        var admin = loggedInAdmin();
        admin.get(path).andExpect(status().isOk()).andExpect(jsonPath("$.session").doesNotExist());
        admin.postWithoutCsrf(path, Map.of("action","link")).andExpect(status().isForbidden());
        admin.get(path + "/preview?day=2026-12-21").andExpect(status().isOk())
                .andExpect(jsonPath("$.day").value("2026-12-21"));
        var schedule = AfterTelegramService.class.getMethod("scheduled").getAnnotation(Scheduled.class);
        assertThat(schedule.zone()).isEqualTo("Asia/Seoul");
        assertThat(schedule.cron()).isEqualTo("0 29 23 * * *");
    }

    @Test void encryptedOwnerScopedLinkRequiresConfirmedChatAndClaimsOnceEvenAcrossRestart() throws Exception {
        enableProgramDuringTest("afterAll");
        var owner = access.resolve(createSuperAdmin());
        var other = access.resolve(createSuperAdmin());
        var preferences = new MemoryNotionPreferenceRepository();
        var storage = spy(vault);
        doReturn(false).when(storage).ephemeralKey();
        var bridge = mock(TelegramBridge.class);
        var pipe = mock(TelegramBridge.Conversation.class);
        var replies = new LinkedBlockingQueue<ObjectNode>();
        when(bridge.start(eq("link"), any())).thenReturn(pipe);
        when(pipe.next()).thenAnswer(call -> replies.take());
        var service = new AfterTelegramService(preferences, storage, library, bridge, reports, accounts, access);
        var day = LocalDate.of(2026, 12, 21);
        service.deliver(day);
        verifyNoInteractions(bridge);
        var start = new Change("link", null, "1234", "c".repeat(32), null, null, null);
        service.change(owner, "browser", start);
        replies.add(json.createObjectNode().put("stage", "password"));
        for (int i = 0; i < 150 && !"password".equals(service.status(owner,"browser").path("stage").asText()); i++)
            Thread.sleep(20);
        assertThat(service.status(owner, "other").has("stage")).isFalse();
        var password = new Change("password", null, null, null, "fixture", null, null);
        assertThatThrownBy(() -> service.change(owner, "other", password)).isInstanceOf(ApiException.class);
        service.change(owner, "browser", password);
        replies.add(json.createObjectNode().put("ok", true).put("session", "secret_session").put("userId", "123"));
        for (int i = 0; i < 150 && !service.status(owner, "browser").has("userId"); i++) Thread.sleep(20);
        var linked = service.status(owner, "browser");
        assertThat(linked.path("userId").asText()).isEqualTo("123");
        assertThat(linked.toString()).doesNotContain("apiHash", "session", "password");
        assertThat(preferences.read("AFTER_TELEGRAM_V1")).doesNotContain("secret_session", "fixture", "cccccccc");
        assertThatThrownBy(() -> service.status(other, "other")).isInstanceOf(ApiException.class);
        service.deliver(day);
        verify(bridge, never()).run(eq("send"), any());
        when(bridge.run(eq("check"), any())).thenReturn(json.createObjectNode().put("title","테스트"));
        when(bridge.run(eq("send"), any())).thenReturn(json.createObjectNode().put("ok",true))
                .thenThrow(TelegramBridge.failure("unavailable"));
        String version = linked.path("version").asText();
        var wrong = new Change("enable", version, null, null, null, "-222", "다른 방");
        assertThatThrownBy(() -> service.change(owner, "browser", wrong)).isInstanceOf(ApiException.class);
        Change enable = new Change("enable", version, null, null, null, "-222", "테스트");
        service.change(owner, "browser", enable);
        assertThatThrownBy(() -> service.change(owner, "browser", enable)).isInstanceOf(ApiException.class);
        service.deliver(day);
        var restarted = new AfterTelegramService(preferences, storage, library, bridge, reports, accounts, access);
        restarted.deliver(day);
        verify(bridge).run(eq("send"), argThat(req -> req.path("target").asText().equals("-222")
                && req.path("text").asText().startsWith("[ 26.12.21(월)")));
        assertThat(restarted.status(owner, "browser").path("lastResult").asText()).isEqualTo("발송 완료");
        restarted.deliver(day.plusDays(1));
        restarted.deliver(day.plusDays(1));
        verify(bridge,times(2)).run(eq("send"),any());
        var status = restarted.status(owner, "browser");
        assertThat(status.path("lastResult").asText()).contains("미확인");
        var pause = new Change("pause", status.path("version").asText(), null, null, null, null, null);
        var paused = restarted.change(owner, "browser", pause);
        restarted.deliver(day.plusDays(2));
        verify(bridge,times(2)).run(eq("send"),any());
        var swap = new Change("switch", paused.path("version").asText(), null, null, null, null, null);
        var reset = restarted.change(owner, "browser", swap);
        assertThat(reset.has("userId") || reset.has("target")).isFalse();
        assertThat(reset.path("configured").asBoolean()).isTrue();
        var unlink = new Change("unlink", reset.path("version").asText(), null, null, null, null, null);
        assertThat(restarted.change(owner, "browser", unlink).path("configured").asBoolean()).isFalse();
    }
}
