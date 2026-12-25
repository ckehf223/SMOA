package com.smoa.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;

import com.smoa.support.ApiTestBase;

class EntryResourceTest extends ApiTestBase {
    @Test
    void loginNeedsOnlyBundledFilesAndNoWebFonts() throws Exception {
        var response = client().get("/login.html").andExpect(status().isOk()).andReturn().getResponse();
        String html = response.getContentAsString(StandardCharsets.UTF_8);
        assertThat(html).contains("login-form", "data-otp-required=")
                .doesNotContain("/assets/react/", "/assets/js/", "/assets/css/", "/assets/design/", "woff2");
        assertThat(response.getHeader(HttpHeaders.CACHE_CONTROL)).contains("no-store");
        verifyAssets(html, "entry");
    }

    @Test
    void onlyTheAnonymousRootFormCanBeReusedAcrossBrowserStarts() throws Exception {
        var response = mvc.perform(get("/")).andExpect(status().isOk()).andReturn().getResponse();
        assertThat(response.getHeader(HttpHeaders.CACHE_CONTROL))
                .contains("private", "max-age=604800", "must-revalidate").doesNotContain("public", "immutable");
        assertThat(String.join(",", response.getHeaders(HttpHeaders.VARY))).contains("Cookie", "Authorization");
        assertThat(response.getHeader(HttpHeaders.SET_COOKIE)).isNull();
        assertThat(response.getContentAsString(StandardCharsets.UTF_8)).contains("login-form")
                .doesNotContain("/assets/react/", "X-CSRF-TOKEN", "_csrf", "accountId", "credentialVersion");
        for (var request : java.util.List.of(get("/").header(HttpHeaders.COOKIE, "example=1"),
                get("/").header(HttpHeaders.AUTHORIZATION, "test"), get("/?passwordChanged=1"),
                get("/").session(new org.springframework.mock.web.MockHttpSession()), get("/login.html"))) {
            var result = mvc.perform(request).andExpect(status().isOk()).andReturn().getResponse();
            assertThat(result.getHeader(HttpHeaders.CACHE_CONTROL)).contains("no-store");
        }
    }

    @Test
    void authenticatedDocumentAndSessionStayPrivate() throws Exception {
        var user = loggedInAdmin();
        var response = user.get("/").andExpect(status().isOk()).andReturn().getResponse();
        assertThat(response.getHeader(HttpHeaders.CACHE_CONTROL)).contains("no-store");
        verifyAssets(response.getContentAsString(StandardCharsets.UTF_8), "react");
        assertThat(user.get("/api/auth/me").andExpect(status().isOk()).andReturn().getResponse()
                .getHeader(HttpHeaders.CACHE_CONTROL)).contains("no-store");
        client().get("/api/auth/me").andExpect(status().isUnauthorized());
    }

    private void verifyAssets(String html, String group) throws Exception {
        var paths = Pattern.compile("/assets/" + group + "/[\\w-]+-[\\w-]{8}\\.(?:css|js|svg)")
                .matcher(html).results().map(result -> result.group()).distinct().toList();
        assertThat(paths).anyMatch(path -> path.endsWith(".css")).anyMatch(path -> path.endsWith(".js"));
        for (String path : paths) {
            var response = client().get(path).andExpect(status().isOk()).andReturn().getResponse();
            assertThat(response.getHeader(HttpHeaders.CACHE_CONTROL)).as(path)
                    .contains("max-age=31536000", "public", "immutable").doesNotContain("no-store");
            if ("entry".equals(group) && path.endsWith(".css")) {
                assertThat(response.getContentAsString(StandardCharsets.UTF_8)).doesNotContain(".woff2", "@font-face");
            }
        }
    }
}
