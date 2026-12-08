package com.smoa.web;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.logout.CookieClearingLogoutHandler;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.account.PasswordChangeService;
import com.smoa.security.CurrentAccount;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

@RestController
public class PasswordChangeController {
    private final PasswordChangeService passwords;
    private final String sessionCookieName;

    public PasswordChangeController(PasswordChangeService passwords,
            @Value("${server.servlet.session.cookie.name:JSESSIONID}") String sessionCookieName) {
        this.passwords = passwords;
        this.sessionCookieName = sessionCookieName;
    }

    public record ChangeRequest(@NotBlank @Size(max = 128) String currentPassword,
            @NotBlank @Size(max = 128) String newPassword, @NotBlank @Size(max = 128) String confirmPassword) {
        @Override public String toString() { return "ChangeRequest[credentials=redacted]"; }
    }

    @PostMapping("/api/auth/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void change(@Valid @RequestBody ChangeRequest body, HttpServletRequest request, HttpServletResponse response) {
        passwords.change(CurrentAccount.require(), body.currentPassword(), body.newPassword(), body.confirmPassword(), request.getRemoteAddr());
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        new CookieClearingLogoutHandler(sessionCookieName).logout(request, response, authentication);
        new SecurityContextLogoutHandler().logout(request, response, authentication);
    }
}
