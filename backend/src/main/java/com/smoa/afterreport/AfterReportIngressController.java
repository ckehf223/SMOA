package com.smoa.afterreport;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.common.ApiException;

import jakarta.servlet.http.HttpServletRequest;

@RestController
@Profile({"local", "prod"})
public class AfterReportIngressController {
    static final String PATH = "/api/integrations/after-report/submissions";
    private static final int MAX_BODY_BYTES = 16_384;
    private final byte[] token;
    private final ObjectMapper json;
    private final AfterReportIngressService service;

    public AfterReportIngressController(@Value("${SMOA_AFTER_REPORT_TOKEN:}") String token,
            ObjectMapper json, AfterReportIngressService service) {
        this.token = token.getBytes(StandardCharsets.UTF_8);
        this.json = json;
        this.service = service;
    }

    @PostMapping(path = PATH, consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<AfterReportIngressService.Receipt> submit(HttpServletRequest request) {
        if (token.length == 0) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "AFTER_REPORT_NOT_CONFIGURED", "사후 접수가 연결되지 않았습니다.");
        }
        String authorization = request.getHeader(HttpHeaders.AUTHORIZATION);
        if (authorization == null || !authorization.startsWith("Bearer ") || !MessageDigest.isEqual(token,
                authorization.substring(7).getBytes(StandardCharsets.UTF_8))) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "AFTER_REPORT_AUTH_REQUIRED", "사후 접수 인증이 필요합니다.");
        }
        AfterReportIngressService.Input input;
        try {
            byte[] body = request.getInputStream().readNBytes(MAX_BODY_BYTES + 1);
            if (body.length > MAX_BODY_BYTES) {
                throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "AFTER_REPORT_TOO_LARGE", "사후 제출 내용이 너무 깁니다.");
            }
            input = json.readValue(body, AfterReportIngressService.Input.class);
        } catch (IOException e) {
            throw AfterReportIngressService.invalid();
        }
        var receipt = service.save(input);
        return ResponseEntity.status(receipt.replay() ? HttpStatus.OK : HttpStatus.CREATED)
                .header(HttpHeaders.CACHE_CONTROL, "no-store").body(receipt);
    }

    @Configuration
    @Profile({"local", "prod"})
    static class IngressSecurity {
        @Bean
        @Order(2)
        SecurityFilterChain afterReportIngressSecurity(HttpSecurity http) throws Exception {
            return http.securityMatcher(PATH)
                    .csrf(AbstractHttpConfigurer::disable)
                    .cors(AbstractHttpConfigurer::disable)
                    .formLogin(AbstractHttpConfigurer::disable)
                    .httpBasic(AbstractHttpConfigurer::disable)
                    .logout(AbstractHttpConfigurer::disable)
                    .requestCache(AbstractHttpConfigurer::disable)
                    .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                    .authorizeHttpRequests(auth -> auth.requestMatchers(HttpMethod.POST, PATH).permitAll().anyRequest().denyAll())
                    .build();
        }
    }
}
