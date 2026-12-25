package com.smoa.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

class AccountStateFilterStaticTest {
    @Test
    void onlyKnownPublicBuildFilesAvoidAccountReload() {
        var filter = new AccountStateFilter(null, null, true);
        for (String path : List.of("/assets/react/index-A_bcd123.js", "/assets/entry/login-abcd1234.css",
                "/assets/entry/smoa-abcd1234.svg", "/assets/fonts/pretendard-1.3.9/Pretendard-Bold.subset.woff2")) {
            assertThat(filter.shouldNotFilter(new MockHttpServletRequest("GET", path))).as(path).isTrue();
            assertThat(filter.shouldNotFilter(new MockHttpServletRequest("POST", path))).as(path).isFalse();
        }
        for (String path : List.of("/", "/index.html", "/login.html", "/pages/dashboard.html",
                "/api/auth/me", "/api/programs/people/page", "/assets/react/index.js", "/assets/entry/login.html",
                "/assets/react/../../api/auth/me", "/assets/react/data-abcd1234.json", "/api/assets/react/index-abcd1234.js")) {
            assertThat(filter.shouldNotFilter(new MockHttpServletRequest("GET", path))).as(path).isFalse();
        }
    }
}
