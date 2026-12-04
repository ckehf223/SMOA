package com.smoa;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import org.junit.jupiter.api.Test;
import com.smoa.support.ApiTestBase;
import java.util.Map;

class AccountDeletionApiTest extends ApiTestBase {
    @Test void deletingAnAccountRevokesItsSessionAndFreesItsPackage() throws Exception {
        var admin=loggedInAdmin();
        var pkg=createPackage("가상 삭제 패키지",perms("people",ro()),org("R1","D1"));
        var user=createAccount(pkg); var session=loggedIn(user);
        session.get("/api/auth/me").andExpect(status().isOk());
        admin.delete("/api/admin/packages/"+pkg.packageId()).andExpect(status().isConflict());
        admin.delete("/api/admin/accounts/"+user.id()).andExpect(status().isNoContent());
        assertThat(accounts.findById(user.id())).isEmpty();
        session.get("/api/auth/me").andExpect(status().isUnauthorized());
        client().login(user.username(),PASSWORD).andExpect(status().isUnauthorized());
        admin.delete("/api/admin/packages/"+pkg.packageId()).andExpect(status().isNoContent());
        assertThat(packages.findById(pkg.packageId())).isEmpty();
        admin.delete("/api/admin/accounts/"+user.id()).andExpect(status().isNotFound());
    }
    @Test void ordinaryAccountsCannotDeleteUsersOrPackagesAndSelfDeletionIsDenied() throws Exception {
        var actor=createSuperAdmin();var admin=loggedIn(actor);
        admin.delete("/api/admin/accounts/"+actor.id()).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("SELF_DELETE_FORBIDDEN"));
        var user=createAccount(createPackage("가상 일반 사용자",Map.of(),org()));
        loggedIn(user).delete("/api/admin/accounts/"+actor.id()).andExpect(status().isForbidden());
        loggedIn(user).delete("/api/admin/packages/"+systemPackage().packageId()).andExpect(status().isForbidden());
        admin.delete("/api/admin/packages/"+systemPackage().packageId()).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("SYSTEM_PACKAGE_PROTECTED"));
        assertThat(accounts.findById(actor.id())).isPresent();
    }
}
