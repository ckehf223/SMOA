package com.smoa.web;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.security.CurrentAccount;
import com.smoa.settings.SystemSettingsService;

@RestController
public class CalendarController {
    private final ObjectProvider<SystemSettingsService> settings;

    public CalendarController(ObjectProvider<SystemSettingsService> settings) {
        this.settings = settings;
    }

    public record Calendar(int weekStart) {}

    @GetMapping("/api/auth/calendar")
    public Calendar calendar() {
        var grant = CurrentAccount.require();
        var configured = settings.getIfAvailable();
        return new Calendar(configured == null ? 0 : configured.read(grant).weekStart());
    }
}
