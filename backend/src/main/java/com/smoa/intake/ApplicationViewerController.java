package com.smoa.intake;

import java.util.Map;

import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import jakarta.servlet.http.HttpServletRequest;

/** 검색어와 신청 번호가 주소나 접속 로그에 남지 않도록 조회도 CSRF 검증을 거치는 POST로 받는다. */
@RestController
@Profile({"local", "prod"})
@RequestMapping("/api/application-viewer")
public class ApplicationViewerController {
    private final ApplicationViewerAccess access;
    private final YeobeakApplicationService applications;

    public ApplicationViewerController(ApplicationViewerAccess access, YeobeakApplicationService applications) {
        this.access = access;
        this.applications = applications;
    }

    record Login(String username, String password) {
        @Override public String toString() { return "Login[redacted]"; }
    }
    record PasswordChange(String currentPassword, String newPassword) {
        @Override public String toString() { return "PasswordChange[redacted]"; }
    }
    record Selection(String applicationId) {}

    @GetMapping("/session")
    ApplicationViewerAccess.SessionStatus status(HttpServletRequest request) {
        return access.status(request);
    }

    @PostMapping(value = "/login", consumes = MediaType.APPLICATION_JSON_VALUE)
    ApplicationViewerAccess.SessionStatus login(HttpServletRequest request, @RequestBody Login login) {
        return access.login(request, login.username(), login.password());
    }

    @PostMapping(value = "/password", consumes = MediaType.APPLICATION_JSON_VALUE)
    ApplicationViewerAccess.SessionStatus password(HttpServletRequest request, @RequestBody PasswordChange change) {
        return access.changePassword(request, change.currentPassword(), change.newPassword());
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void logout(HttpServletRequest request) {
        access.logout(request);
    }

    @PostMapping(value = "/page", consumes = MediaType.APPLICATION_JSON_VALUE)
    YeobeakApplicationService.ViewerPage page(HttpServletRequest request, @RequestBody Map<String,String> filters) {
        return applications.viewerPage(access.requireRead(request, ApplicationViewerAccess.Read.LIST), filters);
    }

    @PostMapping(value = "/detail", consumes = MediaType.APPLICATION_JSON_VALUE)
    YeobeakApplicationService.ViewerDetail detail(HttpServletRequest request, @RequestBody Selection selection) {
        return applications.viewerDetail(access.requireRead(request, ApplicationViewerAccess.Read.DETAIL), selection.applicationId());
    }

    @PostMapping(value = "/copy", consumes = MediaType.APPLICATION_JSON_VALUE)
    YeobeakApplicationService.ViewerPhone copy(HttpServletRequest request, @RequestBody Selection selection) {
        return applications.viewerPhone(access.requireRead(request, ApplicationViewerAccess.Read.COPY), selection.applicationId());
    }
}
