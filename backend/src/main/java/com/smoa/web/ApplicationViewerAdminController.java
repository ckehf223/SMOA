package com.smoa.web;

import java.util.List;
import java.util.Map;

import org.springframework.context.annotation.Profile;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.common.ApiException;
import com.smoa.intake.ApplicationViewerAccess;

@RestController
@Profile({"local", "prod"})
@RequestMapping("/api/admin/application-viewer")
public class ApplicationViewerAdminController {
    private final ApplicationViewerAccess access;

    public ApplicationViewerAdminController(ApplicationViewerAccess access) {
        this.access = access;
    }

    public record Reset(long employeeId) {}

    @GetMapping("/members")
    List<ApplicationViewerAccess.Member> members() {
        AdminGuard.superAdmin();
        return access.members();
    }

    @PutMapping(value = "/members/{employeeId}", consumes = MediaType.APPLICATION_JSON_VALUE)
    void share(@PathVariable long employeeId, @RequestBody Map<String, Object> input) {
        AdminGuard.superAdmin();
        access.setMemberEnabled(employeeId, enabled(input));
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
    ApplicationViewerAccess.Setting save(@RequestBody Map<String, Object> input) {
        AdminGuard.superAdmin();
        return access.configure(enabled(input));
    }

    private static boolean enabled(Map<String, Object> input) {
        if (input.size() != 1 || !(input.get("enabled") instanceof Boolean enabled)) {
            throw ApiException.badRequest("INVALID_VIEWER_SETTING", "신청서 공유 여부만 설정할 수 있습니다.");
        }
        return enabled;
    }
}
