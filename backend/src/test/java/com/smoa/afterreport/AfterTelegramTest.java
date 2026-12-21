package com.smoa.afterreport;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import com.smoa.afterreport.AfterReportData.*;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.ReferenceRepository;
import com.smoa.scope.ScopeEnforcer;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.smoa.access.AccessService;
import com.smoa.afterreport.AfterTelegramService.Change;
import com.smoa.afterreport.AfterTelegramService.TestSend;
import com.smoa.callingsheet.memory.MemoryNotionPreferenceRepository;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.crypto.ContactVault;
import com.smoa.support.ApiTestBase;

class AfterTelegramTest extends ApiTestBase {
    @Autowired AccessService access;
    @Autowired ReferenceRepository reference;
    @Autowired ScopeEnforcer enforcer;
    private final MemoryAfterReportRepository rows = new MemoryAfterReportRepository();
    @Autowired ContactVault vault;
    @Autowired ObjectProvider<LibraryContext> library;
    private final ObjectMapper json = new ObjectMapper();

    @Test void endpointsRequireAdminAndCsrf() throws Exception {
        enableProgramDuringTest("afterAll");
        String path = "/api/admin/after-telegram";
        var reader = loggedIn(createAccount(createPackage("분석", perms("afterAll", ro()), org("R1", "D1"))));
        reader.get(path).andExpect(status().isForbidden());
        reader.get(path + "/preview").andExpect(status().isForbidden());
        reader.get("/api/programs/afterAll/options").andExpect(jsonPath("$.canSchedule").doesNotExist());
        String page = "/pages/telegramSettings.html";
        reader.get(page).andExpect(status().isForbidden());
        reader.get("/api/auth/me").andExpect(jsonPath("$.menus[?(@.programId == 'telegramSettings')]").isEmpty());
        reader.post(path, Map.of("action","unlinkGroup","target","-222")).andExpect(status().isForbidden());
        var admin = loggedInAdmin();
        admin.get(page).andExpect(status().isOk());
        admin.get("/api/auth/me").andExpect(jsonPath("$.menus[?(@.programId == 'telegramSettings' && @.group == '관리설정')]").isNotEmpty());
        admin.get(path).andExpect(status().isOk()).andExpect(jsonPath("$.session").doesNotExist())
                .andExpect(jsonPath("$.sendTime").value("23:29")).andExpect(jsonPath("$.commentLimit").value(5));
        admin.get(path + "/preview?commentLimit=-1").andExpect(status().isBadRequest());
        admin.postWithoutCsrf(path, Map.of("action","register")).andExpect(status().isForbidden());
        reader.post(path + "/test-send", Map.of("day","2026-12-20")).andExpect(status().isForbidden());
        admin.postWithoutCsrf(path + "/test-send", Map.of("day","2026-12-20")).andExpect(status().isForbidden());
        admin.get(path + "/preview?day=2026-12-21").andExpect(status().isOk())
                .andExpect(jsonPath("$.previewKey").isString())
                .andExpect(jsonPath("$.day").value("2026-12-21"));
        var schedule = AfterTelegramService.class.getMethod("scheduled").getAnnotation(Scheduled.class);
        assertThat(schedule.zone()).isEqualTo("Asia/Seoul");
        assertThat(schedule.cron()).isEqualTo("0 * * * * *");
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
        return new Change(action, state.path("version").asText(), null, target, null, null);
    }

    @Test void groupRemovalIsLocalAndOnlyStopsTheScheduleForThatGroup() {
        enableProgramDuringTest("afterAll");
        var owner = access.resolve(createSuperAdmin());
        var storage = spy(vault);
        doReturn(false).when(storage).ephemeralKey();
        var reports = new AfterReportService(rows, reference, enforcer);
        for (String destination : List.of("-222", "10")) {
            var bot = mock(TelegramBot.class);
            when(bot.identify(TOKEN)).thenReturn(new TelegramBot.Identity("123456", "smoa_test_bot", "SMOA 알림봇", true));
            var service = new AfterTelegramService(new MemoryNotionPreferenceRepository(), storage, library, bot, reports, accounts, access);
            var ready = service.change(owner, new Change("register", null, TOKEN, null, null, null));
            String code = ready.path("startUrl").asText().split("=")[1];
            when(bot.updates(TOKEN, 0)).thenReturn(json.createArrayNode().add(event(1, 10, 10, "private", "/start " + code)));
            var linked = service.change(owner, change(ready, "poll", null));
            String groupCode = linked.path("groupUrl").asText().split("=")[1];
            when(bot.updates(TOKEN, 2)).thenReturn(json.createArrayNode().add(event(2, 10, -222, "supergroup", "/start " + groupCode)));
            var selected = service.change(owner, change(linked, "poll", null));
            var enabled = service.change(owner, new Change("enable", selected.path("version").asText(),
                    null, destination, "09:05", json.valueToTree(7)));
            clearInvocations(bot);
            assertThatThrownBy(() -> service.change(owner, change(selected, "unlinkGroup", "-222"))).isInstanceOf(ApiException.class);
            assertThatThrownBy(() -> service.change(owner, change(enabled, "unlinkGroup", "-333"))).isInstanceOf(ApiException.class);
            var removed = service.change(owner, change(enabled, "unlinkGroup", "-222"));
            assertThat(removed.has("groupId")).isFalse();
            assertThat(removed.has("groupTitle")).isFalse();
            assertThat(removed.path("userId").asText()).isEqualTo("10");
            assertThat(removed.path("groupUrl").asText()).contains("?startgroup=");
            assertThat(removed.path("sendTime").asText()).isEqualTo("09:05");
            assertThat(removed.path("commentLimit").asInt()).isEqualTo(7);
            boolean personal = destination.equals("10");
            assertThat(removed.path("enabled").asBoolean()).isEqualTo(personal);
            assertThat(removed.path("target").asText()).isEqualTo(personal ? "10" : "");
            assertThat(removed.has("nextCheck")).isEqualTo(personal);
            assertThatThrownBy(() -> service.change(owner, change(removed, "enable", "-222"))).isInstanceOf(ApiException.class);
            verifyNoInteractions(bot);
        }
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
        var reports = new AfterReportService(rows, reference, enforcer);
        var service = new AfterTelegramService(preferences, storage, library, bot, reports, accounts, access);
        var day = LocalDate.of(2026, 12, 21);
        for (int i = 0; i < 4; i++) submit(day.plusDays(i), Role.PARTICIPANT);
        service.deliver(day.atTime(23, 29));
        verifyNoInteractions(bot);
        var ready = service.change(owner, new Change("register", null, TOKEN, null, null, null));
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
        service.deliver(day.atTime(23, 29));
        verify(bot, never()).send(any(), any(), any());
        assertThatThrownBy(() -> service.change(owner, change(selected, "enable", "-42"))).isInstanceOf(ApiException.class);
        var enabled = service.change(owner, change(selected, "enable", "-222"));
        doNothing().doThrow(TelegramBot.issue("test")).when(bot).send(any(),any(),any());
        service.deliver(day.atTime(23, 29));
        var restarted = new AfterTelegramService(preferences, storage, library, bot, reports, accounts, access);
        restarted.deliver(day.atTime(23, 29));
        verify(bot).send(eq(TOKEN),eq("-222"),startsWith("[ 26.12.21(월)"));
        assertThat(restarted.status(owner).path("lastResult").asText()).isEqualTo("발송 완료");
        restarted.deliver(day.plusDays(1).atTime(23, 29));
        restarted.deliver(day.plusDays(1).atTime(23, 29));
        verify(bot,times(2)).send(any(),any(),any());
        assertThat(restarted.status(owner).path("lastResult").asText()).contains("미확인");
        var paused = restarted.change(owner, change(enabled, "pause", null));
        restarted.deliver(day.plusDays(2).atTime(23, 29));
        verify(bot,times(2)).send(any(),any(),any());
        var personal = restarted.change(owner, change(paused, "enable", "10"));
        restarted.deliver(day.plusDays(3).atTime(23, 29));
        verify(bot).send(eq(TOKEN),eq("10"),any());
        var unlinked = restarted.change(owner, change(personal, "unlink", null));
        assertThat(unlinked.has("userId") || unlinked.has("target") || unlinked.has("groupId")).isFalse();
        assertThat(unlinked.has("startUrl")).isTrue();
        assertThat(unlinked.path("startUrl").asText()).isNotEqualTo(start);
        var removed = restarted.change(owner, change(unlinked, "remove", null));
        assertThat(removed.has("username") || removed.has("startUrl")).isFalse();
        assertThat(restarted.status(other).has("userId")).isFalse();
    }

    private void submit(LocalDate day, Role role) {
        var key = new ReportKey(day, "1타임", new DistrictKey("R1", "D1"), role);
        var payload = new Payload("가상", "테스트", List.of(), 0, null, 0L, null,
                List.of(), null, List.of(), null);
        rows.save(new Draft(key, payload, "test"));
    }

    @Test void editedTimeSurvivesRestartSkipsEmptyDaysAndAllowsOnlyOneActualAttemptPerDay() {
        enableProgramDuringTest("afterAll");
        var owner = access.resolve(createSuperAdmin());
        var preferences = new MemoryNotionPreferenceRepository();
        var storage = spy(vault);
        doReturn(false).when(storage).ephemeralKey();
        var bot = mock(TelegramBot.class);
        when(bot.identify(TOKEN)).thenReturn(new TelegramBot.Identity("123456", "smoa_test_bot", "SMOA 알림봇", true));
        var reports = new AfterReportService(rows, reference, enforcer);
        var service = new AfterTelegramService(preferences, storage, library, bot, reports, accounts, access);
        var ready = service.change(owner, new Change("register", null, TOKEN, null, null, null));
        String start = ready.path("startUrl").asText().split("=")[1];
        when(bot.updates(TOKEN, 0)).thenReturn(json.createArrayNode().add(event(1, 10, 10, "private", "/start " + start)));
        var linked = service.change(owner, change(ready, "poll", null));
        var initial = service.change(owner, change(linked, "enable", "10"));
        assertThat(initial.path("sendTime").asText()).isEqualTo("23:29");
        String version = initial.path("version").asText();
        for (String invalid : List.of("", "9:00", "24:00", "23:60", "09:01:33", " 09:01")) {
            assertThatThrownBy(() -> service.change(owner, new Change("enable", version, null, "10", invalid, null)))
                    .isInstanceOf(ApiException.class).hasMessageContaining("발송 시간");
        }
        for (var invalid : List.of(json.getNodeFactory().numberNode(-1), json.getNodeFactory().numberNode(1.5))) {
            assertThatThrownBy(() -> service.change(owner, new Change("enable", version, null, "10", "23:35", invalid)))
                    .isInstanceOf(ApiException.class).hasMessageContaining("랜덤 사후");
        }
        var edited = service.change(owner, new Change("enable", version, null, "10", "23:35", json.valueToTree(2)));
        var restarted = new AfterTelegramService(preferences, storage, library, bot, reports, accounts, access);
        assertThat(restarted.status(owner).path("sendTime").asText()).isEqualTo("23:35");
        assertThat(restarted.status(owner).path("commentLimit").asInt()).isEqualTo(2);
        assertThat(restarted.status(owner).path("nextCheck").asText()).endsWith(" 23:35");
        var date = LocalDate.of(2026, 12, 21);
        submit(date.minusDays(1), Role.ORGANIZER);
        submit(date.plusDays(1), Role.PARTICIPANT);
        clearInvocations(bot);
        restarted.deliver(date.atTime(23, 29));
        assertThat(restarted.status(owner).has("lastDay")).isFalse();
        restarted.deliver(date.atTime(23, 35));
        assertThat(restarted.status(owner).path("lastResult").asText()).contains("사후 없음");
        verifyNoInteractions(bot);
        submit(date, Role.ORGANIZER);
        var later = restarted.change(owner, new Change("enable", edited.path("version").asText(), null, "10", "23:59", null));
        restarted.deliver(date.atTime(23, 58));
        verify(bot, never()).send(any(), any(), any());
        restarted.deliver(date.atTime(23, 59, 2));
        restarted.deliver(date.atTime(23, 59, 8));
        verify(bot).send(eq(TOKEN), eq("10"), contains("총 찾기 건수: 0건"));
        var midnight = restarted.change(owner, new Change("enable", later.path("version").asText(), null, "10", "00:00", null));
        restarted.deliver(date.atStartOfDay());
        verify(bot, times(1)).send(any(), any(), any());
        restarted.deliver(date.plusDays(1).atStartOfDay());
        verify(bot).send(eq(TOKEN), eq("10"), startsWith("[ 26.12.22(화)"));
        var reset = restarted.change(owner, new Change("enable", midnight.path("version").asText(), null, "10", "23:29", json.valueToTree(0)));
        assertThat(restarted.preview(owner, date.plusDays(1), null).text()).doesNotContain("랜덤 사후");
        assertThat(restarted.preview(owner, date.plusDays(1), 5).text()).contains("랜덤 사후\n없음");
        assertThat(reset.path("sendTime").asText()).isEqualTo("23:29");
        restarted.deliver(date.plusDays(1).atTime(23, 29));
        verify(bot, times(2)).send(any(), any(), any());
    }

    @Test void manualSendUsesTheReviewedDateAndLeavesScheduledDeliveryUntouched() {
        enableProgramDuringTest("afterAll");
        var owner = access.resolve(createSuperAdmin());
        var other = access.resolve(createSuperAdmin());
        var preferences = new MemoryNotionPreferenceRepository();
        var storage = spy(vault);
        doReturn(false).when(storage).ephemeralKey();
        var bot = mock(TelegramBot.class);
        when(bot.identify(TOKEN)).thenReturn(new TelegramBot.Identity("123456", "smoa_test_bot", "SMOA 알림봇", true));
        var reports = new AfterReportService(rows, reference, enforcer);
        var service = new AfterTelegramService(preferences, storage, library, bot, reports, accounts, access);
        var ready = service.change(owner, new Change("register", null, TOKEN, null, null, null));
        String start = ready.path("startUrl").asText().split("=")[1];
        when(bot.updates(TOKEN, 0)).thenReturn(json.createArrayNode().add(event(1, 10, 10, "private", "/start " + start)));
        var linked = service.change(owner, change(ready, "poll", null));
        var date = LocalDate.of(2026, 12, 19);
        var version = linked.path("version").asText();
        var limit = json.getNodeFactory().numberNode(0);
        clearInvocations(bot);
        var empty = new TestSend(version, date, "10", limit, "");
        assertThatThrownBy(() -> service.sendTest(owner, empty)).hasMessageContaining("제출된 사후가 없어");
        assertThatThrownBy(() -> service.sendTest(other, empty)).isInstanceOf(ApiException.class);
        submit(date, Role.PARTICIPANT);
        var first = service.preview(owner, date, 0);
        submit(date, Role.ORGANIZER);
        var stale = new TestSend(version, date, "10", limit, first.getPreviewKey());
        assertThatThrownBy(() -> service.sendTest(owner, stale)).hasMessageContaining("변경");
        verifyNoInteractions(bot);
        var preview = service.preview(owner, date, 0);
        var wrongRoom = new TestSend(version, date, "-555", limit, preview.getPreviewKey());
        assertThatThrownBy(() -> service.sendTest(owner, wrongRoom)).isInstanceOf(ApiException.class);
        verify(bot, never()).send(any(), any(), any());
        var request = new TestSend(version, date, "10", limit, preview.getPreviewKey());
        var prior = preferences.read("AFTER_BOT_V1");
        assertThat(service.sendTest(owner, request).day()).isEqualTo(date);
        assertThat(preferences.read("AFTER_BOT_V1")).isEqualTo(prior);
        verify(bot).send(TOKEN, "10", preview.text());
        assertThat(preview.text()).startsWith("[ 26.12.19(토)").doesNotContain("랜덤 사후");
        var active = service.change(owner, change(linked, "enable", "10"));
        service.sendTest(owner, new TestSend(active.path("version").asText(), date, "10", limit, preview.getPreviewKey()));
        assertThat(service.status(owner).has("lastDay")).isFalse();
        service.deliver(date.atTime(23, 29));
        verify(bot, times(3)).send(eq(TOKEN),eq("10"),any());
        verify(bot).send(eq(TOKEN),eq("10"),contains("랜덤 사후"));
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
