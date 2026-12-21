package com.smoa.afterreport;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.time.LocalDate;
import java.util.Map;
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
        admin.postWithoutCsrf(path, Map.of("action","register")).andExpect(status().isForbidden());
        admin.get(path + "/preview?day=2026-12-21").andExpect(status().isOk())
                .andExpect(jsonPath("$.day").value("2026-12-21"));
        var schedule = AfterTelegramService.class.getMethod("scheduled").getAnnotation(Scheduled.class);
        assertThat(schedule.zone()).isEqualTo("Asia/Seoul");
        assertThat(schedule.cron()).isEqualTo("0 29 23 * * *");
    }

    private static final String TOKEN = "123456:" + "x".repeat(35);

    private ObjectNode event(int id, long sender, long chatId, String type, String text) {
        var update = json.createObjectNode().put("update_id", id);
        ObjectNode msg = update.putObject("message").put("text", text);
        msg.putObject("from").put("id", sender).put("is_bot", false);
        msg.putObject("chat").put("id", chatId).put("type", type).put("title", "가상 그룹");
        return update;
    }

    private Change change(ObjectNode state, String action, String target) {
        return new Change(action, state.path("version").asText(), null, target);
    }

    @Test void oneTimeLinksAreBoundToTheLinkedUserAndDoNotAuthorizeSendingByThemselves() {
        enableProgramDuringTest("afterAll");
        var owner = access.resolve(createSuperAdmin());
        var other = access.resolve(createSuperAdmin());
        var preferences = new MemoryNotionPreferenceRepository();
        var storage = spy(vault);
        doReturn(false).when(storage).ephemeralKey();
        var bot = mock(TelegramBot.class);
        when(bot.identify(TOKEN)).thenReturn(new TelegramBot.Identity("123456", "smoa_test_bot", "SMOA 알림봇", true));
        var service = new AfterTelegramService(preferences, storage, library, bot, reports, accounts, access);
        var day = LocalDate.of(2026, 12, 21);
        service.deliver(day);
        verifyNoInteractions(bot);
        var ready = service.change(owner, new Change("register", null, TOKEN, null));
        assertThat(ready.toString()).doesNotContain(TOKEN, "session", "apiId", "apiHash");
        assertThat(preferences.read("AFTER_BOT_V1")).doesNotContain(TOKEN, "smoa_test_bot");
        assertThatThrownBy(() -> service.status(other)).isInstanceOf(ApiException.class);
        String start = ready.path("startUrl").asText();
        assertThat(start).matches("https://t.me/smoa_test_bot\\?start=[\\w-]{32}");
        String code = start.split("=")[1];
        when(bot.updates(TOKEN, 0)).thenReturn(json.createArrayNode()
                .add(event(1, 20, 20, "private", "/start bad"))
                .add(event(2, 20, 21, "private", "/start " + code))
                .add(event(3, 20, -42, "group", "/start " + code)));
        var poll = change(ready, "poll", null);
        assertThat(service.change(owner, poll).has("userId")).isFalse();
        when(bot.updates(TOKEN, 4)).thenReturn(json.createArrayNode().add(event(4, 10, 10, "private", "/start " + code)));
        var linked = service.change(owner, poll);
        assertThat(linked.path("userId").asText()).isEqualTo("10");
        assertThat(linked.has("startUrl")).isFalse();
        assertThatThrownBy(() -> service.change(owner, poll)).isInstanceOf(ApiException.class);
        String group = linked.path("groupUrl").asText().split("=")[1];
        assertThat(group).isNotEqualTo(code);
        String command = "/start@smoa_test_bot " + group;
        when(bot.updates(TOKEN, 5)).thenReturn(json.createArrayNode()
                .add(event(5, 20, -42, "group", command))
                .add(event(6, 10, -42, "group", "/start " + code))
                .add(event(7, 10, -42, "channel", command)));
        assertThat(service.change(owner, change(linked, "poll", null)).has("groupId")).isFalse();
        when(bot.updates(TOKEN, 8)).thenReturn(json.createArrayNode().add(event(8, 10, -222, "supergroup", command)));
        var selected = service.change(owner, change(linked, "poll", null));
        assertThat(selected.path("groupId").asText()).isEqualTo("-222");
        service.deliver(day);
        verify(bot, never()).send(any(), any(), any());
        assertThatThrownBy(() -> service.change(owner, change(selected, "enable", "-42"))).isInstanceOf(ApiException.class);
        var enabled = service.change(owner, change(selected, "enable", "-222"));
        doNothing().doThrow(TelegramBot.issue("test")).when(bot).send(any(),any(),any());
        service.deliver(day);
        var restarted = new AfterTelegramService(preferences, storage, library, bot, reports, accounts, access);
        restarted.deliver(day);
        verify(bot).send(eq(TOKEN),eq("-222"),startsWith("[ 26.12.21(월)"));
        assertThat(restarted.status(owner).path("lastResult").asText()).isEqualTo("발송 완료");
        restarted.deliver(day.plusDays(1));
        restarted.deliver(day.plusDays(1));
        verify(bot,times(2)).send(any(),any(),any());
        assertThat(restarted.status(owner).path("lastResult").asText()).contains("미확인");
        var paused = restarted.change(owner, change(enabled, "pause", null));
        restarted.deliver(day.plusDays(2));
        verify(bot,times(2)).send(any(),any(),any());
        var personal = restarted.change(owner, change(paused, "enable", "10"));
        restarted.deliver(day.plusDays(3));
        verify(bot).send(eq(TOKEN),eq("10"),any());
        var unlinked = restarted.change(owner, change(personal, "unlink", null));
        assertThat(unlinked.has("userId") || unlinked.has("target") || unlinked.has("groupId")).isFalse();
        assertThat(unlinked.has("startUrl")).isTrue();
        assertThat(unlinked.path("startUrl").asText()).isNotEqualTo(start);
        var removed = restarted.change(owner, change(unlinked, "remove", null));
        assertThat(removed.has("username") || removed.has("startUrl")).isFalse();
        assertThat(restarted.status(other).has("userId")).isFalse();
    }

    @Test void botApiSafetyAndFormattingUseOnlyTheDedicatedBot() {
        var bot = spy(new TelegramBot());
        var info = json.createObjectNode().put("id",123456).put("username","smoa_test_bot").put("is_bot",true)
                .put("first_name","SMOA 알림봇").put("can_join_groups",true);
        doReturn(info).when(bot).call(eq(TOKEN),eq("getMe"),any());
        assertThat(bot.identify(TOKEN).name()).isEqualTo("SMOA 알림봇");
        info.put("can_read_all_group_messages",true);
        assertThatThrownBy(() -> bot.identify(TOKEN)).hasMessageContaining("Privacy");
        assertThatThrownBy(() -> bot.identify("bad")).isInstanceOf(ApiException.class);
        doReturn(json.createObjectNode().put("url","https://example.invalid")).when(bot).call(eq(TOKEN),eq("getWebhookInfo"),any());
        assertThatThrownBy(() -> bot.checkPolling(TOKEN)).hasMessageContaining("전용 봇");
        doReturn(json.createObjectNode().put("status","administrator")).when(bot).call(eq(TOKEN),eq("getChatMember"),any());
        assertThatThrownBy(() -> bot.checkGroup(TOKEN,"-222","123456")).hasMessageContaining("관리자");
        doReturn(json.createObjectNode()).when(bot).call(eq(TOKEN),eq("sendMessage"),any());
        String text = "😀\n- " + AfterReportService.PARTICIPANT_CHECKS.getFirst() + " 2.6점\n[가상] <a>";
        bot.send(TOKEN,"-222",text);
        verify(bot).call(eq(TOKEN),eq("sendMessage"),argThat(req -> req.path("text").asText().equals(text)
                && req.path("chat_id").asLong() == -222 && req.path("entities").get(0).path("offset").asInt() == 5
                && !req.has("parse_mode") && req.path("link_preview_options").path("is_disabled").asBoolean()));
    }
}
