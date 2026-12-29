package com.smoa.intake;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.Semaphore;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.config.SmoaProperties;
import com.smoa.crypto.ContactCrypto.ContactCryptoException;
import com.smoa.crypto.ContactVault;
import com.smoa.security.LoginAttemptLimiter;
import com.smoa.settings.persistence.SystemSettingsMapper;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;

/** 신청서 전용 열람권. 로그인 계정이나 권한 패키지를 생성하지 않는다. */
@Service
@Profile({"local", "prod"})
public class ApplicationViewerAccess {
    private static final String KEY = ApplicationViewerAccess.class.getName();
    private static final Duration IDLE = Duration.ofMinutes(30);
    private static final Duration MAX_AGE = Duration.ofHours(8);

    public record Setting(boolean enabled) {}
    public record SessionStatus(boolean enabled, boolean active) {}
    private record Ticket(UUID revision, Instant issuedAt, Instant lastRead, UUID viewer) {
        @Override public String toString() { return "ViewerTicket[redacted]"; }
    }
    private record Credential(UUID revision, String hash) {
        @Override public String toString() { return "ViewerCredential[redacted]"; }
    }

    private final SystemSettingsMapper settings;
    private final String library;
    private final PasswordEncoder encoder;
    private final ContactVault vault;
    private final Clock clock;
    private final LoginAttemptLimiter attempts;
    private final LoginAttemptLimiter contactReads;
    private final Semaphore verifying = new Semaphore(4);

    @Autowired
    public ApplicationViewerAccess(SystemSettingsMapper settings, LibraryContext library, PasswordEncoder encoder,
            ContactVault vault, SmoaProperties props) {
        this(settings, library, encoder, vault, props, Clock.systemUTC());
    }

    ApplicationViewerAccess(SystemSettingsMapper settings, LibraryContext library, PasswordEncoder encoder,
            ContactVault vault, SmoaProperties props, Clock clock) {
        this.settings = settings;
        this.library = library.id();
        this.encoder = encoder;
        this.vault = vault;
        this.clock = clock;
        var policy = props.security();
        this.attempts = new LoginAttemptLimiter(policy.loginMaxFailures(), policy.loginWindow(),
                policy.loginLockout(), policy.loginTrackerMaxEntries(), clock);
        this.contactReads = new LoginAttemptLimiter(30, Duration.ofMinutes(10), Duration.ofMinutes(10),
                policy.loginTrackerMaxEntries(), clock);
    }

    private String aad() { return "SMOA:v1:" + library + ":APPLICATION_VIEWER_V1"; }

    private Credential current() {
        String stored = settings.selectViewerSetting(library);
        if (stored == null || stored.isBlank() || stored.equals("off")) return null;
        try {
            String[] parts = vault.openText(stored, aad()).split(":", 2);
            if (parts.length == 2 && parts[1].startsWith("$2")) {
                return new Credential(UUID.fromString(parts[0]), parts[1]);
            }
        } catch (ContactCryptoException | IllegalArgumentException ignored) {
            // 손상된 설정의 일부나 원문을 로그에 남기지 않는다.
        }
        throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "VIEWER_UNAVAILABLE",
                "공유 설정을 확인할 수 없습니다. 관리자에게 문의해 주세요.");
    }

    public Setting setting() { return new Setting(current() != null); }

    public Setting configure(Boolean enabled, String password) {
        if (enabled == null || (enabled && !valid(password))) {
            throw ApiException.badRequest("INVALID_VIEWER_PASSWORD",
                    "열람 비밀번호는 앞뒤 공백 없이 12자 이상, UTF-8 기준 72바이트 이내로 입력해 주세요.");
        }
        // 저장할 때마다 새 버전으로 교체한다. 저장되는 값은 단방향 해시와 버전을 함께 봉인한 값뿐이다.
        String value = enabled ? vault.sealText(UUID.randomUUID() + ":" + encoder.encode(password), aad()) : "off";
        settings.saveViewerSetting(library, value, AuditStamp.current());
        return new Setting(enabled);
    }

    private static boolean valid(String password) {
        return password != null && password.length() <= 72 && password.codePointCount(0, password.length()) >= 12
                && password.strip().equals(password) && password.chars().noneMatch(Character::isISOControl)
                && StandardCharsets.UTF_8.newEncoder().canEncode(password)
                && password.getBytes(StandardCharsets.UTF_8).length <= 72;
    }

    public static boolean hasSession(HttpServletRequest request) {
        var session = request.getSession(false);
        return session != null && session.getAttribute(KEY) instanceof Ticket;
    }

    SessionStatus login(HttpServletRequest request, String password) {
        String ip = request.getRemoteAddr();
        if (attempts.isLocked(ip, KEY) || !verifying.tryAcquire()) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "VIEWER_LOGIN_LIMIT",
                    "접속 시도가 많습니다. 잠시 후 다시 시도해 주세요.");
        }
        try {
            Credential credential = current();
            if (credential == null || !valid(password) || !encoder.matches(password, credential.hash())) {
                attempts.recordFailure(ip, KEY);
                throw new ApiException(HttpStatus.UNAUTHORIZED, "VIEWER_LOGIN_FAILED",
                        "공유 상태와 열람 비밀번호를 확인해 주세요.");
            }
            attempts.recordSuccess(ip, KEY);
            HttpSession session = request.getSession();
            request.changeSessionId();
            Instant now = clock.instant();
            session.setAttribute(KEY, new Ticket(credential.revision(), now, now, UUID.randomUUID()));
            return new SessionStatus(true, true);
        } finally {
            verifying.release();
        }
    }

    SessionStatus status(HttpServletRequest request) {
        Credential credential = current();
        return new SessionStatus(credential != null, check(request, credential, false) != null);
    }

    void logout(HttpServletRequest request) {
        var session = request.getSession(false);
        if (session != null) {
            synchronized (session) { session.removeAttribute(KEY); }
        }
    }

    // 세션 확인만으로 유휴 시간을 늘리지 않는다. 비밀번호 교체·중단 시 다음 조회부터 차단한다.
    private Ticket check(HttpServletRequest request, Credential current, boolean touch) {
        var session = request.getSession(false);
        if (session == null) return null;
        synchronized (session) {
            if (!(session.getAttribute(KEY) instanceof Ticket ticket)) return null;
            Instant now = clock.instant();
            if (current == null || !ticket.revision().equals(current.revision())
                    || !now.isBefore(ticket.lastRead().plus(IDLE)) || !now.isBefore(ticket.issuedAt().plus(MAX_AGE))) {
                session.removeAttribute(KEY);
                return null;
            }
            if (touch) session.setAttribute(KEY, new Ticket(ticket.revision(), ticket.issuedAt(), now, ticket.viewer()));
            return ticket;
        }
    }

    enum Read { LIST, DETAIL, COPY }

    void requireRead(HttpServletRequest request, Read operation) {
        Ticket ticket = check(request, current(), true);
        if (ticket == null) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "VIEWER_EXPIRED", "열람 시간이 만료되었거나 공유 설정이 변경되었습니다.");
        }
        if (operation != Read.LIST) {
            // 상세를 보고 다시 복사해도 복사 한도가 두 번 차감되지 않도록 동작별로 제한한다.
            synchronized (contactReads) {
                String ip = operation.name() + "|" + request.getRemoteAddr();
                String viewer = ticket.viewer().toString();
                if (contactReads.isLocked(ip, viewer)) {
                    throw new ApiException(HttpStatus.TOO_MANY_REQUESTS,
                            operation == Read.COPY ? "VIEWER_COPY_LIMIT" : "VIEWER_DETAIL_LIMIT",
                            "연락처 요청이 많습니다. 잠시 후 다시 시도해 주세요.");
                }
                contactReads.recordFailure(ip, viewer);
            }
        }
    }
}
