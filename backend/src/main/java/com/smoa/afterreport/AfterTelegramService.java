package com.smoa.afterreport;

import java.security.SecureRandom;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.List;
import java.util.function.Consumer;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.smoa.access.AccessGrant;
import com.smoa.access.AccessService;
import com.smoa.account.AccountRepository;
import com.smoa.audit.AuditStamp;
import com.smoa.callingsheet.NotionPreferenceRepository;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.crypto.ContactVault;
import com.smoa.program.ProgramAction;

@Service
@EnableScheduling
class AfterTelegramService {
    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final Logger LOG = LoggerFactory.getLogger(AfterTelegramService.class);
    private static final String DEFAULT_TIME = "23:29";
    private static final String CODE = "AFTER_BOT_V1";
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final SecureRandom RANDOM = new SecureRandom();
    private final NotionPreferenceRepository preferences;
    private final ContactVault vault;
    private final String aad;
    private final TelegramBot bot;
    private final AfterReportService reports;
    private final AccountRepository accounts;
    private final AccessService access;
    // One dedicated bot and one owning SMOA account per library. Never store chat updates.
    private String pendingVersion;
    private String pendingCode;
    private Instant expires = Instant.EPOCH;
    private long offset;
    private Instant lastPoll = Instant.EPOCH;

    AfterTelegramService(NotionPreferenceRepository preferences, ContactVault vault, ObjectProvider<LibraryContext> library,
            TelegramBot bot, AfterReportService reports, AccountRepository accounts, AccessService access) {
        this.preferences = preferences;
        this.vault = vault;
        var context = library.getIfAvailable();
        this.aad = "SMOA:v1:after-bot:" + (context == null ? "memory" : context.id());
        this.bot = bot;
        this.reports = reports;
        this.accounts = accounts;
        this.access = access;
    }

    private AccessGrant permitted(AccessGrant grant) {
        if (!grant.account().active() || grant.account().passwordChangeRequired() || !grant.superAdmin()
                || !grant.canAll("telegramSettings", ProgramAction.ACCESS, ProgramAction.READ)
                || !grant.canAll(AfterReportService.ALL, ProgramAction.ACCESS, ProgramAction.READ)) {
            throw ApiException.forbidden("FORBIDDEN", "사후 분석 권한이 있는 총관리자만 설정할 수 있습니다.");
        }
        return grant.forProgram(AfterReportService.ALL, ProgramAction.READ);
    }

    DailyActivity.Summary preview(AccessGrant grant, LocalDate day, Integer requested) {
        var reader = permitted(grant);
        var state = owned(reader.accountId());
        int limit = requested == null ? commentLimit(state) : requested;
        if (limit < 0) throw invalidLimit();
        return reports.daily(reader, day, limit);
    }

    private static int commentLimit(ObjectNode state) {
        return state.path("commentLimit").asInt(DailyActivity.DEFAULT_COMMENT_LIMIT);
    }

    private static int requestedLimit(ObjectNode state, JsonNode requested) {
        if (requested == null || requested.isNull()) return commentLimit(state);
        if (!requested.isIntegralNumber() || !requested.canConvertToInt() || requested.asInt() < 0) throw invalidLimit();
        return requested.asInt();
    }

    private static ApiException invalidLimit() {
        return ApiException.badRequest("TELEGRAM_LIMIT", "랜덤 사후 최대 인원은 0 이상의 정수로 입력해 주세요.");
    }

    private ObjectNode load() {
        String sealed = preferences.read(CODE);
        if (sealed == null || sealed.isBlank()) return JSON.createObjectNode();
        try {
            return JSON.readValue(vault.openText(sealed, aad), ObjectNode.class);
        } catch (RuntimeException | JsonProcessingException e) {
            throw ApiException.conflict("TELEGRAM_SETTINGS", "텔레그램 연동 설정을 읽지 못했습니다.");
        }
    }

    private void save(ObjectNode state) {
        preferences.save(CODE, vault.sealText(state.toString(), aad), AuditStamp.current());
    }

    private ObjectNode owned(String owner) {
        ObjectNode state = load();
        if (state.has("owner") && !owner.equals(state.path("owner").asText())) {
            throw ApiException.forbidden("TELEGRAM_OWNER", "봇을 등록한 SMOA 계정으로 관리해 주세요.");
        }
        return state;
    }

    private static String nonce() {
        byte[] bytes = new byte[24];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static void checkVersion(ObjectNode state, String version) {
        if (!state.path("version").asText().equals(version == null ? "" : version)) {
            throw TelegramBot.issue("설정이 바뀌었습니다. 상태를 새로고침해 주세요.");
        }
    }

    private void update(String owner, String version, Consumer<ObjectNode> change) {
        preferences.serialized(() -> {
            var current = owned(owner);
            checkVersion(current, version);
            change.accept(current);
            current.put("version", nonce());
            save(current);
            return null;
        });
        pendingCode = null;
    }

    synchronized ObjectNode status(AccessGrant grant) {
        var state = owned(permitted(grant).accountId());
        ObjectNode view = JSON.createObjectNode();
        for (String key : List.of("username", "name", "groups", "userId", "groupId", "groupTitle", "target", "title",
                "enabled", "lastDay", "lastTime", "lastResult", "version")) {
            if (state.has(key)) view.set(key, state.get(key));
        }
        String sendTime = sendTime(state);
        view.put("sendTime", sendTime).put("commentLimit", commentLimit(state));
        LocalDateTime now = LocalDateTime.now(SEOUL);
        LocalDate day = now.toLocalDate();
        view.put("today", day.toString());
        boolean processed = claimed(state, day.toString());
        view.put("processedToday", processed);
        if (state.path("enabled").asBoolean()) {
            boolean tomorrow = processed || minute(now).compareTo(sendTime) >= 0;
            view.put("nextCheck", (tomorrow ? day.plusDays(1) : day).toString() + " " + sendTime);
        }
        view.put("available", vault.available() && !vault.ephemeralKey());
        if (state.has("token")) {
            String version = state.path("version").asText();
            if (pendingCode == null || !version.equals(pendingVersion) || !expires.isAfter(Instant.now())) {
                pendingVersion = version;
                pendingCode = nonce();
                expires = Instant.now().plusSeconds(600);
            }
            String url = "https://t.me/" + state.path("username").asText();
            if (!state.has("userId")) view.put("startUrl", url + "?start=" + pendingCode);
            else if (state.path("groups").asBoolean()) view.put("groupUrl", url + "?startgroup=" + pendingCode);
            view.put("expires", expires.toEpochMilli());
        }
        return view;
    }

    record Change(String action, String version, String token, String target, String sendTime, JsonNode commentLimit) {
        @Override public String toString() { return "TelegramBotChange"; }
    }

    private AccessGrant writer(AccessGrant grant) {
        var reader = permitted(grant);
        if (!grant.can("telegramSettings", ProgramAction.WRITE)) {
            throw ApiException.forbidden("FORBIDDEN", "텔레그램 설정 변경 권한이 없습니다.");
        }
        return reader;
    }

    synchronized ObjectNode change(AccessGrant grant, Change input) {
        String owner = writer(grant).accountId();
        var state = owned(owner);
        String version = input.version();
        checkVersion(state, version);
        String action = input.action() == null ? "" : input.action();
        if (!state.has("token")) {
            if (!"register".equals(action)) throw TelegramBot.issue("먼저 SMOA 알림봇을 등록해 주세요.");
            if (!vault.available() || vault.ephemeralKey()) throw TelegramBot.issue("영구 암호화 저장소가 필요합니다.");
            String token = input.token() == null ? "" : input.token().strip();
            var me = bot.identify(token);
            bot.checkPolling(token);
            update(owner, version, current -> current.put("owner", owner).put("token", token).put("botId", me.id())
                    .put("username", me.username()).put("name", me.name()).put("groups", me.groups()).put("enabled", false));
            offset = 0;
            return status(grant);
        }
        switch (action) {
            case "poll" -> receive(owner, version, state);
            case "unlinkGroup" -> {
                if (!state.has("groupId") || !state.path("groupId").asText().equals(input.target())) {
                    throw TelegramBot.issue("연결된 그룹이 바뀌었습니다. 상태를 새로고침해 주세요.");
                }
                // Removing a stale group must work even after the bot has been kicked.
                update(owner, version, current -> {
                    if (input.target().equals(current.path("target").asText())) clearTarget(current);
                    current.remove(List.of("groupId", "groupTitle"));
                });
            }
            case "unlink", "remove" -> update(owner, version, current -> {
                clearTarget(current);
                current.remove(List.of("userId", "groupId", "groupTitle"));
                if ("remove".equals(action)) {
                    current.remove(List.of("owner", "token", "botId", "name", "username", "groups", "sendTime", "commentLimit"));
                }
            });
            case "enable" -> {
                String time = input.sendTime() == null ? sendTime(state) : input.sendTime();
                if (!time.matches("(?:[01][0-9]|2[0-3]):[0-5][0-9]")) {
                    throw ApiException.badRequest("TELEGRAM_TIME", "발송 시간을 00:00부터 23:59 사이로 입력해 주세요.");
                }
                int maxComments = requestedLimit(state, input.commentLimit());
                String title = checkTarget(state, input.target());
                update(owner, version, current -> current.put("enabled", true).put("target", input.target())
                        .put("title", title).put("sendTime", time).put("commentLimit", maxComments));
            }
            case "pause" -> update(owner, version, current -> current.put("enabled", false));
            default -> throw ApiException.badRequest("TELEGRAM_ACTION", "연동 상태를 확인해 주세요.");
        }
        return status(grant);
    }

    record TestSend(String version, LocalDate day, String target, JsonNode commentLimit, String previewKey) {
        @Override public String toString() { return "TelegramTestSend"; }
    }

    record TestResult(LocalDate day, String destination) {}

    synchronized TestResult sendTest(AccessGrant grant, TestSend request) {
        var reader = writer(grant);
        var state = owned(reader.accountId());
        checkVersion(state, request.version());
        if (!state.has("token") || !state.has("userId")) throw TelegramBot.issue("먼저 텔레그램을 연동해 주세요.");
        if (request.day() == null) throw ApiException.badRequest("TELEGRAM_DATE", "테스트할 사후 날짜를 선택해 주세요.");
        var summary = reports.daily(reader, request.day(), requestedLimit(state, request.commentLimit()));
        if (summary.people() == 0) throw TelegramBot.issue("선택한 날짜에 제출된 사후가 없어 발송하지 않았습니다.");
        if (!summary.getPreviewKey().equals(request.previewKey())) {
            throw TelegramBot.issue("사후 내용이 변경되었습니다. 미리보기를 갱신한 뒤 다시 확인해 주세요.");
        }
        String title = checkTarget(state, request.target());
        bot.send(state.path("token").asText(), request.target(), summary.text());
        return new TestResult(summary.day(), title);
    }

    private static void clearTarget(ObjectNode state) {
        state.put("enabled", false);
        state.remove(List.of("target", "title"));
    }

    private String checkTarget(ObjectNode state, String target) {
        if (!state.has("userId") || target == null || target.isBlank()) throw TelegramBot.issue("먼저 계정을 연동해 주세요.");
        boolean personal = target.equals(state.path("userId").asText());
        if (!personal && !target.equals(state.path("groupId").asText())) throw TelegramBot.issue("연결한 대화방만 선택할 수 있습니다.");
        String token = state.path("token").asText();
        var me = bot.identify(token);
        if (!me.id().equals(state.path("botId").asText())) throw TelegramBot.issue("등록된 봇을 확인해 주세요.");
        if (personal) return "내 텔레그램";
        bot.checkGroup(token, target, me.id());
        return state.path("groupTitle").asText();
    }

    private void receive(String owner, String version, ObjectNode state) {
        if (pendingCode == null || !version.equals(pendingVersion) || !expires.isAfter(Instant.now())) return;
        String token = state.path("token").asText();
        boolean group = state.has("userId");
        if (group && !state.path("groups").asBoolean()) return;
        // Telegram retains updates for at most a day and may restart IDs after a quiet week.
        Instant now = Instant.now();
        if (lastPoll.plusSeconds(86400).isBefore(now)) offset = 0;
        lastPoll = now;
        for (JsonNode update : bot.updates(token, offset)) {
            long id = update.path("update_id").asLong(-1);
            if (id < offset) continue;
            offset = id + 1;
            var msg = update.path("message");
            var from = msg.path("from");
            var chat = msg.path("chat");
            if (from.path("is_bot").asBoolean(true) || msg.has("sender_chat") || msg.has("forward_origin")
                    || msg.has("via_bot") || !expires.isAfter(Instant.now())) continue;
            String sender = from.path("id").asText();
            if (!sender.matches("[1-9][0-9]{0,17}")) continue;
            String command = msg.path("text").asText().strip();
            int separator = command.indexOf(' ');
            if (separator < 0 || !command.substring(separator + 1).equals(pendingCode)) continue;
            String verb = command.substring(0, separator);
            if (!verb.equals("/start") && !verb.equalsIgnoreCase("/start@" + state.path("username").asText())) continue;
            String type = chat.path("type").asText();
            String chatId = chat.path("id").asText();
            if (!group) {
                if (!"private".equals(type) || !chatId.equals(sender)) continue;
                update(owner, version, current -> current.put("userId", sender));
            } else {
                if (!sender.equals(state.path("userId").asText()) || !List.of("group", "supergroup").contains(type)
                        || !chatId.matches("-[1-9][0-9]{0,17}") || chat.path("title").asText().isBlank()) continue;
                bot.checkGroup(token, chatId, state.path("botId").asText());
                update(owner, version, current -> {
                    clearTarget(current);
                    current.put("groupId", chatId).put("groupTitle", chat.path("title").asText());
                });
            }
            return;
        }
    }

    private static String sendTime(ObjectNode state) {
        return state.path("sendTime").asText(DEFAULT_TIME);
    }

    private static String minute(LocalDateTime now) {
        return now.toLocalTime().truncatedTo(ChronoUnit.MINUTES).toString();
    }

    // Older settings have no skipped flag. Their lastDay already represents a delivery attempt.
    private static boolean claimed(ObjectNode state, String date) {
        return date.equals(state.path("lastDay").asText()) && !state.path("skipped").asBoolean();
    }

    private static boolean due(ObjectNode state, String date, String time) {
        return state.path("enabled").asBoolean() && sendTime(state).equals(time) && !claimed(state, date)
                && !(date.equals(state.path("lastDay").asText()) && time.equals(state.path("lastTime").asText()));
    }

    @Scheduled(cron = "0 * * * * *", zone = "Asia/Seoul")
    public void scheduled() {
        try {
            deliver(LocalDateTime.now(SEOUL));
        } catch (RuntimeException e) {
            LOG.warn("활동사후 예약 발송 처리 실패. 설정과 발송 상태를 확인하세요.");
        }
    }

    synchronized void deliver(LocalDateTime tick) {
        LocalDate day = tick.toLocalDate();
        String date = day.toString();
        String time = minute(tick);
        var settings = load();
        if (!due(settings, date, time)) return;
        var account = accounts.findById(settings.path("owner").asText()).orElseThrow();
        var summary = reports.daily(permitted(access.resolve(account)), day, commentLimit(settings));
        boolean empty = summary.people() == 0;
        // Recheck the destination and schedule after aggregation, before any Telegram request.
        // Skipping an empty day leaves a later rescheduled time available for new submissions.
        ObjectNode state = preferences.serialized(() -> {
            var current = load();
            if (!due(current, date, time) || !current.path("version").equals(settings.path("version"))) return null;
            current.put("lastDay", date).put("lastTime", time).put("skipped", empty)
                    .put("lastResult", empty ? "사후 없음 · 발송 건너뜀" : "발송 확인 중");
            save(current);
            return empty ? null : current;
        });
        if (state == null) return;
        String result;
        try {
            String target = state.path("target").asText();
            checkTarget(state, target);
            bot.send(state.path("token").asText(), target, summary.text());
            result = "발송 완료";
        } catch (RuntimeException e) {
            result = "발송 미확인 · 봇과 대화방을 확인해 주세요.";
            LOG.warn("활동사후 예약 발송 미확인 {}", date);
        }
        String outcome = result;
        preferences.serialized(() -> {
            var current = load();
            if (date.equals(current.path("lastDay").asText())) save(current.put("lastResult", outcome));
            return null;
        });
    }
}
