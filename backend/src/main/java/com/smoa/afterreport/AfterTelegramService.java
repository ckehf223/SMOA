package com.smoa.afterreport;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;

import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import com.fasterxml.jackson.core.JsonProcessingException;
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
    private static final String CODE = "AFTER_TELEGRAM_V1";
    private static final ObjectMapper JSON = new ObjectMapper();
    private final NotionPreferenceRepository preferences;
    private final ContactVault vault;
    private final String aad;
    private final TelegramBridge bridge;
    private final AfterReportService reports;
    private final AccountRepository accounts;
    private final AccessService access;
    private Login login;
    private String failedSession;
    private String failure;

    private record Login(String browser, String owner, TelegramBridge.Conversation pipe, ObjectNode view) {
        @Override public String toString() { return "TelegramLogin"; }
    }

    AfterTelegramService(NotionPreferenceRepository preferences, ContactVault vault, ObjectProvider<LibraryContext> library,
            TelegramBridge bridge, AfterReportService reports, AccountRepository accounts, AccessService access) {
        this.preferences = preferences;
        this.vault = vault;
        var context = library.getIfAvailable();
        this.aad = "SMOA:v1:after-telegram:" + (context == null ? "memory" : context.id());
        this.bridge = bridge;
        this.reports = reports;
        this.accounts = accounts;
        this.access = access;
    }

    private AccessGrant permitted(AccessGrant grant) {
        if (!grant.account().active() || grant.account().passwordChangeRequired() || !grant.superAdmin()
                || !grant.canAll(AfterReportService.ALL, ProgramAction.ACCESS, ProgramAction.READ)) {
            throw ApiException.forbidden("FORBIDDEN", "사후 분석 권한이 있는 총관리자만 설정할 수 있습니다.");
        }
        return grant.forProgram(AfterReportService.ALL, ProgramAction.READ);
    }

    DailyActivity.Summary preview(AccessGrant grant, LocalDate day) {
        return reports.daily(permitted(grant), day);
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
            throw ApiException.forbidden("TELEGRAM_OWNER", "연동을 설정한 SMOA 계정으로 관리해 주세요.");
        }
        return state;
    }

    private void update(String owner, String version, Consumer<ObjectNode> change) {
        preferences.serialized(() -> {
            var state = owned(owner);
            if (!state.path("version").asText().equals(version)) {
                throw ApiException.conflict("TELEGRAM_CHANGED", "연동 설정이 바뀌었습니다. 다시 확인해 주세요.");
            }
            change.accept(state);
            state.put("version", UUID.randomUUID().toString());
            save(state);
            return null;
        });
    }

    synchronized ObjectNode status(AccessGrant grant, String browser) {
        String owner = permitted(grant).accountId();
        var state = owned(owner);
        ObjectNode view = JSON.createObjectNode();
        for (String key : List.of("userId", "target", "title", "enabled", "lastDay", "lastResult", "version")) {
            if (state.has(key)) view.set(key, state.get(key));
        }
        view.put("configured", state.has("apiId"));
        view.put("available", vault.available() && !vault.ephemeralKey());
        if (login != null && login.browser().equals(browser) && login.owner().equals(owner)) {
            view.setAll(login.view().deepCopy());
        }
        if (browser.equals(failedSession)) view.put("error", failure);
        return view;
    }

    synchronized ObjectNode change(AccessGrant grant, String browser, Change input) {
        String owner = permitted(grant).accountId();
        var state = owned(owner);
        String version = state.path("version").asText();
        if (!version.equals(input.version() == null ? "" : input.version())) {
            throw ApiException.conflict("TELEGRAM_CHANGED", "연동 설정이 바뀌었습니다. 다시 확인해 주세요.");
        }
        String action = input.action() == null ? "" : input.action();
        failedSession = null;
        if (action.equals("cancel") || action.equals("password")) {
            if (login == null || !login.browser().equals(browser) || !login.owner().equals(owner)) {
                throw TelegramBridge.failure("expired");
            }
            if ("cancel".equals(action)) cancel();
            else {
                if (!"password".equals(login.view().path("stage").asText())
                        || input.password() == null || input.password().isEmpty() || input.password().length() > 512) {
                    throw TelegramBridge.failure("password");
                }
                login.view().put("stage", "linking");
                login.pipe().write(JSON.createObjectNode().put("password", input.password()));
            }
            return status(grant, browser);
        }
        if (login != null) throw ApiException.conflict("TELEGRAM_BUSY", "계정 연결을 진행하고 있습니다.");
        if (action.equals("link") && !state.has("session")) {
            if (!vault.available() || vault.ephemeralKey()) {
                throw ApiException.conflict("TELEGRAM_STORAGE", "영구 암호화 저장소가 필요합니다.");
            }
            String id = input.apiId() == null ? "" : input.apiId().strip();
            String hash = input.apiHash() == null ? "" : input.apiHash().strip();
            if (id.isBlank() && hash.isBlank()) {
                id = state.path("apiId").asText();
                hash = state.path("apiHash").asText();
            }
            if (!id.matches("[1-9][0-9]{0,9}") || Long.parseLong(id) > Integer.MAX_VALUE || !hash.matches("[a-fA-F0-9]{32}")) {
                throw TelegramBridge.failure("api");
            }
            ObjectNode keys = JSON.createObjectNode().put("apiId", id).put("apiHash", hash);
            var attempt = new Login(browser, owner, bridge.start("link", keys), JSON.createObjectNode().put("stage", "linking"));
            login = attempt;
            String initialVersion = version;
            Thread.startVirtualThread(() -> complete(attempt, initialVersion, keys));
        } else if (action.equals("unlink") || action.equals("switch")) {
            if (state.has("session")) {
                update(owner, version, current -> current.put("enabled", false));
                version = owned(owner).path("version").asText();
                try {
                    bridge.run("unlink", state);
                } catch (ApiException e) {
                    failedSession = browser;
                    failure = TelegramBridge.failure("logout").getMessage();
                }
            }
            update(owner, version, current -> {
                current.remove(List.of("session", "userId", "target", "title", "enabled"));
                if ("unlink".equals(action)) current.remove(List.of("owner", "apiId", "apiHash"));
            });
        } else if (state.has("session") && action.equals("chats")) {
            var result = bridge.run("chats", state);
            return status(grant, browser).set("chats", result.path("chats"));
        } else if (state.has("session") && action.equals("enable")) {
            if (input.target() == null || !input.target().matches("-?[1-9][0-9]{0,18}")) throw TelegramBridge.failure("chat");
            String title = bridge.run("check", state.put("target", input.target())).path("title").asText();
            if (title.isBlank() || !title.equals(input.title())) throw TelegramBridge.failure("chat");
            update(owner, version, current -> current.put("enabled", true).put("target", input.target()).put("title", title));
        } else if (action.equals("pause") && state.has("session")) {
            update(owner, version, current -> current.put("enabled", false));
        } else {
            throw ApiException.badRequest("TELEGRAM_ACTION", "계정과 연동 상태를 다시 확인해 주세요.");
        }
        return status(grant, browser);
    }

    record Change(String action, String version, String apiId, String apiHash, String password, String target, String title) {
        @Override public String toString() { return "TelegramChange"; }
    }

    private void complete(Login attempt, String version, ObjectNode keys) {
        try (var pipe = attempt.pipe()) {
            while (true) {
                var reply = pipe.next();
                synchronized (this) {
                    if (login != attempt) return;
                    if (reply.has("stage")) {
                        attempt.view().removeAll().put("stage", reply.path("stage").asText());
                        if (reply.has("qr")) attempt.view().set("qr", reply.path("qr"));
                        continue;
                    }
                    if (!reply.hasNonNull("session") || !reply.hasNonNull("userId")) throw TelegramBridge.failure("session");
                    update(attempt.owner(), version, state -> state.<ObjectNode>setAll(keys).put("owner", attempt.owner())
                            .put("userId", reply.path("userId").asText()).put("session", reply.path("session").asText())
                            .put("enabled", false));
                    login = null;
                    return;
                }
            }
        } catch (RuntimeException e) {
            synchronized (this) {
                if (login != attempt) return;
                login = null;
                failedSession = attempt.browser();
                failure = e instanceof ApiException ? e.getMessage() : "계정 연동을 완료하지 못했습니다.";
            }
        }
    }

    @PreDestroy
    synchronized void cancel() {
        if (login != null) login.pipe().cancel();
        login = null;
    }

    @Scheduled(cron = "0 29 23 * * *", zone = "Asia/Seoul")
    public void scheduled() {
        try {
            deliver(LocalDate.now(SEOUL));
        } catch (RuntimeException e) {
            LOG.warn("활동사후 예약 발송 처리 실패. 설정과 발송 상태를 확인하세요.");
        }
    }

    synchronized void deliver(LocalDate day) {
        String date = day.toString();
        if (!load().path("enabled").asBoolean()) return;
        // Commit the date before contacting Telegram. A timeout must never trigger a second send.
        ObjectNode state = preferences.serialized(() -> {
            var current = load();
            if (!current.path("enabled").asBoolean() || date.equals(current.path("lastDay").asText())) return null;
            current.put("lastDay", date).put("lastResult", "발송 확인 중");
            save(current);
            return current;
        });
        if (state == null) return;
        String result;
        try {
            var account = accounts.findById(state.path("owner").asText()).orElseThrow();
            var summary = preview(access.resolve(account), day);
            bridge.run("send", state.deepCopy().put("text", summary.text()));
            result = "발송 완료";
        } catch (RuntimeException e) {
            result = "발송 미확인 · 계정과 대화방을 확인해 주세요.";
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
