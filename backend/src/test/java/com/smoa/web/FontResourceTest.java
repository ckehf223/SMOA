package com.smoa.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;

import com.smoa.support.ApiTestBase;

class FontResourceTest extends ApiTestBase {
    private static final String DIRECTORY = "/assets/fonts/pretendard-1.3.9/";

    @Test
    void anonymousFontRequestsGetOneYearOfImmutableCaching() throws Exception {
        for (String weight : List.of("Medium", "Bold")) {
            var response = mvc.perform(get(DIRECTORY + "Pretendard-" + weight + ".subset.woff2"))
                    .andExpect(status().isOk()).andReturn().getResponse();
            assertThat(response.getContentAsByteArray()).startsWith((byte) 'w', (byte) 'O', (byte) 'F', (byte) '2');
            assertThat(response.getHeader(HttpHeaders.CACHE_CONTROL))
                    .contains("max-age=31536000", "public", "immutable").doesNotContain("no-store");
        }
    }

    @Test
    void otherAssetsPagesAndProtectedApiKeepTheirCacheAndAccessRules() throws Exception {
        for (String url : List.of("/login.html", "/assets/smoa.svg", DIRECTORY + "LICENSE.txt", "/api/auth/me")) {
            var response = mvc.perform(get(url))
                    .andExpect(url.equals("/api/auth/me") ? status().isUnauthorized() : status().isOk())
                    .andReturn().getResponse();
            assertThat(response.getHeader(HttpHeaders.CACHE_CONTROL)).as(url)
                    .contains("no-store").doesNotContain("public", "immutable");
        }
    }
}
