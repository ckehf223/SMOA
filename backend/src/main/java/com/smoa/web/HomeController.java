package com.smoa.web;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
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

    public HomeController(OtpService otp) throws IOException {
        // 공개 정책의 required 값만 넣는다. 계정별 정보와 CSRF 토큰은 이 문서에 포함하지 않는다.
        String login = new ClassPathResource("static/login.html").getContentAsString(StandardCharsets.UTF_8);
        String html = login.replace("data-otp-required=\"auto\"", "data-otp-required=\"" + otp.required() + "\"");
        loginPage = new ByteArrayResource(html.getBytes(StandardCharsets.UTF_8));
    }

    @GetMapping(value = "/", produces = MediaType.TEXT_HTML_VALUE)
    ResponseEntity<Resource> home(HttpServletRequest request) {
        return page(request.getUserPrincipal() instanceof AccountAuthentication ? shell : loginPage);
    }

    @GetMapping(value = "/login.html", produces = MediaType.TEXT_HTML_VALUE)
    ResponseEntity<Resource> login() {
        return page(loginPage);
    }

    private static ResponseEntity<Resource> page(Resource content) {
        return ResponseEntity.ok()
                .contentType(MediaType.TEXT_HTML)
                .cacheControl(CacheControl.noStore())
                .body(content);
    }
}
