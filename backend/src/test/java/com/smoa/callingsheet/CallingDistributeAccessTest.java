package com.smoa.callingsheet;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.ActiveProfiles;

import com.fasterxml.jackson.databind.JsonNode;
import com.smoa.callingsheet.memory.MemoryCallingSheetRepository;
import com.smoa.support.ApiTestBase;
import com.smoa.support.TestClient;

/** 콜링 배분 메뉴 권한만으로 조회·차수 담당·결과 저장이 되고, 그 밖의 시트 변경은 열리지 않는다. */
@ActiveProfiles({"local-memory", "calling-round-preview"})
class CallingDistributeAccessTest extends ApiTestBase {
    private static final String BASE = "/api/programs/callingDistribute";
    private static final String NOTION = "/api/programs/callingSheetNotion";

    @Autowired private MemoryCallingSheetRepository sheets;

    @BeforeEach void reset() { sheets.clear(); }

    private JsonNode create(TestClient admin, String name, String region) throws Exception {
        return admin.json(admin.post(NOTION + "/items", Map.of("targetName", name, "regionCode", region, "districtCode", "D1"))
                .andExpect(status().isCreated()));
    }

    private static Map<String, Object> attempt(String action) {
        var a = new LinkedHashMap<String, Object>();
        a.put("action", action); a.put("roundCode", "1"); a.put("requestId", UUID.randomUUID().toString());
        a.put("date", "2026-12-17"); a.put("time", "10:00"); a.put("caller", "가상 콜링자"); a.put("result", "부재"); a.put("notes", "");
        return a;
    }

    @Test void distributeWritePermissionAloneAssignsAndRecordsWithinItsDistricts() throws Exception {
        var admin = loggedInAdmin();
        var caller = loggedIn(createAccount(createPackage("가상 콜링팀", perms("callingDistribute", rw()), org("R1", "D1"))));
        var mine = create(admin, "가상 배분 대상", "R1");
        create(admin, "가상 다른 구역", "R2");

        caller.get("/api/auth/me").andExpect(jsonPath("$.menus.length()").value(1))
                .andExpect(jsonPath("$.menus[0].programId").value("callingDistribute"));
        caller.get("/pages/callingDistribute.html").andExpect(status().isOk());
        caller.get(BASE + "/options").andExpect(status().isOk())
                .andExpect(jsonPath("$.canWrite").value(true)).andExpect(jsonPath("$.canRecordAttempts").value(true));
        for (String path : List.of("/views", "/result-options", "/members?limit=5")) caller.get(BASE + path).andExpect(status().isOk());
        caller.get(BASE + "/worksheet").andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].id").value(mine.path("id").asText()));
        // 다른 메뉴의 API는 그대로 막혀 있다.
        caller.get(NOTION + "/worksheet").andExpect(status().isForbidden());
        caller.get("/api/programs/callingManage/items").andExpect(status().isForbidden());
        caller.get(BASE + "/export/items.xlsx").andExpect(status().isForbidden());

        var assign = Map.of("items", List.of(Map.of("id", mine.path("id").asText(), "rowVersion", mine.path("rowVersion").asLong(),
                "rounds", List.of(Map.of("code", "1", "callerEmployeeId", "E-VIRT-1")))));
        var assigned = caller.json(caller.post(BASE + "/assignments", assign).andExpect(status().isOk())).path("items").get(0);
        assertThat(assigned.path("callStatus").asText()).isEqualTo("1차");

        var save = Map.of("items", List.of(Map.of("id", assigned.path("id").asText(), "rowVersion", assigned.path("rowVersion").asLong(),
                "attempts", List.of(attempt("create")))));
        caller.post(BASE + "/results", save).andExpect(status().isOk());
        var row = caller.json(caller.get(BASE + "/worksheet")).path("items").get(0);
        assertThat(row.path("attemptCount").asInt()).isEqualTo(1);
        assertThat(row.path("roundResults").path("1").path("result").asText()).isEqualTo("부재");
        // 같은 요청을 다시 보내도 기록은 늘지 않는다(이미 바뀐 행 버전이라 거절).
        caller.post(BASE + "/results", save).andExpect(status().isConflict());
        assertThat(caller.json(caller.get(BASE + "/worksheet")).path("items").get(0).path("attemptCount").asInt()).isEqualTo(1);
    }

    @Test void onlyRoundAssignmentsAndNewResultsAreAccepted() throws Exception {
        var admin = loggedInAdmin();
        var lead = loggedIn(createAccount(createPackage("가상 팀장", perms("callingDistribute", rw()), org("R1", "D1"))));
        var row = create(admin, "가상 제한 확인", "R1");
        String id = row.path("id").asText();
        var before = admin.json(admin.get(NOTION + "/items/" + id));
        long version = row.path("rowVersion").asLong();
        var withField = new LinkedHashMap<String, Object>(Map.of("id", id, "rowVersion", version, "callResult", "거절",
                "rounds", List.of(Map.of("code", "1", "callerEmployeeId", "E-VIRT-1"))));
        lead.post(BASE + "/assignments", Map.of("items", List.of(withField))).andExpect(status().isBadRequest());
        lead.post(BASE + "/results", Map.of("items", List.of(Map.of("id", id, "rowVersion", version,
                "fields", Map.of("callResult", "거절"), "attempts", List.of(attempt("create")))))).andExpect(status().isBadRequest());
        lead.post(BASE + "/results", Map.of("items", List.of(Map.of("id", id, "rowVersion", version,
                "attempts", List.of(attempt("edit")))))).andExpect(status().isBadRequest());
        for (String path : List.of("/items", "/items/" + id, "/items/batch"))
            lead.post(BASE + path, Map.of()).andExpect(status().isNotFound());
        assertThat(admin.json(admin.get(NOTION + "/items/" + id))).isEqualTo(before);
    }

    @Test void readOnlyDistributeCanLookButNotAssignOrRecord() throws Exception {
        var admin = loggedInAdmin();
        var viewer = loggedIn(createAccount(createPackage("가상 조회", perms("callingDistribute", ro()), org("R1", "D1"))));
        var row = create(admin, "가상 조회 대상", "R1");
        viewer.get(BASE + "/options").andExpect(jsonPath("$.canWrite").value(false))
                .andExpect(jsonPath("$.canRecordAttempts").value(false));
        viewer.get(BASE + "/worksheet").andExpect(jsonPath("$.total").value(1));
        viewer.post(BASE + "/assignments", Map.of("items", List.of(Map.of("id", row.path("id").asText(),
                "rowVersion", row.path("rowVersion").asLong(), "rounds", List.of(Map.of("code", "1", "callerEmployeeId", "E-VIRT-1"))))))
                .andExpect(status().isForbidden());
    }
}
