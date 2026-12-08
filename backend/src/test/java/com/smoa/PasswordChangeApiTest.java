package com.smoa;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import com.smoa.account.Account;
import com.smoa.account.AccountAdminService;
import com.smoa.support.ApiTestBase;
import com.smoa.support.TestClient;

class PasswordChangeApiTest extends ApiTestBase {
    private static final String TEMP = AccountAdminService.INITIAL_PASSWORD;
    private static final String NEXT = "New-" + UUID.randomUUID() + "1!";

    private Account target() {
        return createAccount(createPackage("password-flow", perms("people", ro()), org("R1", "D1")));
    }

    private TestClient reset(Account target) throws Exception {
        loggedInAdmin().put("/api/admin/accounts/" + target.id() + "/password", Map.of()).andExpect(status().isNoContent());
        return client().loginOk(target.username(), TEMP);
    }

    private Map<String, String> change(String current, String next, String confirmation) {
        return Map.of("currentPassword", current, "newPassword", next, "confirmPassword", confirmation);
    }

    @Test
    void 초기화_계정은_변경전_업무와_관리API_및_페이지를_사용할수없다() throws Exception {
        Account target = target();
        TestClient user = reset(target);
        user.get("/api/auth/me").andExpect(status().isOk())
                .andExpect(jsonPath("$.passwordChangeRequired").value(true))
                .andExpect(jsonPath("$.menus").isEmpty()).andExpect(jsonPath("$.permissions").isEmpty());
        for (String path : new String[]{"/api/programs/people/options", "/api/admin/accounts", "/api/auth/otp"}) {
            user.get(path).andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("PASSWORD_CHANGE_REQUIRED"));
        }
        user.get("/index.html").andExpect(status().isFound()).andExpect(redirectedUrl("/password.html"));
        user.get("/pages/people.html").andExpect(status().isFound()).andExpect(redirectedUrl("/password.html"));
        user.get("/password.html").andExpect(status().isOk());
        user.get("/assets/js/password.js").andExpect(status().isOk());
        user.get("/api/auth/csrf").andExpect(status().isOk());
        user.postWithoutCsrf("/api/auth/password", change(TEMP, NEXT, NEXT)).andExpect(status().isForbidden());
        assertThat(accounts.findById(target.id()).orElseThrow().passwordChangeRequired()).isTrue();
        user.logout().andExpect(status().isOk());
        user.get("/api/auth/me").andExpect(status().isUnauthorized());
    }

    @Test
    void 새암호_저장후_모든세션종료_초기암호거부_새암호로재로그인한다() throws Exception {
        Account target = target();
        TestClient old = loggedIn(target);
        TestClient user = reset(target);
        old.get("/api/auth/me").andExpect(status().isUnauthorized());
        TestClient another = client().loginOk(target.username(), TEMP);
        user.post("/api/auth/password", change(TEMP, NEXT, NEXT)).andExpect(status().isNoContent())
                .andExpect(cookie().maxAge("SMOASESSION", 0));
        user.get("/api/auth/me").andExpect(status().isUnauthorized());
        another.get("/api/auth/me").andExpect(status().isUnauthorized());
        client().login(target.username(), TEMP).andExpect(status().isUnauthorized());
        TestClient changed = client().loginOk(target.username(), NEXT);
        changed.get("/api/auth/me").andExpect(status().isOk()).andExpect(jsonPath("$.passwordChangeRequired").value(false));
        changed.get("/api/programs/people/options").andExpect(status().isOk());
        assertThat(accounts.findById(target.id()).orElseThrow().credentialVersion()).isEqualTo(3);
        loggedInAdmin().put("/api/admin/accounts/" + target.id() + "/password", Map.of()).andExpect(status().isNoContent());
        changed.get("/api/auth/me").andExpect(status().isUnauthorized());
        client().loginOk(target.username(), TEMP).get("/api/auth/me")
                .andExpect(jsonPath("$.passwordChangeRequired").value(true));
    }

    @Test
    void 현재암호_복잡도_확인불일치_동일암호_임시암호재사용은_저장되지않는다() throws Exception {
        Account target = target();
        TestClient user = reset(target);
        user.post("/api/auth/password", change("incorrect", NEXT, NEXT)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("CURRENT_PASSWORD_INVALID"));
        user.post("/api/auth/password", change(TEMP, "weak", "weak")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("WEAK_PASSWORD"));
        user.post("/api/auth/password", change(TEMP, NEXT, "different")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("PASSWORD_CONFIRMATION_MISMATCH"));
        user.post("/api/auth/password", change(TEMP, TEMP, TEMP)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("TEMPORARY_PASSWORD_NOT_ALLOWED"));
        String includesId = target.username() + "Next1!";
        user.post("/api/auth/password", change(TEMP, includesId, includesId)).andExpect(status().isBadRequest());
        Account stored = accounts.findById(target.id()).orElseThrow();
        assertThat(stored.passwordChangeRequired()).isTrue();
        assertThat(stored.credentialVersion()).isEqualTo(2);
        assertThat(encoder.matches(TEMP, stored.passwordHash())).isTrue();
    }

    @Test
    void 기존계정은_강제변경없이_이용하고_본인암호를_직접변경할수있다() throws Exception {
        Account target = target();
        Account other = target();
        TestClient user = loggedIn(target);
        user.get("/api/auth/me").andExpect(jsonPath("$.passwordChangeRequired").value(false));
        user.get("/api/programs/people/options").andExpect(status().isOk());
        user.post("/api/auth/password", change(PASSWORD, PASSWORD, PASSWORD)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("PASSWORD_UNCHANGED"));
        Map<String, String> forged = new LinkedHashMap<>(change(PASSWORD, NEXT, NEXT));
        forged.put("accountId", other.id());
        user.post("/api/auth/password", forged).andExpect(status().isBadRequest());
        user.put("/api/admin/accounts/" + other.id() + "/password", Map.of()).andExpect(status().isForbidden());
        user.post("/api/auth/password", change(PASSWORD, NEXT, NEXT)).andExpect(status().isNoContent());
        client().login(target.username(), PASSWORD).andExpect(status().isUnauthorized());
        client().loginOk(target.username(), NEXT).get("/api/auth/me").andExpect(status().isOk());
        assertThat(encoder.matches(PASSWORD, accounts.findById(other.id()).orElseThrow().passwordHash())).isTrue();
    }

    @Test
    void 관리자신규계정은_암호입력없이_발급하고_변경을요구한다() throws Exception {
        TestClient admin = loggedInAdmin();
        String username = "new" + UUID.randomUUID().toString().substring(0, 8);
        admin.post("/api/admin/accounts", Map.of("username", username, "displayName", "가상 신규", "packageId", systemPackage().packageId()))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.passwordChangeRequired").value(true));
        TestClient user = client().loginOk(username, TEMP);
        user.get("/api/auth/me").andExpect(jsonPath("$.admin").value(false));
        user.get("/api/admin/accounts").andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("PASSWORD_CHANGE_REQUIRED"));
    }

    @Test
    void 현재암호_반복실패는_제한하고_변경요구는_유지한다() throws Exception {
        Account target = target();
        TestClient user = reset(target);
        for (int i = 0; i < 5; i++) user.post("/api/auth/password", change("incorrect", NEXT, NEXT)).andExpect(status().isBadRequest());
        user.post("/api/auth/password", change(TEMP, NEXT, NEXT)).andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("PASSWORD_CHANGE_LOCKED"));
        assertThat(accounts.findById(target.id()).orElseThrow().passwordChangeRequired()).isTrue();
    }

    @Test
    void 비로그인은_변경할수없고_변경페이지는_로그인으로이동한다() throws Exception {
        TestClient anon = client();
        anon.refreshCsrf();
        anon.post("/api/auth/password", change(TEMP, NEXT, NEXT)).andExpect(status().isUnauthorized());
        anon.perform(MockMvcRequestBuilders.get("/password.html").accept("text/html")).andExpect(status().isFound())
                .andExpect(redirectedUrl("/login.html"));
    }
}
