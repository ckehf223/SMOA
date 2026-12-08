package com.smoa.account;

import java.util.Objects;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import com.smoa.access.AccessGrant;
import com.smoa.common.ApiException;
import com.smoa.permission.AdminMutationLock;
import com.smoa.security.LoginAttemptLimiter;

@Service
public class PasswordChangeService {
    private static final Logger log = LoggerFactory.getLogger(PasswordChangeService.class);
    private final AccountRepository accounts;
    private final PasswordEncoder encoder;
    private final AdminMutationLock lock;
    private final LoginAttemptLimiter limiter;

    public PasswordChangeService(AccountRepository accounts, PasswordEncoder encoder, AdminMutationLock lock,
            LoginAttemptLimiter limiter) {
        this.accounts = accounts;
        this.encoder = encoder;
        this.lock = lock;
        this.limiter = limiter;
    }

    public void change(AccessGrant actor, String currentPassword, String newPassword, String confirmation, String remoteIp) {
        if (actor == null || !actor.account().active()) throw ApiException.forbidden("FORBIDDEN", "로그인이 필요합니다.");
        String ip = Objects.toString(remoteIp, "unknown");
        String attemptKey = "password-change:" + actor.account().usernameKey();
        if (limiter.isLocked(ip, attemptKey))
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "PASSWORD_CHANGE_LOCKED", "비밀번호 확인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.");
        if (currentPassword == null || currentPassword.isBlank() || currentPassword.length() > 128)
            throw ApiException.badRequest("CURRENT_PASSWORD_REQUIRED", "현재 비밀번호를 입력해 주세요.");
        if (!Objects.equals(newPassword, confirmation))
            throw ApiException.badRequest("PASSWORD_CONFIRMATION_MISMATCH", "새 비밀번호와 확인 입력이 일치하지 않습니다.");
        PasswordPolicy.validatePassword(actor.account().username(), newPassword);
        if (AccountAdminService.INITIAL_PASSWORD.equals(newPassword))
            throw ApiException.badRequest("TEMPORARY_PASSWORD_NOT_ALLOWED", "초기 비밀번호는 새 비밀번호로 사용할 수 없습니다.");
        lock.run(() -> {
            Account fresh = accounts.findById(actor.accountId()).filter(Account::active)
                    .orElseThrow(() -> ApiException.forbidden("FORBIDDEN", "다시 로그인해 주세요."));
            if (fresh.credentialVersion() != actor.account().credentialVersion())
                throw ApiException.conflict("CREDENTIALS_CHANGED", "비밀번호가 변경되었습니다. 다시 로그인해 주세요.");
            if (!encoder.matches(currentPassword, fresh.passwordHash())) {
                limiter.recordFailure(ip, attemptKey);
                throw ApiException.badRequest("CURRENT_PASSWORD_INVALID", "현재 비밀번호가 올바르지 않습니다.");
            }
            if (encoder.matches(newPassword, fresh.passwordHash()))
                throw ApiException.badRequest("PASSWORD_UNCHANGED", "현재 비밀번호와 다른 비밀번호를 입력해 주세요.");
            accounts.update(fresh.withPassword(encoder.encode(newPassword)));
            limiter.recordSuccess(ip, attemptKey);
            log.info("본인 비밀번호 변경 account={}", fresh.id());
            return null;
        });
    }
}
