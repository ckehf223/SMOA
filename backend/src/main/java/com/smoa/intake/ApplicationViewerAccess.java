package com.smoa.intake;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.Semaphore;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.Pbkdf2PasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import com.smoa.account.AccountAdminService;
import com.smoa.account.UnitOfWork;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.config.SmoaProperties;
import com.smoa.crypto.ContactCrypto.ContactCryptoException;
import com.smoa.crypto.ContactVault;
import com.smoa.intake.persistence.YeobeakIntakeMapper;
import com.smoa.reference.MemberNames;
import com.smoa.security.LoginAttemptLimiter;
import com.smoa.settings.persistence.SystemSettingsMapper;

import jakarta.servlet.http.HttpServletRequest;

/** 명부의 인도자 번호에 연결된 열람 세션. SMOA 업무 계정과 인증·권한을 공유하지 않는다. */
@Service
@Profile({"local", "prod"})
public class ApplicationViewerAccess {
    private static final String KEY = ApplicationViewerAccess.class.getName() + ".personal";
    private static final Duration IDLE = Duration.ofMinutes(30), MAX_AGE = Duration.ofHours(8);
    private static final UUID NEW_ACCOUNT = new UUID(0, 0);
    private static final String VIEWER_REGION = "L3";

    public record Setting(boolean enabled) {}
    public record Member(String employeeId, String name, String username, String district, String group, boolean changed, boolean enabled) {
        @Override public String toString() { return "ViewerMember[redacted]"; }
    }
    public record SessionStatus(boolean enabled, boolean active, boolean changeRequired, String name, UUID sessionKey) {
        @Override public String toString() { return "ViewerStatus[redacted]"; }
    }
    private record Ticket(UUID global, long employeeId, UUID grant, UUID revision, boolean pending, Instant issuedAt, Instant lastRead, UUID key) {
        @Override public String toString() { return "ViewerTicket[redacted]"; }
    }
    private record Policy(boolean enabled, UUID revision) {
        @Override public String toString() { return "ViewerPolicy[redacted]"; }
    }
    private record Credential(UUID revision, String hash) {
        boolean initial() { return hash.isEmpty(); }
        @Override public String toString() { return "ViewerCredential[redacted]"; }
    }
    private record Verified(Ticket ticket, Member member, Credential credential) {}

    private final SystemSettingsMapper settings;
    private final YeobeakIntakeMapper roster;
    private final UnitOfWork tx;
    private final String library;
    private final PasswordEncoder encoder;
    private final String initialHash;
    private final ContactVault vault;
    private final Clock clock;
    private final LoginAttemptLimiter attempts, contactReads;
    private final Semaphore verifying = new Semaphore(4);

    @Autowired
    public ApplicationViewerAccess(SystemSettingsMapper settings, LibraryContext library, YeobeakIntakeMapper roster,
            ContactVault vault, SmoaProperties props, UnitOfWork tx) {
        this(settings, library, roster, vault, props, tx, Clock.systemUTC(),
                Pbkdf2PasswordEncoder.defaultsForSpringSecurity_v5_8(), AccountAdminService.INITIAL_PASSWORD);
    }

    ApplicationViewerAccess(SystemSettingsMapper settings, LibraryContext library, YeobeakIntakeMapper roster,
            ContactVault vault, SmoaProperties props, UnitOfWork tx, Clock clock, PasswordEncoder encoder, String initialPassword) {
        this.settings = settings;
        this.library = library.id();
        this.roster = roster;
        this.tx = tx;
        this.encoder = encoder;
        this.initialHash = encoder.encode(initialPassword);
        this.vault = vault;
        this.clock = clock;
        var policy = props.security();
        this.attempts = new LoginAttemptLimiter(policy.loginMaxFailures(), policy.loginWindow(),
                policy.loginLockout(), policy.loginTrackerMaxEntries(), clock);
        this.contactReads = new LoginAttemptLimiter(30, Duration.ofMinutes(10), Duration.ofMinutes(10),
                policy.loginTrackerMaxEntries(), clock);
    }

    private String aad() { return "SMOA:v1:" + library + ":APPLICATION_VIEWER_V2"; }

    // V1 공용 비밀번호는 읽지 않는다. 개인 비밀번호와 공유 설정은 서로 다른 문맥으로 봉인한다.
    private Policy policy(String raw) {
        if (raw == null) return new Policy(false, NEW_ACCOUNT);
        try {
            String[] parts = vault.openText(raw, aad()).split(":", 3);
            // 이전 V2 설정의 세 번째 필드(관리자가 설정한 초기 비밀번호 해시)는 사용하지 않는다.
            if (parts.length >= 2 && ("on".equals(parts[0]) || "off".equals(parts[0]))) {
                return new Policy("on".equals(parts[0]), UUID.fromString(parts[1]));
            }
        } catch (ContactCryptoException | IllegalArgumentException ignored) { }
        throw unavailable();
    }

    private Policy current() { return policy(settings.selectViewerSetting(library)); }

    // 개인별 허용 기록이 없거나 다른 인도자의 기록이면 차단한다. 허용을 다시 할 때마다 새 버전을 발급한다.
    private UUID grantVersion(long id, String raw) {
        if (raw == null || "off".equals(raw)) return null;
        try {
            return UUID.fromString(vault.openText(raw, aad() + ":GRANT:" + id));
        } catch (ContactCryptoException | IllegalArgumentException ignored) {
            return null;
        }
    }

    private UUID grantVersion(long id) {
        return grantVersion(id, settings.selectViewerGrant(library, id));
    }

    private boolean stillGranted(Ticket ticket) {
        return ticket.grant() != null && ticket.grant().equals(grantVersion(ticket.employeeId()));
    }

    private Credential credential(long id) {
        String raw = settings.selectViewerPassword(library, id);
        if (raw == null) return new Credential(NEW_ACCOUNT, "");
        try {
            if (raw.startsWith("P:") || raw.startsWith("I:")) {
                String[] parts = vault.openText(raw.substring(2), aad() + ":" + id + ":" + raw.charAt(0)).split(":", 2);
                if (parts.length == 2 && parts[1].isEmpty() == raw.startsWith("I:")) {
                    return new Credential(UUID.fromString(parts[0]), parts[1]);
                }
            }
        } catch (ContactCryptoException | IllegalArgumentException ignored) { }
        throw unavailable();
    }

    private Credential save(long id, String hash) {
        var revision = UUID.randomUUID();
        String state = hash.isEmpty() ? "I" : "P";
        String sealed = state + ":" + vault.sealText(revision + ":" + hash, aad() + ":" + id + ":" + state);
        if (settings.saveViewerPassword(library, id, sealed, AuditStamp.current()) < 1) throw unavailable();
        return new Credential(revision, hash);
    }

    public Setting setting() { return new Setting(current().enabled()); }

    public Setting configure(boolean enabled) {
        return tx.execute(() -> {
            var old = policy(settings.lockViewerSetting(library));
            if (old.enabled() != enabled) {
                String sealed = vault.sealText((enabled ? "on:" : "off:") + UUID.randomUUID(), aad());
                if (settings.saveViewerSetting(library, sealed, AuditStamp.current()) < 1) throw unavailable();
            }
            return new Setting(enabled);
        });
    }

    // 로그인에는 추천인 매칭의 영문 접미사 생략 규칙을 적용하지 않는다.
    private List<Member> roster() {
        String today = LocalDate.ofInstant(clock.instant(), ZoneId.of("Asia/Seoul")).format(DateTimeFormatter.BASIC_ISO_DATE);
        var rows = roster.viewerMembers(today, VIEWER_REGION).stream().filter(row -> VIEWER_REGION.equals(row.get("regionCode"))
                && row.get("memberId") instanceof Number id && id.longValue() > 0
                && !MemberNames.key(text(row, "name")).isEmpty()).toList();
        var names = new HashMap<String, Integer>();
        var ids = new HashMap<String, Integer>();
        for (var row : rows) {
            names.merge(MemberNames.key(text(row, "name")), 1, Integer::sum);
            ids.merge(text(row, "memberId"), 1, Integer::sum);
        }
        return rows.stream().filter(row -> ids.get(text(row, "memberId")) == 1).map(row -> {
            String name = text(row, "name"), id = text(row, "memberId");
            String username = names.get(MemberNames.key(name)) == 1 ? name : name + "#" + id;
            return new Member(id, name, username, text(row, "districtName"), text(row, "className"), false, false);
        }).toList();
    }

    private static String text(Map<String, Object> row, String key) { return Objects.toString(row.get(key), "").strip(); }

    public List<Member> members() {
        var changed = new HashSet<>(settings.changedViewerIds(library));
        var grants = new HashMap<String, String>();
        for (var row : settings.viewerGrants(library)) grants.put(text(row, "employeeId"), text(row, "grantValue"));
        return roster().stream().map(m -> {
            long id = Long.parseLong(m.employeeId());
            return new Member(m.employeeId(), m.name(), m.username(), m.district(), m.group(),
                    changed.contains(id), grantVersion(id, grants.get(m.employeeId())) != null);
        }).toList();
    }

    private Member member(long id) {
        return roster().stream().filter(m -> m.employeeId().equals(Long.toString(id))).findFirst().orElse(null);
    }

    private void lockMemberSettings(long id) {
        settings.lockViewerSetting(library);
        if (member(id) == null) throw ApiException.notFound("현재 명부에서 인도자를 확인할 수 없습니다.");
    }

    public void setMemberEnabled(long id, boolean enabled) {
        tx.run(() -> {
            lockMemberSettings(id);
            if ((grantVersion(id) != null) == enabled) return;
            String grant = enabled ? vault.sealText(UUID.randomUUID().toString(), aad() + ":GRANT:" + id) : "off";
            if (settings.saveViewerGrant(library, id, grant, AuditStamp.current()) < 1) throw unavailable();
        });
    }

    public void reset(long id) {
        tx.run(() -> {
            lockMemberSettings(id);
            save(id, "");
        });
    }

    private static boolean valid(String password) {
        return password != null && password.codePointCount(0, password.length()) >= 8;
    }

    public static boolean hasLogin(HttpServletRequest request) { return ticket(request) != null; }
    public static boolean hasSession(HttpServletRequest request) {
        var ticket = ticket(request);
        return ticket != null && !ticket.pending();
    }
    private static Ticket ticket(HttpServletRequest request) {
        var session = request.getSession(false);
        return session != null && session.getAttribute(KEY) instanceof Ticket t ? t : null;
    }

    SessionStatus login(HttpServletRequest request, String username, String password) {
        logout(request);
        String ip = request.getRemoteAddr();
        String key = username == null || username.length() > 160 ? "" : MemberNames.key(username);
        if (attempts.isLocked(ip, key) || !verifying.tryAcquire()) throw limited();
        try {
            var policy = current();
            if (policy.enabled() && valid(password) && !key.isEmpty()) {
                var matches = roster().stream().filter(m -> MemberNames.key(m.username()).equals(key)).toList();
                Member member = matches.size() == 1 ? matches.getFirst() : null;
                long id = member == null ? 0 : Long.parseLong(member.employeeId());
                UUID grant = member == null ? null : grantVersion(id);
                var personal = grant == null ? null : credential(id);
                String hash = personal == null || personal.initial() ? initialHash : personal.hash();
                if (encoder.matches(password, hash) && grant != null) {
                    attempts.recordSuccess(ip, key);
                    return install(request, policy, member, grant, personal);
                }
            }
            attempts.recordFailure(ip, key);
            throw new ApiException(HttpStatus.UNAUTHORIZED, "VIEWER_LOGIN_FAILED", "이름과 비밀번호를 확인해 주세요.");
        } finally {
            verifying.release();
        }
    }

    private SessionStatus install(HttpServletRequest request, Policy policy, Member member, UUID grant, Credential personal) {
        var session = request.getSession();
        request.changeSessionId();
        Instant now = clock.instant();
        var ticket = new Ticket(policy.revision(), Long.parseLong(member.employeeId()), grant, personal.revision(),
                personal.initial(), now, now, UUID.randomUUID());
        session.setAttribute(KEY, ticket);
        return new SessionStatus(true, !ticket.pending(), ticket.pending(), member.name(), ticket.key());
    }

    SessionStatus changePassword(HttpServletRequest request, String oldPassword, String password) {
        var policy = current();
        var verified = check(request, policy, false);
        if (verified == null) throw expired();
        if (!valid(password)) throw invalidPassword();
        String ip = request.getRemoteAddr(), key = MemberNames.key(verified.member().username());
        if (attempts.isLocked(ip, key) || !verifying.tryAcquire()) throw limited();
        try {
            var personal = verified.credential();
            if (!personal.initial() && (!valid(oldPassword) || !encoder.matches(oldPassword, personal.hash()))) {
                attempts.recordFailure(ip, key);
                throw ApiException.badRequest("VIEWER_CURRENT_PASSWORD", "현재 비밀번호가 올바르지 않습니다.");
            }
            if (password.equals(oldPassword) || encoder.matches(password, initialHash)) {
                throw ApiException.badRequest("VIEWER_REUSE", "초기 비밀번호 및 현재 비밀번호와 다른 비밀번호를 입력해 주세요.");
            }
            String hash = encoder.encode(password);
            var before = verified.ticket();
            var next = tx.execute(() -> {
                var locked = policy(settings.lockViewerSetting(library));
                if (!locked.enabled() || !locked.revision().equals(before.global())
                        || !stillGranted(before)
                        || !credential(before.employeeId()).revision().equals(before.revision())
                        || !before.equals(ticket(request))) throw expired();
                return save(before.employeeId(), hash);
            });
            attempts.recordSuccess(ip, key);
            return install(request, policy, verified.member(), before.grant(), next);
        } finally {
            verifying.release();
        }
    }

    SessionStatus status(HttpServletRequest request) {
        var policy = current();
        var verified = check(request, policy, false);
        if (verified == null) return new SessionStatus(policy.enabled(), false, false, null, null);
        var ticket = verified.ticket();
        return new SessionStatus(true, !ticket.pending(), ticket.pending(), verified.member().name(), ticket.key());
    }

    void logout(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session != null) synchronized (session) { session.removeAttribute(KEY); }
    }

    private Verified check(HttpServletRequest request, Policy policy, boolean touch) {
        var session = request.getSession(false);
        if (session == null) return null;
        synchronized (session) {
            var t = ticket(request);
            if (t == null) return null;
            // 같은 브라우저의 다른 탭에서 계정을 바꾸었다면 기존 탭이 새 계정으로 요청하지 않게 한다.
            String expected = request.getHeader("X-Viewer-Session");
            if (expected != null && !t.key().toString().equals(expected)) return null;
            Instant now = clock.instant();
            if (policy.enabled() && policy.revision().equals(t.global())
                    && now.isBefore(t.lastRead().plus(IDLE)) && now.isBefore(t.issuedAt().plus(MAX_AGE))
                    && stillGranted(t)) {
                var credential = credential(t.employeeId());
                if (credential.revision().equals(t.revision()) && credential.initial() == t.pending()) {
                    var member = member(t.employeeId());
                    if (member != null) {
                        if (touch) session.setAttribute(KEY, new Ticket(t.global(), t.employeeId(), t.grant(), t.revision(),
                                t.pending(), t.issuedAt(), now, t.key()));
                        return new Verified(t, member, credential);
                    }
                }
            }
            session.removeAttribute(KEY);
            return null;
        }
    }

    enum Read { LIST, DETAIL, COPY }

    long requireRead(HttpServletRequest request, Read operation) {
        var verified = check(request, current(), true);
        if (verified == null || verified.ticket().pending()) throw expired();
        long id = verified.ticket().employeeId();
        if (operation != Read.LIST) {
            synchronized (contactReads) {
                String ip = operation.name() + "|" + request.getRemoteAddr();
                String viewer = Long.toString(id);
                if (contactReads.isLocked(ip, viewer)) {
                    throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "VIEWER_CONTACT_LIMIT",
                            "연락처 요청이 많습니다. 잠시 후 다시 시도해 주세요.");
                }
                contactReads.recordFailure(ip, viewer);
            }
        }
        return id;
    }

    private static ApiException unavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "VIEWER_UNAVAILABLE", "열람 설정을 확인할 수 없습니다. 관리자에게 문의해 주세요.");
    }
    private static ApiException expired() {
        return new ApiException(HttpStatus.UNAUTHORIZED, "VIEWER_EXPIRED", "열람 시간이 만료되었거나 계정 설정이 변경되었습니다.");
    }
    private static ApiException invalidPassword() {
        return ApiException.badRequest("INVALID_VIEWER_PASSWORD", "비밀번호를 8자 이상 입력해 주세요.");
    }
    private static ApiException limited() {
        return new ApiException(HttpStatus.TOO_MANY_REQUESTS, "VIEWER_LOGIN_LIMIT", "접속 시도가 많습니다. 잠시 후 다시 시도해 주세요.");
    }
}
