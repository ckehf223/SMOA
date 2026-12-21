package com.smoa.callingsheet;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.common.ApiException;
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
    private static final URI ENDPOINT = URI.create("http://127.0.0.1:8787/internal/smoa/manpik");
    private final HttpClient client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
            .proxy(ProxySelector.of(null)).connectTimeout(Duration.ofSeconds(2)).build();

    private final Path keyFile;

    SamdongClient(@Value("${smoa.samdong.key-file:/etc/smoa-samdong/smoa.key}") Path keyFile) {
        this.keyFile = keyFile;
    }

    record Form(String districtNumber, String targetName, String category, String leader,
                String districtLeader, String meeting, String text) {
        @Override public String toString() { return "SamdongForm"; }
    }
    record Link(String code, long expiresAt) {
        @Override public String toString() { return "SamdongLink"; }
    }

    Link prepare(Form form) {
        try {
            var key = Files.readString(keyFile).strip();
            if (!key.matches("[0-9a-f]{64}")) throw unavailable();
            var request = HttpRequest.newBuilder(ENDPOINT).timeout(Duration.ofSeconds(5))
                    .header("Content-Type", "application/json").header("Authorization", "Bearer " + key)
                    .POST(HttpRequest.BodyPublishers.ofByteArray(JSON.writeValueAsBytes(form))).build();
            var response = client.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() != 200) throw unavailable();
            var link = JSON.readValue(response.body(), Link.class);
            if (link == null || link.code() == null || !link.code().matches("[A-Za-z0-9_-]{32}")
                    || link.expiresAt() <= System.currentTimeMillis()) throw unavailable();
            return link;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException e) {
            throw unavailable();
        }
    }

    private static ApiException unavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "SAMDONG_UNAVAILABLE",
                "삼동이에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요. 복사와 내려받기는 계속 사용할 수 있습니다.");
    }
}
