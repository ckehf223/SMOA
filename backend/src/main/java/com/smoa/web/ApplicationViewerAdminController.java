package com.smoa.web;

import java.util.List;

import org.springframework.context.annotation.Profile;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.intake.ApplicationViewerAccess;

@RestController
@Profile({"local", "prod"})
@RequestMapping("/api/admin/application-viewer")
public class ApplicationViewerAdminController {
    private final ApplicationViewerAccess access;

    public ApplicationViewerAdminController(ApplicationViewerAccess access) {
        this.access = access;
    }

    public record Change(Boolean enabled, String password) {
        @Override public String toString() { return "Change[redacted]"; }
    }
    public record Reset(long employeeId) {}

    @GetMapping("/members")
    List<ApplicationViewerAccess.Member> members() {
        AdminGuard.superAdmin();
        return access.members();
    }

    @PutMapping(value = "/reset", consumes = MediaType.APPLICATION_JSON_VALUE)
    void reset(@RequestBody Reset input) {
        AdminGuard.superAdmin();
        access.reset(input.employeeId());
    }

    @GetMapping
    ApplicationViewerAccess.Setting read() {
        AdminGuard.superAdmin();
        return access.setting();
    }

    @PutMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    ApplicationViewerAccess.Setting save(@RequestBody Change input) {
        AdminGuard.superAdmin();
        return access.configure(input.enabled(), input.password());
    }
}
