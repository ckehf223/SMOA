package com.smoa.intake;

import java.io.IOException;
import java.time.Instant;
import org.springframework.beans.factory.annotation.Value;

import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.ObjectReader;
import com.smoa.common.ApiException;

import jakarta.servlet.http.HttpServletRequest;

@RestController
@Profile({"local", "prod"})
class YeobeakIntakeController {
    private static final int MAX_BODY_BYTES = 16 * 1024;

    private final ObjectReader reader;
    private final YeobeakIntakeService service;
    private final String integrationToken;

    YeobeakIntakeController(ObjectMapper json, YeobeakIntakeService service,
            @Value("${SMOA_APPLICATION_TOKEN:}") String integrationToken) {
        this.reader = json.readerFor(YeobeakIntakeRequest.class)
                .with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                .with(JsonParser.Feature.STRICT_DUPLICATE_DETECTION);
        this.service = service;
        this.integrationToken=integrationToken;
    }

    @PostMapping(path = YeobeakIntakeSecurity.PATH, consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Receipt> apply(HttpServletRequest request) {
        var received = service.accept(readRequest(request), request.getRemoteAddr());
        return ResponseEntity.status(received.created() ? HttpStatus.CREATED : HttpStatus.OK)
                .cacheControl(CacheControl.noStore())
                .body(new Receipt(received.applicationId()));
    }

    private YeobeakIntakeRequest readRequest(HttpServletRequest request) {
        if (request.getContentLengthLong() > MAX_BODY_BYTES) throw bodyTooLarge();
        try {
            byte[] body = request.getInputStream().readNBytes(MAX_BODY_BYTES + 1);
            if (body.length > MAX_BODY_BYTES) throw bodyTooLarge();
            String header=request.getHeader("Authorization");
            if(header!=null && header.startsWith(YeobeakBrowserDelivery.PREFIX)
                    && !YeobeakBrowserDelivery.verify(header,request.getHeader("Origin"),body,integrationToken,Instant.now()))
                throw new ApiException(HttpStatus.UNAUTHORIZED,"INVALID_DELIVERY_AUTHORIZATION",
                        "신청 전송 인증을 확인할 수 없습니다. 같은 내용으로 다시 전송해 주세요.");
            return reader.readValue(body);
        } catch (IOException error) {
            throw ApiException.badRequest("INVALID_APPLICATION", "접수 요청 형식이 올바르지 않습니다.");
        }
    }

    private static ApiException bodyTooLarge() {
        return new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "APPLICATION_TOO_LARGE", "접수 요청이 너무 큽니다.");
    }

    record Receipt(String applicationId) {
    }
}
