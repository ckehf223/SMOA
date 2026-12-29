package com.smoa.web;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.otp.OtpService;
import com.smoa.security.AccountAuthentication;

import jakarta.servlet.http.HttpServletRequest;

@RestController
public class HomeController {
    private final Resource loginPage;
    private final Resource shell = new ClassPathResource("static/index.html");
    private final Resource applications = new ClassPathResource("static/applications.html");

    public HomeController(OtpService otp) throws IOException {
        // 공개 정책의 required 값만 넣는다. 계정별 정보와 CSRF 토큰은 이 문서에 포함하지 않는다.
        String login = new ClassPathResource("static/login.html").getContentAsString(StandardCharsets.UTF_8);
        String html = login.replace("data-otp-required=\"auto\"", "data-otp-required=\"" + otp.required() + "\"");
        loginPage = new ByteArrayResource(html.getBytes(StandardCharsets.UTF_8));
    }

    @GetMapping(value = "/", produces = MediaType.TEXT_HTML_VALUE)
    ResponseEntity<Resource> home(HttpServletRequest request) {
        if (request.getUserPrincipal() instanceof AccountAuthentication) return page(shell);
        // 주소창으로 재방문할 때만 공개 양식을 브라우저에서 바로 열 수 있게 한다.
        // 쿠키·인증 정보·쿼리가 있는 응답과 별도 로그인 문서는 보관하지 않는다.
        if (request.getHeader(HttpHeaders.COOKIE) != null || request.getHeader(HttpHeaders.AUTHORIZATION) != null
                || request.getQueryString() != null || request.getSession(false) != null) {
            return page(loginPage);
        }
        return ResponseEntity.ok()
                .contentType(MediaType.TEXT_HTML)
                .varyBy(HttpHeaders.COOKIE, HttpHeaders.AUTHORIZATION)
                .cacheControl(CacheControl.maxAge(Duration.ofDays(7)).cachePrivate().mustRevalidate())
                .body(loginPage);
    }

    @GetMapping(value = "/login.html", produces = MediaType.TEXT_HTML_VALUE)
    ResponseEntity<Resource> login() {
        return page(loginPage);
    }

    @GetMapping(value = "/applications", produces = MediaType.TEXT_HTML_VALUE)
    ResponseEntity<Resource> applications() {
        return page(applications);
    }

    @GetMapping({"/applications.html", "/applications/"})
    ResponseEntity<Void> legacyApplications() {
        return ResponseEntity.status(HttpStatus.PERMANENT_REDIRECT)
                .header(HttpHeaders.LOCATION, "/applications")
                .cacheControl(CacheControl.noStore()).build();
    }

    private static ResponseEntity<Resource> page(Resource content) {
        return ResponseEntity.ok()
                .contentType(MediaType.TEXT_HTML)
                .varyBy(HttpHeaders.COOKIE, HttpHeaders.AUTHORIZATION)
                .cacheControl(CacheControl.noStore())
                .body(content);
    }
}
