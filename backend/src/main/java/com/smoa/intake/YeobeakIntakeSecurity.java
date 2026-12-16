package com.smoa.intake;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Collections;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.common.ApiError;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

@Configuration(proxyBeanMethods = false)
@Profile({"local", "prod"})
class YeobeakIntakeSecurity {
    static final String PATH = "/api/integrations/yeobeak/applications";

    @Bean
    @Order(1)
    SecurityFilterChain yeobeakIntakeFilterChain(HttpSecurity http, ObjectMapper json,
            @Value("${SMOA_APPLICATION_TOKEN:}") String token) throws Exception {
        var cors=new CorsConfiguration();
        cors.setAllowedOrigins(YeobeakBrowserDelivery.ORIGINS);
        cors.setAllowedMethods(java.util.List.of("POST","OPTIONS"));
        cors.setAllowedHeaders(java.util.List.of("Authorization","Content-Type"));
        cors.setAllowCredentials(false);
        cors.setMaxAge(600L);
        var source=new UrlBasedCorsConfigurationSource();source.registerCorsConfiguration(PATH,cors);
        http.securityMatcher(request -> (HttpMethod.POST.matches(request.getMethod()) || HttpMethod.OPTIONS.matches(request.getMethod()))
                        && (request.getContextPath() + PATH).equals(request.getRequestURI()))
                .cors(config -> config.configurationSource(source))
                .csrf(AbstractHttpConfigurer::disable)
                .httpBasic(AbstractHttpConfigurer::disable)
                .requestCache(AbstractHttpConfigurer::disable)
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .exceptionHandling(errors -> errors.authenticationEntryPoint((request, response, error) -> {
                    response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                    response.setHeader(HttpHeaders.WWW_AUTHENTICATE, "Bearer");
                    response.setContentType(MediaType.APPLICATION_JSON_VALUE);
                    response.setCharacterEncoding(StandardCharsets.UTF_8.name());
                    json.writeValue(response.getOutputStream(),
                            ApiError.of("UNAUTHENTICATED", "접수 연동 인증이 필요합니다."));
                }))
                .authorizeHttpRequests(auth -> auth.anyRequest().access((authentication, context) ->
                        new AuthorizationDecision(authorized(context.getRequest(), token))));
        return http.build();
    }

    static boolean authorized(HttpServletRequest request, String token) {
        if (token.isBlank()) return false;
        var headers = Collections.list(request.getHeaders(HttpHeaders.AUTHORIZATION));
        if (headers.size() != 1) return false;
        String header = headers.getFirst();
        // Signature and body validation happens before deserialization in the controller.
        if(YeobeakBrowserDelivery.candidate(header,request.getHeader(HttpHeaders.ORIGIN)))return true;
        return header.regionMatches(true, 0, "Bearer ", 0, 7)
                && MessageDigest.isEqual(token.getBytes(StandardCharsets.UTF_8),
                        header.substring(7).getBytes(StandardCharsets.UTF_8));
    }
}
