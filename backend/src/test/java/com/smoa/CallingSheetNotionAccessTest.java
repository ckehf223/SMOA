package com.smoa;

import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import com.smoa.callingsheet.memory.MemoryCallingSheetRepository;
import com.smoa.permission.DataScope;
import com.smoa.support.ApiTestBase;
import com.smoa.support.TestClient;

class CallingSheetNotionAccessTest extends ApiTestBase {
    private static final String ORIGINAL = "/api/programs/callingSheet";
    private static final String NOTION = "/api/programs/callingSheetNotion";

    @Autowired private MemoryCallingSheetRepository sheets;

    @BeforeEach void resetSheets() {
        sheets.clear();
    }

    private String create(TestClient user, String base, String region) throws Exception {
        return user.json(user.post(base + "/items", Map.of("targetName", "검증 대상 " + region,
                "regionCode", region, "districtCode", "D1", "callResult", "부재"))
                .andExpect(status().isCreated())).path("id").asText();
    }

    @Test void eachProgramHasItsOwnPageAndApiButSeesTheSameRows() throws Exception {
        var notion = loggedIn(createAccount(createPackage("노션 전용", perms("callingSheetNotion", full()), org("R1", "D1"))));
        var original = loggedIn(createAccount(createPackage("기존 전용", perms("callingSheet", full()), org("R1", "D1"))));
        notion.get("/api/auth/me").andExpect(jsonPath("$.menus.length()").value(1))
                .andExpect(jsonPath("$.menus[0].programId").value("callingSheetNotion"))
                .andExpect(jsonPath("$.permissions.callingSheet").doesNotExist());
        notion.get("/pages/callingSheetNotion.html").andExpect(status().isOk());
        notion.get("/pages/callingSheet.html").andExpect(status().isForbidden());
        original.get("/pages/callingSheetNotion.html").andExpect(status().isForbidden());
        for (String path : List.of("/options", "/worksheet?notion=true", "/items", "/stats", "/export/items.xlsx")) {
            notion.get(NOTION + path).andExpect(status().isOk());
            notion.get(ORIGINAL + path).andExpect(status().isForbidden());
            original.get(NOTION + path).andExpect(status().isForbidden());
        }
        var id = create(notion, NOTION, "R1");
        original.get(ORIGINAL + "/items/" + id).andExpect(status().isOk()).andExpect(jsonPath("$.callResult").value("부재"));
        notion.patch(NOTION + "/items/" + id, Map.of("rowVersion", 1, "callResult", "구역자체콜링"))
                .andExpect(status().isOk());
        original.get(ORIGINAL + "/items/" + id).andExpect(jsonPath("$.callResult").value("구역자체콜링"));
    }

    @Test void disablingEitherMenuInAdministrationLeavesTheOtherAvailable() throws Exception {
        var admin = loggedInAdmin();
        var user = loggedIn(createAccount(createPackage("두 메뉴", perms("callingSheet", full(),
                "callingSheetNotion", full()), org("R1", "D1"))));
        for (String disabled : List.of("callingSheet", "callingSheetNotion")) {
            var enabled = disabled.equals("callingSheet") ? "callingSheetNotion" : "callingSheet";
            var before = programs.findById(disabled).orElseThrow();
            try {
                admin.patch("/api/admin/programs/" + disabled, Map.of("active", false)).andExpect(status().isOk());
                user.get("/api/auth/me").andExpect(jsonPath("$.menus.length()").value(1))
                        .andExpect(jsonPath("$.menus[0].programId").value(enabled));
                user.get("/api/programs/" + disabled + "/worksheet").andExpect(status().isForbidden());
                user.get("/api/programs/" + enabled + "/worksheet").andExpect(status().isOk());
                user.get("/pages/" + enabled + ".html").andExpect(status().isOk());
            } finally {
                programs.update(before);
            }
        }
    }

    @Test void broadOriginalPermissionDoesNotExpandNotionActionsOrDistricts() throws Exception {
        var all = createPackage("기존 전체", perms("callingSheet", full()), DataScope.all());
        var read = createPackage("노션 일부", perms("callingSheetNotion", ro()), org("R1", "D1"));
        var other = createPackage("노션 다른 구역 편집", perms("callingSheetNotion", full()), org("R2", "D1"));
        var account = createAccount(all).withPackageIds(List.of(all.packageId(), read.packageId()));
        accounts.update(account);
        var user = loggedIn(account);
        var first = create(user, ORIGINAL, "R1");
        var second = create(user, ORIGINAL, "R2");
        user.get(ORIGINAL + "/worksheet").andExpect(jsonPath("$.total").value(2));
        user.get(NOTION + "/worksheet?notion=true").andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].id").value(first));
        user.get(NOTION + "/items/" + second).andExpect(status().isNotFound());
        user.get(NOTION + "/stats").andExpect(jsonPath("$.total").value(1));
        user.get(NOTION + "/export/items.xlsx").andExpect(status().isForbidden());
        user.get(NOTION + "/targets").andExpect(status().isForbidden());
        var edit = Map.of("rowVersion", 1, "notesAppend", "허용된 수정");
        user.patch(NOTION + "/items/" + first, edit).andExpect(status().isForbidden());
        accounts.update(account.withPackageIds(List.of(all.packageId(), read.packageId(), other.packageId())));
        user.get(NOTION + "/worksheet?notion=true").andExpect(jsonPath("$.total").value(2));
        user.patch(NOTION + "/items/" + first, edit).andExpect(status().isNotFound());
        user.patch(NOTION + "/items/" + second, edit).andExpect(status().isOk());
        accounts.update(account.withPackageIds(List.of(all.packageId())));
        user.get("/api/auth/me").andExpect(jsonPath("$.permissions.callingSheetNotion").doesNotExist());
        user.get(NOTION + "/worksheet").andExpect(status().isForbidden());
        user.get(ORIGINAL + "/worksheet").andExpect(status().isOk());
    }
}
