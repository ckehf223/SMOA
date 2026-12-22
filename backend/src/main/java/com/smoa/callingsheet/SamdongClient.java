package com.smoa.callingsheet;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Map;
import java.util.LinkedHashMap;
import org.springframework.beans.factory.ObjectProvider;
import java.io.IOException;
import java.net.ProxySelector;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/** Same-host delivery. Neither a Telegram token nor a destination is accepted from the browser. */
@Component
class SamdongClient {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final URI ENDPOINT = URI.create("http://127.0.0.1:8787/internal/smoa/v2");
    private final HttpClient client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
            .proxy(ProxySelector.of(null)).connectTimeout(Duration.ofSeconds(2)).build();

    private final Path keyFile;
    private final String library;

    SamdongClient(@Value("${smoa.samdong.key-file:/etc/smoa-samdong/smoa.key}") Path keyFile, ObjectProvider<LibraryContext> library) {
        this.keyFile = keyFile;
        var context = library.getIfAvailable();
        this.library = context == null ? "memory" : context.id();
    }

    record Form(String districtNumber, String targetName, String category, String leader,
                String districtLeader, String meeting, String text, Recruitment recruitment) {
        @Override public String toString() { return "SamdongForm"; }
    }
    record Recruitment(String sex, String age, String last4, String school, String residence, String tool,
                       String place, String interest, String personality, String style) {
        @Override public String toString() { return "SamdongRecruitment"; }
    }

    // Use an opaque, stable ID scoped to the current library and signed-in account.
    static String identity(String library, String accountId) {
        try {
            byte[] source = (library + "\0" + accountId).getBytes(StandardCharsets.UTF_8);
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(source));
        } catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    JsonNode account(String accountId, String action, String version, String confirm) {
        Map<String,Object> data = new LinkedHashMap<>();
        data.put("action", action);
        data.put("version", version);
        data.put("confirm", confirm);
        return exchange(accountId, data);
    }

    Map<String,Boolean> send(String accountId, String version, String requestId, Form form) {
        if (version == null || !version.matches("[A-Za-z0-9_-]{32}") || requestId == null
                || !requestId.matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"))
            throw ApiException.badRequest("SAMDONG_LINK", "삼동이 연결을 다시 확인해 주세요.");
        var input = new LinkedHashMap<String,Object>();
        input.put("action", "send");
        input.put("form", form);
        input.put("version", version);
        input.put("requestId", requestId);
        if (!exchange(accountId,input).path("delivered").asBoolean()) throw unavailable();
        return Map.of("delivered",true);
    }

    private JsonNode exchange(String accountId, Map<String,Object> data) {
        data.put("account", identity(library, accountId));
        try {
            var key = Files.readString(keyFile).strip();
            if (!key.matches("[0-9a-f]{64}")) throw unavailable();
            var request = HttpRequest.newBuilder(ENDPOINT).timeout(Duration.ofSeconds(18))
                    .header("Content-Type", "application/json").header("Authorization", "Bearer " + key)
                    .POST(HttpRequest.BodyPublishers.ofByteArray(JSON.writeValueAsBytes(data))).build();
            var response = client.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() == 409)
                throw ApiException.conflict("SAMDONG_LINK", "연결이 바뀌었거나 만료됐습니다. 삼동이 계정을 다시 확인해 주세요.");
            if (response.statusCode() == 422)
                throw ApiException.conflict("SAMDONG_IN_USE", "다른 SMOA 계정에 연결된 텔레그램입니다. 기존 연결을 먼저 해제해 주세요.");
            if (response.statusCode() == 502)
                throw ApiException.conflict("SAMDONG_SEND", "삼동이로 전송하지 못했습니다. 연동한 계정과 봇 차단 여부를 확인해 주세요.");
            if (response.statusCode() != 200) throw unavailable();
            var result = JSON.readTree(response.body());
            if (result == null || !result.isObject()) throw unavailable();
            return result;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException e) {
            throw unavailable();
        }
    }

    private static ApiException unavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "SAMDONG_UNAVAILABLE",
                "삼동이에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    }
}
