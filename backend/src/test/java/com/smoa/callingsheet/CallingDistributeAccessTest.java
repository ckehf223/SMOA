package com.smoa.callingsheet;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Set;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.ActiveProfiles;

import com.fasterxml.jackson.databind.JsonNode;
import com.smoa.audit.AuditStamp;
import com.smoa.permission.DistrictKey;
import com.smoa.support.ApiTestBase;
import com.smoa.support.TestClient;

/** 내 콜링(콜링자)·콜링 배분 관리(팀장) 메뉴는 각자의 권한만으로 동작하고, 서로와 콜링시트의 API는 열지 않는다. */
@ActiveProfiles({"local-memory", "calling-round-preview"})
class CallingDistributeAccessTest extends ApiTestBase {
    @Autowired CallingSheetRepository repository;
    private static final String BASE = "/api/programs/callingDistribute";
    private static final String NOTION = "/api/programs/callingSheetNotion";
    private static final String ASSIGN = "/api/programs/callingAssign";

    // 시트 저장소를 비우면 행 번호가 다시 1부터 시작해 다른 테스트가 남긴 통화 연결과 겹친다.
    // 그래서 비우지 않고, 테스트마다 고유한 이름으로 만들어 그 이름으로만 조회한다.
    private final String tag = "vdist" + UUID.randomUUID().toString().substring(0, 8);

    private JsonNode create(TestClient admin, String name, String region) throws Exception {
        return admin.json(admin.post(NOTION + "/items", Map.of("targetName", tag + " " + name, "regionCode", region, "districtCode", "D1"))
                .andExpect(status().isCreated()));
    }

    private static Map<String, Object> attempt(String action) {
        var a = new LinkedHashMap<String, Object>();
        a.put("action", action); a.put("roundCode", "1"); a.put("requestId", UUID.randomUUID().toString());
        a.put("date", "2026-12-17"); a.put("time", "10:00"); a.put("caller", "가상 콜링자"); a.put("result", "부재"); a.put("notes", "");
        return a;
    }

    private static Map<String, Object> assignment(JsonNode row) {
        return Map.of("items", List.of(Map.of("id", row.path("id").asText(), "rowVersion", row.path("rowVersion").asLong(),
                "rounds", List.of(Map.of("code", "1", "callerEmployeeId", "E-VIRT-1")))));
    }

    @Test void sheetsKeepExcelButHaveNoManpikOrSamdongRoutes() throws Exception {
        var admin = loggedInAdmin();
        for (var sheet : List.of(NOTION, "/api/programs/callingSheet")) {
            admin.get(sheet + "/export/items.xlsx?q=" + tag).andExpect(status().isOk());
            admin.get(sheet + "/export/manpik").andExpect(status().isNotFound());
            admin.post(sheet + "/export/manpik", Map.of()).andExpect(status().isNotFound());
            admin.post(sheet + "/export/samdong/1", Map.of("action", "defaults", "rowVersion", 1))
                    .andExpect(status().isNotFound());
        }
    }

    @Test void callerMenuWritePermissionAloneRecordsResultsWithinItsDistricts() throws Exception {
        var admin = loggedInAdmin();
        var caller = loggedIn(createAccount(createPackage("가상 콜링팀", perms("callingDistribute", rw()), org("R1", "D1"))));
        var mine = create(admin, "가상 배분 대상", "R1");
        create(admin, "가상 다른 구역", "R2");

        caller.get("/api/auth/me").andExpect(jsonPath("$.menus.length()").value(1))
                .andExpect(jsonPath("$.menus[0].programId").value("callingDistribute"))
                .andExpect(jsonPath("$.menus[0].name").value("내 콜링"));
        caller.get("/pages/callingDistribute.html").andExpect(status().isOk());
        caller.get(BASE + "/options").andExpect(status().isOk()).andExpect(jsonPath("$.canRecordAttempts").value(true));
        for (String path : List.of("/result-options", "/members?limit=5")) caller.get(BASE + path).andExpect(status().isOk());
        caller.get(BASE + "/worksheet?q=" + tag).andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].id").value(mine.path("id").asText()));
        // 다른 메뉴의 API는 그대로 막혀 있다.
        caller.get(NOTION + "/worksheet").andExpect(status().isForbidden());
        caller.get(ASSIGN + "/worksheet").andExpect(status().isForbidden());
        caller.get("/api/programs/callingManage/items").andExpect(status().isForbidden());
        caller.get(BASE + "/export/items.xlsx").andExpect(status().isForbidden());

        var assigned = admin.json(admin.post(NOTION + "/items/batch", assignment(mine)).andExpect(status().isOk())).path("items").get(0);
        var invalid = attempt("create");
        invalid.put("result","가상 과거 결과");
        caller.post(BASE + "/results", Map.of("items", List.of(Map.of("id",assigned.path("id").asText(),
                "rowVersion",assigned.path("rowVersion").asLong(),"attempts",List.of(invalid)))))
                .andExpect(status().isBadRequest());
        var save = Map.of("items", List.of(Map.of("id", assigned.path("id").asText(), "rowVersion", assigned.path("rowVersion").asLong(),
                "attempts", List.of(attempt("create")))));
        caller.post(BASE + "/results", save).andExpect(status().isOk());
        var row = caller.json(caller.get(BASE + "/worksheet?q=" + tag)).path("items").get(0);
        assertThat(row.path("attemptCount").asInt()).isEqualTo(1);
        assertThat(row.path("roundResults").path("1").path("result").asText()).isEqualTo("부재");
        // 같은 요청을 다시 보내도 기록은 늘지 않는다(이미 바뀐 행 버전이라 거절).
        caller.post(BASE + "/results", save).andExpect(status().isConflict());
        assertThat(caller.json(caller.get(BASE + "/worksheet?q=" + tag)).path("items").get(0).path("attemptCount").asInt()).isEqualTo(1);
    }

    @Test void resultMessageUsesCallDatesAndOnlyTheSelectedMembersCompletedRounds() throws Exception {
        var admin = loggedInAdmin();
        var viewer = loggedIn(createAccount(createPackage("가상 문자 조회", perms("callingDistribute", ro()), org("R1","D1"))));
        var target = create(admin, "가상 문자 대상", "R1");
        long id = target.path("id").asLong();
        var scope = new ScopeSpec(false, Set.of(new DistrictKey("R1", "D1")));
        var assigned = LocalDate.of(2026, 11, 2);
        var stamp = new AuditStamp("test", "test", "127.0.0.1", assigned.atTime(1,0));
        var rounds = List.of(new RoundEntry("1","1차",null,"가상인도자","E-VIRT-1"),
                new RoundEntry("2","2차",null,"가상인도자","E-VIRT-2"),
                new RoundEntry("3","3차",null,"가상인도자","E-VIRT-1"),
                new RoundEntry("4","4차",null,"가상인도자","E-VIRT-1"));
        var update = new CallingSheetRepository.Update(Map.of(), rounds, List.of(), false, null, false, null);
        assertThat(repository.update(id,update,target.path("rowVersion").asLong(),scope,stamp).outcome())
                .isEqualTo(CallingSheetRepository.Outcome.OK);
        var row = repository.find(id,scope,false).orElseThrow();
        var first = attempt("create");
        first.put("date","2026-11-03"); first.put("notes","전날 배분");
        var second = attempt("create");
        second.put("date","2026-11-03"); second.put("roundCode","2"); second.put("notes","다른 콜링자");
        var third = attempt("create");
        third.put("date","2026-11-04"); third.put("roundCode","3"); third.put("notes","다음 날");
        admin.post(BASE + "/results", Map.of("items",List.of(Map.of("id",id,"rowVersion",row.rowVersion(),
                "attempts",List.of(first,second,third))))).andExpect(status().isOk());

        String path = BASE + "/result-message?callerEmployeeId=E-VIRT-1&from=";
        viewer.get(path + assigned + "&to=" + assigned).andExpect(jsonPath("$").isEmpty());
        var day = viewer.json(viewer.get(path + "2026-11-03&to=2026-11-03").andExpect(status().isOk()));
        assertThat(day).hasSize(1);
        assertThat(day.at("/0/roundCode").asText()).isEqualTo("1");
        assertThat(day.at("/0/date").asText()).isEqualTo("2026-11-03");
        assertThat(day.at("/0/notes").asText()).isEqualTo("전날 배분");
        assertThat(day.at("/0/target").asText()).isEqualTo(tag + " 가상 문자 대상");
        assertThat(day.toString()).doesNotContain("phone","sourceEnc","details","다른 콜링자");
        assertThat(viewer.json(viewer.get(path + "2026-11-03&to=2026-11-04"))).hasSize(2);
        viewer.get(path + "2026-11-04&to=2026-11-03").andExpect(status().isBadRequest());
        viewer.get(path + "2026-11-31&to=2026-12-01").andExpect(status().isBadRequest());
        viewer.get(path.replace("E-VIRT-1","E-VIRT-3") + "2026-11-03&to=2026-11-03").andExpect(status().isBadRequest());
        viewer.get(path.replace("E-VIRT-1","") + "2026-11-03&to=2026-11-03").andExpect(status().isBadRequest());
    }

    @Test void writersCanCorrectAnotherAccountsResultAndResetOnlyTheLatestCallInScope() throws Exception {
        var admin = loggedInAdmin();
        var pkg = createPackage("가상 배분 정정", perms("callingDistribute", rw()), org("R1", "D1"));
        var caller = loggedIn(createAccount(pkg));
        var other = loggedIn(createAccount(pkg));
        var viewer = loggedIn(createAccount(createPackage("가상 배분 읽기", perms("callingDistribute", ro()), org("R1","D1"))));
        var outside = loggedIn(createAccount(createPackage("가상 다른 구역 정정", perms("callingDistribute", rw()), org("R2","D1"))));
        var mine = create(admin, "가상 정정 대상", "R1");
        var assigned = admin.json(admin.post(NOTION + "/items/batch", assignment(mine))).path("items").get(0);
        var attempt = attempt("create");
        attempt.put("caller", "가상 원래 통화자");
        attempt.put("details", Map.of("preferredPlace","가상역","schoolWork","학교","mbti","ISFP","meetingDate","2026-12-24","meetingTime","17:30"));
        String query = BASE + "/worksheet?q=" + tag, path = BASE + "/results/change";
        caller.post(BASE + "/results", Map.of("items",List.of(Map.of("id",assigned.get("id"),"rowVersion",assigned.get("rowVersion"),
                "attempts",List.of(attempt))))).andExpect(status().isOk());
        var row = caller.json(caller.get(query)).at("/items/0");
        assertThat(row.at("/roundResults/1").has("details")).isFalse();
        assertThat(row.at("/correctableRounds/0").asText()).isEqualTo("1");
        assertThat(other.json(other.get(query)).at("/items/0/correctableRounds/0").asText()).isEqualTo("1");
        assertThat(viewer.json(viewer.get(query)).at("/items/0").has("correctableRounds")).isFalse();
        var change = new LinkedHashMap<String,Object>();
        change.put("id",row.get("id")); change.put("rowVersion",row.get("rowVersion")); change.put("roundCode","1");
        change.put("action","edit"); change.put("callerEmployeeId","E-VIRT-1");
        change.put("callingId",row.at("/roundResults/1/id")); change.put("callingVersion",row.at("/roundResults/1/rowVersion"));
        change.put("time","15:00"); change.put("result","만픽"); change.put("notes","새 메모");
        change.put("details", Map.of("meetingTime","25:99"));
        caller.post(path,change).andExpect(status().isBadRequest());
        change.put("details", Map.of("meetingDate","2026-02-30"));
        caller.post(path,change).andExpect(status().isBadRequest());
        change.put("details",Map.of("preferredPlace","정문","schoolWork","대학원","mbti","INTP",
                "meetingDate","2026-12-25","meetingTime","14:05"));
        outside.post(path,change).andExpect(status().isNotFound());
        viewer.post(path,change).andExpect(status().isForbidden());
        change.put("callerEmployeeId","E-VIRT-2");
        other.post(path,change).andExpect(status().isConflict());
        change.put("callerEmployeeId","E-VIRT-1");
        other.post(path,change).andExpect(status().isOk());
        change.put("action","reset");
        caller.post(path,change).andExpect(status().isConflict());
        var after = caller.json(caller.get(query)).at("/items/0");
        assertThat(after.path("attemptCount").asInt()).isEqualTo(1);
        assertThat(after.at("/roundResults/1/id")).isEqualTo(row.at("/roundResults/1/id"));
        assertThat(after.at("/roundResults/1/caller").asText()).isEqualTo("가상 원래 통화자");
        assertThat(after.at("/roundResults/1/date").asText()).isEqualTo("2026-12-17");
        assertThat(after.at("/roundResults/1/time").asText()).isEqualTo("15:00");
        assertThat(after.at("/roundResults/1/details/meetingTime").asText()).isEqualTo("14:05");
        assertThat(after.at("/roundResults/1/details/meetingDate").asText()).isEqualTo("2026-12-25");
        assertThat(after.at("/roundResults/1/details/mbti").asText()).isEqualTo("INTP");
        assertThat(after.at("/roundResults/1/notes").asText()).isEqualTo("새 메모");
        change.put("rowVersion",after.get("rowVersion"));
        caller.post(path,change).andExpect(status().isConflict());
        change.put("callingVersion",after.at("/roundResults/1/rowVersion"));
        change.put("action","edit");
        change.put("result","부재");
        other.post(path,change).andExpect(status().isOk());
        after = caller.json(caller.get(query)).at("/items/0");
        assertThat(after.at("/roundResults/1").has("details")).isFalse();
        assertThat(after.at("/roundResults/1/result").asText()).isEqualTo("부재");
        change.put("action","reset"); change.put("rowVersion",after.get("rowVersion"));
        change.put("callingVersion",after.at("/roundResults/1/rowVersion"));
        viewer.post(path,change).andExpect(status().isForbidden());
        outside.post(path,change).andExpect(status().isNotFound());
        other.post(path,change).andExpect(status().isOk()).andExpect(jsonPath("$.resetCount").value(1));
        var reset = caller.json(caller.get(query)).at("/items/0");
        assertThat(reset.path("rounds")).isEqualTo(row.path("rounds"));
        assertThat(reset.path("roundResults")).isEmpty();
        assertThat(reset.path("attemptCount").asInt()).isZero();
        assertThat(reset.path("notes")).isEqualTo(row.path("notes"));
        caller.post(path,change).andExpect(status().isConflict());
    }

    @Test void callerMenuCannotAssignOrChangeRows() throws Exception {
        var admin = loggedInAdmin();
        var caller = loggedIn(createAccount(createPackage("가상 콜링자", perms("callingDistribute", rw()), org("R1", "D1"))));
        var row = create(admin, "가상 제한 확인", "R1");
        String id = row.path("id").asText();
        var before = admin.json(admin.get(NOTION + "/items/" + id));
        long version = row.path("rowVersion").asLong();
        caller.post(BASE + "/results", Map.of("items", List.of(Map.of("id", id, "rowVersion", version,
                "fields", Map.of("callResult", "거절"), "attempts", List.of(attempt("create")))))).andExpect(status().isBadRequest());
        caller.post(BASE + "/results", Map.of("items", List.of(Map.of("id", id, "rowVersion", version,
                "rounds", List.of(Map.of("code", "1", "callerEmployeeId", "E-VIRT-1")), "attempts", List.of(attempt("create")))))).andExpect(status().isBadRequest());
        caller.post(BASE + "/results", Map.of("items", List.of(Map.of("id", id, "rowVersion", version,
                "attempts", List.of(attempt("edit")))))).andExpect(status().isBadRequest());
        for (String path : List.of("/assignments", "/items", "/items/" + id, "/items/batch"))
            caller.post(BASE + path, assignment(row)).andExpect(status().isNotFound());
        assertThat(admin.json(admin.get(NOTION + "/items/" + id))).isEqualTo(before);
    }

    @Test void readOnlyCallerMenuCanLookButNotRecord() throws Exception {
        var admin = loggedInAdmin();
        var viewer = loggedIn(createAccount(createPackage("가상 조회", perms("callingDistribute", ro()), org("R1", "D1"))));
        var row = create(admin, "가상 조회 대상", "R1");
        viewer.get(BASE + "/options").andExpect(jsonPath("$.canRecordAttempts").value(false));
        viewer.get(BASE + "/worksheet?q=" + tag).andExpect(jsonPath("$.total").value(1));
        viewer.post(BASE + "/results", Map.of("items", List.of(Map.of("id", row.path("id").asText(),
                "rowVersion", row.path("rowVersion").asLong(), "attempts", List.of(attempt("create"))))))
                .andExpect(status().isForbidden());
    }

    @Test void assignMenuUsesTheSheetScreenWithItsOwnPermissionAndDistricts() throws Exception {
        var admin = loggedInAdmin();
        var lead = loggedIn(createAccount(createPackage("가상 콜링팀장", perms("callingAssign", full()), org("R1", "D1"))));
        var mine = create(admin, "가상 팀장 대상", "R1");
        create(admin, "가상 팀장 다른 구역", "R2");
        lead.get("/api/auth/me").andExpect(jsonPath("$.menus.length()").value(1))
                .andExpect(jsonPath("$.menus[0].programId").value("callingAssign"))
                .andExpect(jsonPath("$.menus[0].name").value("콜링 배분 관리"));
        lead.get("/pages/callingAssign.html").andExpect(status().isOk());
        lead.get(ASSIGN + "/options").andExpect(jsonPath("$.canWrite").value(true))
                .andExpect(jsonPath("$.canRecordAttempts").value(true));
        for (String path : List.of("/notion/views", "/notion/result-options", "/members?limit=5", "/column-values?column=callResult", "/export/items.xlsx"))
            lead.get(ASSIGN + path).andExpect(status().isOk());
        lead.get(ASSIGN + "/worksheet?notion=true&q=" + tag).andExpect(jsonPath("$.total").value(1));
        lead.get(NOTION + "/worksheet").andExpect(status().isForbidden());
        lead.get(BASE + "/worksheet").andExpect(status().isForbidden());
        lead.get("/api/programs/callingManage/items").andExpect(status().isForbidden());

        var assigned = lead.json(lead.post(ASSIGN + "/items/batch", assignment(mine)).andExpect(status().isOk())).path("items").get(0);
        assertThat(assigned.path("callStatus").asText()).isEqualTo("1차");
        admin.get(NOTION + "/items/" + mine.path("id").asText()).andExpect(jsonPath("$.callStatus").value("1차"));
        lead.post(ASSIGN + "/items/with-results", Map.of("items", List.of(Map.of("id", assigned.path("id").asText(),
                "rowVersion", assigned.path("rowVersion").asLong(), "attempts", List.of(attempt("create")))))).andExpect(status().isOk());
    }

    @Test void assignmentMenuMovesSharedSheetToTrashAndRestoresWithOwnWriteScope() throws Exception {
        var admin = loggedInAdmin();
        var lead = loggedIn(createAccount(createPackage("가상 배분 쓰기", perms("callingAssign", rw()), org("R1","D1"))));
        var viewer = loggedIn(createAccount(createPackage("가상 배분 조회", perms("callingAssign", ro()), org("R1","D1"))));
        var mine = create(admin, "가상 복구 대상", "R1");
        var other = create(admin, "가상 범위 밖", "R2");
        String path = ASSIGN + "/items/" + mine.get("id").asText();
        String version = "?rowVersion=" + mine.get("rowVersion").asText();
        lead.get(ASSIGN + "/options").andExpect(jsonPath("$.canDelete").value(true));
        viewer.get(ASSIGN + "/options").andExpect(jsonPath("$.canDelete").value(false));
        viewer.delete(path + version).andExpect(status().isForbidden());
        lead.delete(ASSIGN + "/items/" + other.get("id").asText() + "?rowVersion=" + other.get("rowVersion").asText())
                .andExpect(status().isNotFound());
        lead.post(ASSIGN + "/items/batch", assignment(mine)).andExpect(status().isOk());
        lead.delete(path + version).andExpect(status().isConflict());
        var assigned = lead.json(lead.get(path + "/worksheet")).get("item");
        var deleted = lead.json(lead.delete(path + "?rowVersion=" + assigned.get("rowVersion").asText())
                .andExpect(status().isOk()).andExpect(jsonPath("$.deleted").value(true)));
        lead.get(ASSIGN + "/worksheet?q=" + tag).andExpect(jsonPath("$.total").value(0));
        admin.get(NOTION + "/worksheet?trash=true&q=" + tag).andExpect(jsonPath("$.total").value(1));
        String restore = path + "/undelete?rowVersion=" + deleted.get("rowVersion").asText();
        viewer.post(restore, Map.of()).andExpect(status().isForbidden());
        lead.post(restore, Map.of()).andExpect(status().isOk()).andExpect(jsonPath("$.deleted").value(false));
        lead.get(path + "/worksheet").andExpect(jsonPath("$.item.rounds[0].callerEmployeeId").value("E-VIRT-1"));
    }

    private static Map<String,Object> change(JsonNode row, String code, String member) {
        var item = new LinkedHashMap<String,Object>();
        item.put("id", row.path("id").asText()); item.put("rowVersion", row.path("rowVersion").asLong());
        item.put("code", code); item.put("roundRevisions", row.has("roundRevisions") ? row.get("roundRevisions") : Map.of());
        if (member == null) item.put("remove", true); else item.put("callerEmployeeId", member);
        return item;
    }

    @Test void assignmentCancellationLeavesNoHistoryAndProtectsCompletedRoundsAndOtherDistricts() throws Exception {
        var admin = loggedInAdmin();
        var lead = loggedIn(createAccount(createPackage("가상 내역", perms("callingAssign", rw()), org("R1","D1"))));
        String path = ASSIGN + "/assignments";
        var target = create(admin, "가상 내역 확인", "R1");
        var other = create(admin, "가상 다른 구역", "R2");
        String id = target.path("id").asText(), item = ASSIGN + "/items/" + id + "/worksheet";
        lead.post(path, Map.of("items", List.of(change(target,"1","E-VIRT-1"), change(other,"1","E-VIRT-1"))))
                .andExpect(status().isNotFound());
        lead.post(path, Map.of("items", List.of(change(target,"1","E-VIRT-1")))).andExpect(status().isOk());
        var row = lead.json(lead.get(item)).path("item");
        assertThat(row.path("rounds").get(0).path("assignedAt").asText()).endsWith("Z");
        var call = attempt("create"); call.put("result","거절"); call.put("notes","첫 통화 메모");
        lead.post(ASSIGN + "/items/with-results", Map.of("items", List.of(Map.of("id",id,
                "rowVersion",row.path("rowVersion").asLong(),"attempts",List.of(call))))).andExpect(status().isOk());
        lead.post(path, Map.of("items", List.of(change(row,"1",null)))).andExpect(status().isConflict());
        row = lead.json(lead.get(item)).path("item");
        assertThat(row.path("roundNotes").get(0).path("notes").asText()).isEqualTo("첫 통화 메모");
        lead.post(path, Map.of("items", List.of(change(row,"1","E-VIRT-1")))).andExpect(status().isConflict());
        admin.patch(NOTION + "/items/" + id, Map.of("rowVersion",row.path("rowVersion").asLong(),"callResult","부재"))
                .andExpect(status().isOk());
        row = lead.json(lead.get(item)).path("item");
        assertThat(row.path("callResult").asText()).isEqualTo("부재");
        assertThat(row.at("/roundResults/1/result").asText()).isEqualTo("거절");
        lead.post(path, Map.of("items", List.of(change(row,"2","E-VIRT-1")))).andExpect(status().isOk());
        row = lead.json(lead.get(item)).path("item");
        var stale = change(row,"2",null); stale.put("roundRevisions", Map.of());
        lead.post(path, Map.of("items", List.of(stale))).andExpect(status().isConflict());
        lead.post(path, Map.of("items", List.of(change(row,"2",null)))).andExpect(status().isOk());
        String today = lead.json(lead.get(ASSIGN + "/options")).path("today").asText();
        var rows = lead.json(lead.get(path + "?assignedFrom=" + today + "&assignedTo=" + today).andExpect(status().isOk())).path("items");
        var saved = java.util.stream.StreamSupport.stream(rows.spliterator(),false).filter(r -> id.equals(r.path("id").asText())).findFirst().orElseThrow();
        assertThat(saved.path("rounds")).hasSize(1);
        assertThat(saved.path("archived")).isEmpty();
        assertThat(saved.has("phone")).isFalse();
        assertThat(lead.json(lead.get(item)).at("/item/roundResults/1/notes").asText()).isEqualTo("첫 통화 메모");
    }

    @Test void thirdRoundHistoryWithoutAnAssignmentBlocksEarlierRoundsButAllowsTheFourth() throws Exception {
        var admin = loggedInAdmin();
        var row = create(admin, "가상 통화 연결", "R1");
        String id = row.path("id").asText(), path = ASSIGN+"/assignments", item = ASSIGN+"/items/"+id+"/worksheet";
        var call = attempt("create");
        call.remove("action");
        call.put("rowVersion", row.get("rowVersion"));
        call.put("roundCode", "3");
        admin.post(NOTION+"/items/"+id+"/attempts", call).andExpect(status().isCreated());
        row = admin.json(admin.get(item)).get("item");
        assertThat(row.path("callStatus").asText()).isEqualTo("3차");
        assertThat(row.path("rounds")).isEmpty();
        for (String code : List.of("1", "2", "3")) {
            admin.post(path, Map.of("items", List.of(change(row, code, "E-VIRT-1"))))
                    .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("ROUND_CLOSED"));
        }
        admin.post(NOTION+"/items/"+id+"/autosave", Map.of("operationId", UUID.randomUUID().toString(),
                "rowVersion", row.get("rowVersion"), "roundRevisions", row.get("roundRevisions"),
                "rounds", List.of(Map.of("code", "1", "callerEmployeeId", "E-VIRT-1"))))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("ROUND_CLOSED"));
        admin.post(path, Map.of("items", List.of(change(row, "4", "E-VIRT-1")))).andExpect(status().isOk());
        admin.get(ASSIGN+"/worksheet?pending=only&q="+tag).andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].callStatus").value("4차"));
        row = admin.json(admin.get(item)).get("item");
        admin.post(path, Map.of("items", List.of(change(row, "4", null)))).andExpect(status().isOk());
        admin.get(item).andExpect(jsonPath("$.item.callStatus").value("3차")).andExpect(jsonPath("$.item.attemptCount").value(1));
    }

    @Test void laterLinkedOrMigratedResultClosesAnEarlierAssignmentAndAllGaps() throws Exception {
        var admin = loggedInAdmin();
        String path = ASSIGN + "/assignments", pending = ASSIGN + "/worksheet?pending=only&q=" + tag;
        var scope = new ScopeSpec(false, Set.of(new DistrictKey("R1","D1")));
        for (boolean imported : List.of(true, false)) {
            var target = create(admin, imported ? "가상 이관 결과" : "가상 연결 결과", "R1");
            long id = target.path("id").asLong();
            String item = ASSIGN + "/items/" + id + "/worksheet";
            admin.post(path, Map.of("items", List.of(change(target, "1", "E-VIRT-1")))).andExpect(status().isOk());
            admin.get(pending).andExpect(jsonPath("$.total").value(1));
            var row = admin.json(admin.get(item)).get("item");
            if (imported) {
                var update = new CallingSheetRepository.Update(Map.of(), List.of(), List.of(), false, null, true,
                        "{\"f\":{\"_notionRounds\":{\"v\":1,\"r\":{\"3\":\"부재\"}}}}");
                assertThat(repository.update(id, update, row.get("rowVersion").asLong(), scope, AuditStamp.system()).outcome())
                        .isEqualTo(CallingSheetRepository.Outcome.OK);
            } else {
                var call = attempt("create");
                call.remove("action");
                call.put("rowVersion", row.get("rowVersion"));
                call.put("roundCode", "3");
                admin.post(NOTION+"/items/"+id+"/attempts", call).andExpect(status().isCreated());
            }
            admin.get(pending).andExpect(jsonPath("$.total").value(0));
            row = admin.json(admin.get(item)).get("item");
            assertThat(row.path("callStatus").asText()).isEqualTo("3차");
            admin.post(path, Map.of("items", List.of(change(row,"1",null))))
                    .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("ROUND_CLOSED"));
            admin.patch(NOTION+"/items/"+id, Map.of("rowVersion",row.get("rowVersion"),
                    "rounds",List.of(Map.of("code","2","callerEmployeeId","E-VIRT-2"))))
                    .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("ROUND_CLOSED"));
            admin.post(path, Map.of("items", List.of(change(row,"4","E-VIRT-2")))).andExpect(status().isOk());
            row = admin.json(admin.get(item)).get("item");
            admin.post(path, Map.of("items", List.of(change(row,"4",null)))).andExpect(status().isOk());
        }
    }

    @Test void duplicateBlocksAssignmentAndReassignmentAtomicallyWhileCancellationAndReviewStillWork() throws Exception {
        var admin = loggedInAdmin();
        String path = ASSIGN + "/assignments", items = NOTION + "/items";
        Map<String,Object> fields = new LinkedHashMap<>(Map.of("targetName",tag + " 가상 중복", "introducerName","가상 인도",
                "regionCode","R1", "districtCode","D1", "foundDate","2026-12-01", "phone","010-0000-1212"));
        var first = admin.json(admin.post(items,fields).andExpect(status().isCreated()));
        var assignment = List.of(Map.of("code","1","callerEmployeeId","E-VIRT-1"));
        fields.put("rounds", assignment);
        admin.post(items,fields).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DUPLICATE_ASSIGNMENT"));
        admin.get(ASSIGN+"/worksheet?q="+tag).andExpect(jsonPath("$.total").value(1));
        admin.post(path,Map.of("items",List.of(change(first,"1","E-VIRT-1")))).andExpect(status().isOk());
        fields.remove("rounds");
        fields.put("targetName",tag+"가상중복");
        var second = admin.json(admin.post(items,fields).andExpect(status().isCreated()));
        String one = ASSIGN+"/items/"+first.get("id").asText()+"/worksheet";
        String two = NOTION+"/items/"+second.get("id").asText();
        first = admin.json(admin.get(one).andExpect(jsonPath("$.item.assignmentDuplicate").value(true))).get("item");
        admin.get(two+"/worksheet").andExpect(jsonPath("$.item.assignmentDuplicate").value(true));
        var clean = create(admin,"가상 별도","R1");
        admin.post(path,Map.of("items",List.of(change(clean,"1","E-VIRT-1"), change(second,"1","E-VIRT-2"))))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DUPLICATE_ASSIGNMENT"));
        admin.get(ASSIGN+"/items/"+clean.get("id").asText()+"/worksheet").andExpect(jsonPath("$.item.rounds").isEmpty());
        var replacement = change(first,"1","E-VIRT-2");
        replacement.put("reassign", true);
        admin.post(path,Map.of("items",List.of(replacement))).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("DUPLICATE_ASSIGNMENT"));
        admin.patch(two,Map.of("rowVersion",second.get("rowVersion"),"rounds",assignment)).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("DUPLICATE_ASSIGNMENT"));
        admin.post(path,Map.of("items",List.of(change(first,"1",null)))).andExpect(status().isOk());
        admin.patch(two, Map.of("rowVersion",second.get("rowVersion"),"phone","010-0000-3434")).andExpect(status().isOk());
        var revised = admin.json(admin.get(two+"/worksheet")).get("item");
        admin.patch(two,Map.of("rowVersion",revised.get("rowVersion"),"rounds",assignment,"phone","010-0000-1212"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DUPLICATE_ASSIGNMENT"));
        admin.post(path,Map.of("items",List.of(change(revised,"1","E-VIRT-1")))).andExpect(status().isOk());
    }

    @Test void pendingIgnoresDatesProtectsBatchesAndReopensOnlyAfterResultOrCancellation() throws Exception {
        var admin = loggedInAdmin();
        var lead = loggedIn(createAccount(createPackage("가상 미진행", perms("callingAssign",rw()), org("R1","D1"))));
        var target = create(admin,"가상 대기","R1");
        var next = create(admin,"가상 신규","R1");
        var other = create(admin,"가상 타지역","R2");
        String path = ASSIGN+"/assignments", id = target.get("id").asText(), item = ASSIGN+"/items/"+id+"/worksheet";
        var first = change(target,"1","E-VIRT-1");
        admin.post(path,Map.of("items",List.of(first,change(other,"1","E-VIRT-1")))).andExpect(status().isOk());
        var row = lead.json(lead.get(item)).get("item");
        lead.put(path+"/date",Map.of("id",id,"rowVersion",row.get("rowVersion"),"code","1","assignedDate","2025-01-01"))
                .andExpect(status().isOk());
        row = lead.json(lead.get(item)).get("item");
        String pending = "/worksheet?pending=only&includePendingCount=true&q="+tag+"&assignedFrom=2026-12-27&foundFrom=2026-12-27";
        for (var base : List.of(ASSIGN,NOTION,"/api/programs/callingSheet")) {
            var result = admin.json(admin.get(base+pending+"&size=1").andExpect(status().isOk()));
            assertThat(result.path("total").asLong()).isEqualTo(2);
            assertThat(result.path("items")).hasSize(1);
            assertThat(result.path("pendingTotal").asLong()).isGreaterThanOrEqualTo(2);
        }
        lead.get(ASSIGN+pending).andExpect(jsonPath("$.total").value(1)).andExpect(jsonPath("$.items[0].id").value(id));
        lead.get(ASSIGN+"/worksheet?pending=exclude&q="+tag).andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].id").value(next.get("id").asText()));
        lead.get(ASSIGN+"/worksheet?pending=exclude&q="+tag+"&callStatus=1차").andExpect(jsonPath("$.total").value(0));
        // A previously opened sheet may still send the obsolete exclusion filter.
        admin.get(NOTION+"/worksheet?pending=exclude&q="+tag+"&callStatus=1차").andExpect(jsonPath("$.total").value(2));
        admin.get("/api/programs/callingSheet/worksheet?pending=exclude&q="+tag).andExpect(jsonPath("$.total").value(3));
        for (String code : List.of("1","2")) {
            lead.post(path,Map.of("items",List.of(change(next,"1","E-VIRT-1"),change(row,code,"E-VIRT-2"))))
                    .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("ASSIGNMENT_PENDING"));
        }
        admin.patch(NOTION+"/items/"+id, Map.of("rowVersion",row.get("rowVersion"),"rounds",
                List.of(Map.of("code","2","callerEmployeeId","E-VIRT-2")))).andExpect(status().isConflict());
        lead.get(ASSIGN+"/items/"+next.get("id").asText()+"/worksheet").andExpect(jsonPath("$.item.rounds").isEmpty());
        lead.post(ASSIGN+"/items/with-results",Map.of("items",List.of(Map.of("id",id,"rowVersion",row.get("rowVersion"),
                "attempts",List.of(attempt("create")))))).andExpect(status().isOk());
        lead.get(ASSIGN+pending).andExpect(jsonPath("$.total").value(0));
        lead.get(ASSIGN+"/worksheet?pending=exclude&q="+tag+"&callStatus=1차").andExpect(jsonPath("$.total").value(1));
        row = lead.json(lead.get(item)).get("item");
        lead.post(path,Map.of("items",List.of(change(row,"2","E-VIRT-2")))).andExpect(status().isOk());
        lead.get(ASSIGN+pending).andExpect(jsonPath("$.total").value(1));
        lead.get(ASSIGN+pending+"&pendingCaller=E:E-VIRT-1").andExpect(jsonPath("$.total").value(0));
        lead.get(ASSIGN+pending+"&pendingCaller=E:E-VIRT-2").andExpect(jsonPath("$.total").value(1));
        row = lead.json(lead.get(item)).get("item");
        lead.post(path,Map.of("items",List.of(change(row,"2",null)))).andExpect(status().isOk());
        lead.get(ASSIGN+pending).andExpect(jsonPath("$.total").value(0));
    }

    private static long remaining(JsonNode sheet, String key) {
        long sum = 0, count = 0;
        for (var caller : sheet.path("pendingCallers")) {
            sum += caller.path("count").asLong();
            if (caller.path("key").asText().equals(key)) count = caller.path("count").asLong();
        }
        assertThat(sum).isEqualTo(sheet.path("pendingTotal").asLong());
        return count;
    }

    @Test void pendingCallerSummarySpansPagesAndFollowsBulkReassignmentAndCancellationWithinScope() throws Exception {
        var admin = loggedInAdmin();
        var user = loggedIn(createAccount(createPackage("가상 담당별", perms("callingAssign",rw()), org("R1","D1"))));
        String list = ASSIGN+"/worksheet?pending=only&size=1&q="+tag, path = ASSIGN+"/assignments";
        var before = user.json(user.get(list).andExpect(status().isOk()));
        var one = create(admin,"가상 첫째","R1");
        var two = create(admin,"가상 둘째","R1");
        var other = create(admin,"가상 다른지역","R2");
        admin.post(path,Map.of("items",List.of(change(one,"1","E-VIRT-1"),change(two,"1","E-VIRT-1"),
                change(other,"1","E-VIRT-1")))).andExpect(status().isOk());
        var assigned = user.json(user.get(list+"&pendingCaller=E:E-VIRT-1").andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(2)).andExpect(jsonPath("$.items.length()").value(1)));
        assertThat(remaining(assigned,"E:E-VIRT-1")).isEqualTo(remaining(before,"E:E-VIRT-1")+2);
        var a = change(assigned.path("items").get(0),"1","E-VIRT-2");
        var b = change(user.json(user.get(list+"&page=2")).path("items").get(0),"1","E-VIRT-2");
        a.put("reassign",true);
        b.put("reassign",true);
        user.post(path,Map.of("items",List.of(a,b))).andExpect(status().isOk());
        var moved = user.json(user.get(list+"&pendingCaller=E:E-VIRT-1").andExpect(jsonPath("$.total").value(0)));
        assertThat(remaining(moved,"E:E-VIRT-1")).isEqualTo(remaining(before,"E:E-VIRT-1"));
        assertThat(remaining(moved,"E:E-VIRT-2")).isEqualTo(remaining(before,"E:E-VIRT-2")+2);
        user.post(path,Map.of("items",List.of(a,b))).andExpect(status().isConflict());
        var items = user.json(user.get(ASSIGN+"/worksheet?pending=only&q="+tag+"&pendingCaller=E:E-VIRT-2")
                .andExpect(jsonPath("$.total").value(2))).path("items");
        user.post(path,Map.of("items",List.of(change(items.get(0),"1",null),change(items.get(1),"1",null))))
                .andExpect(status().isOk());
        var after = user.json(user.get(list).andExpect(jsonPath("$.total").value(0)));
        assertThat(remaining(after,"E:E-VIRT-2")).isEqualTo(remaining(before,"E:E-VIRT-2"));
        admin.get(list).andExpect(jsonPath("$.total").value(1));
    }

    @Test void bulkCancelClearsOnlyPendingAssignmentsWithoutWritingArchiveEntries() throws Exception {
        var lead = loggedInAdmin();
        var one = create(lead, "가상 취소 하나", "R1");
        var two = create(lead, "가상 취소 둘", "R1");
        long first = one.get("id").asLong(), second = two.get("id").asLong();
        String path = ASSIGN + "/assignments";
        var scope = new ScopeSpec(false, Set.of(new DistrictKey("R1", "D1")));
        String today = lead.json(lead.get(ASSIGN + "/options")).get("today").asText();
        String period = path + "?assignedFrom=" + today + "&assignedTo=" + today;
        lead.post(path, Map.of("items", List.of(change(one,"1","E-VIRT-1"), change(two,"1","E-VIRT-1"))))
                .andExpect(status().isOk());
        String firstView = ASSIGN + "/items/" + first + "/worksheet";
        String secondView = ASSIGN + "/items/" + second + "/worksheet";
        var a = lead.json(lead.get(firstView)).get("item");
        var b = lead.json(lead.get(secondView)).get("item");
        var replacement = change(b,"1","E-VIRT-2");
        lead.post(path, Map.of("items", List.of(replacement))).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("ASSIGNMENT_PENDING"));
        replacement.put("reassign", true);
        lead.post(path, Map.of("items", List.of(replacement))).andExpect(status().isOk());
        b = lead.json(lead.get(secondView)).get("item");
        String original = repository.find(first,scope,false).orElseThrow().sourceEnc();
        String reassigned = repository.find(second,scope,false).orElseThrow().sourceEnc();
        assertThat(AssignmentHistory.entries(reassigned)).hasSize(1);
        lead.post(path, Map.of("items", List.of(change(a,"1",null), change(b,"1",null)))).andExpect(status().isOk());

        for (long id : List.of(first, second)) {
            var after = repository.find(id,scope,false).orElseThrow();
            assertThat(after.rounds()).isEmpty();
            assertThat(after.sourceEnc()).isEqualTo(id == first ? original : reassigned);
        }
        var rows = lead.json(lead.get(period).andExpect(status().isOk())).get("items");
        assertThat(rows).noneMatch(row -> row.path("id").asLong() == first);
        assertThat(rows).anyMatch(row -> row.path("id").asLong() == second
                && row.path("archived").size() == 1 && row.at("/archived/0/nextCaller").isTextual());
        var cancelled = lead.json(lead.get(firstView)).get("item");
        lead.post(path, Map.of("items", List.of(change(cancelled,"1","E-VIRT-2")))).andExpect(status().isOk());
        assertThat(lead.json(lead.get(firstView)).at("/item/rounds/0/code").asText()).isEqualTo("1");
    }

    @Test void legacyCancellationsDoNotAppearAlongsideCallerChanges() {
        var history = AssignmentHistory.entries("""
                {"f":{"_assignmentHistory":[{"code":"1","callerName":"가상취소"},
                    {"code":"2","callerName":"가상이전","nextCaller":"가상변경"}]}}
                """);
        assertThat(history).extracting(AssignmentHistory.Entry::code).containsExactly("2");
    }

    @Test void correctOnlyTheSelectedAssignmentDayAcrossKoreanMidnightEvenAfterCompletion() throws Exception {
        var admin = loggedInAdmin();
        var lead = loggedIn(createAccount(createPackage("가상 날짜 수정", perms("callingAssign", rw()), org("R1","D1"))));
        var reader = loggedIn(createAccount(createPackage("가상 날짜 조회", perms("callingAssign", ro()), org("R1","D1"))));
        var target = create(admin, "가상 날짜", "R1");
        long id = target.path("id").asLong();
        var scope = new ScopeSpec(false, Set.of(new DistrictKey("R1","D1")));
        var stamp = new AuditStamp("test","test","127.0.0.1",LocalDate.of(2026,12,22).atTime(15,12,34));
        var upsert = new CallingSheetRepository.Update(Map.of(),
                List.of(new RoundEntry("1","1차",null,"가상현재","E-VIRT-1")), List.of(),false,null,false,null);
        repository.update(id,upsert,target.path("rowVersion").asLong(),scope,stamp);
        String item = ASSIGN + "/items/" + id + "/worksheet", url = ASSIGN + "/assignments/date";
        var row = lead.json(lead.get(item)).path("item");
        var input = new LinkedHashMap<String,Object>();
        input.put("id",id); input.put("rowVersion",row.get("rowVersion")); input.put("code","1");
        input.put("assignedDate","2026-12-22");
        reader.put(url,input).andExpect(status().isForbidden());
        input.put("id",create(admin,"가상 외부 날짜","R2").path("id").asLong());
        lead.put(url,input).andExpect(status().isNotFound());
        input.put("id",id); input.put("assignedDate","2026-02-30");
        lead.put(url,input).andExpect(status().isBadRequest());
        input.put("assignedDate","2026-12-22"); input.put("code","2");
        lead.put(url,input).andExpect(status().isConflict());
        input.put("code","1");
        lead.put(url,input).andExpect(status().isOk()).andExpect(jsonPath("$.assignedAt").value("2026-12-21T15:12:34Z"));
        lead.put(url,input).andExpect(status().isConflict());
        row = lead.json(lead.get(item)).path("item");
        lead.post(ASSIGN + "/items/with-results", Map.of("items",List.of(Map.of("id",id,
                "rowVersion",row.get("rowVersion"),"attempts",List.of(attempt("create")))))).andExpect(status().isOk());
        row = lead.json(lead.get(item)).path("item");
        lead.post(ASSIGN + "/assignments", Map.of("items",List.of(change(row,"2","E-VIRT-2")))).andExpect(status().isOk());
        row = lead.json(lead.get(item)).path("item");
        input.put("rowVersion",row.get("rowVersion")); input.put("assignedDate","2026-12-16");
        lead.put(url,input).andExpect(status().isOk());
        var after = lead.json(lead.get(item)).path("item");
        assertThat(after.at("/rounds/0/assignedAt").asText()).isEqualTo("2026-12-15T15:12:34Z");
        assertThat(after.at("/rounds/0/callerEmployeeId")).isEqualTo(row.at("/rounds/0/callerEmployeeId"));
        assertThat(after.at("/rounds/1")).isEqualTo(row.at("/rounds/1"));
        assertThat(after.path("roundResults")).isEqualTo(row.path("roundResults"));
        assertThat(after.at("/roundResults/1/date").asText()).isEqualTo("2026-12-17");
        admin.post(BASE + "/samdong/" + id, Map.of("action","defaults","roundCode","1",
                "rowVersion",after.get("rowVersion"),"attemptId",after.at("/roundResults/1/id").asText(),
                "attemptVersion",after.at("/roundResults/1/rowVersion").asText())).andExpect(status().isConflict());
        var mine = BASE + "/worksheet?callerEmployeeId=E-VIRT-1&q=" + tag;
        admin.get(mine + "&assignedFrom=2026-12-16&assignedTo=2026-12-16").andExpect(jsonPath("$.total").value(1));
        admin.get(mine + "&assignedFrom=2026-12-22&assignedTo=2026-12-22").andExpect(jsonPath("$.total").value(0));
    }

    @Test void bulkAssignmentDateGroupsRoundsAndRollsBackIfAnySelectionIsStaleOrOutOfScope() throws Exception {
        var admin = loggedInAdmin();
        var lead = loggedIn(createAccount(createPackage("일괄 날짜 수정", perms("callingAssign", rw()), org("R1","D1"))));
        var reader = loggedIn(createAccount(createPackage("일괄 날짜 조회", perms("callingAssign", ro()), org("R1","D1"))));
        var first = create(admin, "가상 일괄 A", "R1");
        var second = create(admin, "가상 일괄 B", "R1");
        var outside = create(admin, "가상 일괄 C", "R2");
        var scope = new ScopeSpec(false, Set.of(new DistrictKey("R1","D1")));
        for (var target : List.of(first, second)) {
            for (int code = 1; code <= 2; code++) {
                var upsert = new CallingSheetRepository.Update(Map.of(),
                        List.of(new RoundEntry("" + code, code + "차", null, "가상" + code, "E-VIRT-" + code)),
                        List.of(), false, null, false, null);
                var stamp = new AuditStamp("test","test","127.0.0.1",LocalDate.of(2026,12,20 + code).atTime(14 + code,20,30));
                repository.update(target.path("id").asLong(), upsert, target.path("rowVersion").asLong() + code - 1, scope, stamp);
            }
        }
        String url = ASSIGN + "/assignments/date/batch";
        String aPath = ASSIGN + "/items/" + first.path("id").asText() + "/worksheet";
        String bPath = ASSIGN + "/items/" + second.path("id").asText() + "/worksheet";
        var a = lead.json(lead.get(aPath)).path("item");
        var b = lead.json(lead.get(bPath)).path("item");
        var a1 = Map.of("id",a.get("id"),"code","1","rowVersion",a.get("rowVersion"));
        var a2 = Map.of("id",a.get("id"),"code","2","rowVersion",a.get("rowVersion"));
        var b2 = Map.of("id",b.get("id"),"code","2","rowVersion",b.get("rowVersion"));
        var stale = Map.of("id",b.get("id"),"code","2","rowVersion",1);
        var foreign = Map.of("id",outside.get("id"),"code","1","rowVersion",1);
        String date = "2026-12-18";
        var valid = Map.of("assignedDate",date,"items",List.of(a1,b2,a2));
        reader.put(url,valid).andExpect(status().isForbidden());
        lead.put(url,Map.of("assignedDate",date,"items",List.of(a1,a1))).andExpect(status().isBadRequest());
        lead.put(url,Map.of("assignedDate",date,"items",List.of(a1,foreign))).andExpect(status().isNotFound());
        lead.put(url,Map.of("assignedDate",date,"items",List.of(a1,a2,stale))).andExpect(status().isConflict());
        var unchanged = lead.json(lead.get(aPath)).path("item");
        assertThat(unchanged.get("rounds")).isEqualTo(a.get("rounds"));
        assertThat(unchanged.get("rowVersion")).isEqualTo(a.get("rowVersion"));
        lead.put(url,valid).andExpect(status().isOk()).andExpect(jsonPath("$.saved").value(3));
        var updated = lead.json(lead.get(aPath)).path("item");
        assertThat(updated.get("rowVersion").asLong()).isEqualTo(a.get("rowVersion").asLong() + 1);
        assertThat(updated.at("/rounds/0/assignedAt").asText()).isEqualTo("2026-12-17T15:20:30Z");
        assertThat(updated.at("/rounds/1/assignedAt").asText()).isEqualTo("2026-12-17T16:20:30Z");
        var other = lead.json(lead.get(bPath)).path("item");
        assertThat(other.at("/rounds/0")).isEqualTo(b.at("/rounds/0"));
        assertThat(other.at("/rounds/1/assignedAt").asText()).isEqualTo("2026-12-17T16:20:30Z");
    }

    @Test void roundHistoryShowsOnlyTheSelectedCurrentRoundAndChecksScopeAndVersion() throws Exception {
        var admin = loggedInAdmin();
        var reader = loggedIn(createAccount(createPackage("가상 이력 조회", perms("callingAssign", ro()), org("R1","D1"))));
        var outside = loggedIn(createAccount(createPackage("가상 외부 이력", perms("callingAssign", ro()), org("R2","D1"))));
        var caller = loggedIn(createAccount(createPackage("가상 콜링 전용", perms("callingDistribute", ro()), org("R1","D1"))));
        var target = create(admin, "가상 이력 대상", "R1");
        long id = target.path("id").asLong();
        var scope = new ScopeSpec(false, Set.of(new DistrictKey("R1","D1")));
        var row = repository.find(id, scope, false).orElseThrow();
        String source = """
                {"f":{"_assignmentHistory":[
                  {"code":"1","callerName":"다른차수","nextCaller":"다른담당"},
                  {"code":"2","callerName":"가상취소","endedAt":"2026-12-20T01:00:00Z"},
                  {"code":"2","callerName":"가상이전","callerEmployeeId":"E-VIRT-1","nextCaller":"가상현재",
                   "assignedAt":"2026-12-21T01:00:00Z","endedAt":"2026-12-22T01:00:00Z"}
                ]}}
                """;
        var update = new CallingSheetRepository.Update(Map.of(),
                List.of(new RoundEntry("2","2차",null,"가상현재","E-VIRT-2")), List.of(), false, null, true, source);
        var stamp = new AuditStamp("test", "test", "127.0.0.1", LocalDate.now().atTime(1,0));
        assertThat(repository.update(id,update,row.rowVersion(),scope,stamp).outcome()).isEqualTo(CallingSheetRepository.Outcome.OK);
        var current = repository.find(id,scope,false).orElseThrow();
        String path = ASSIGN + "/assignments/history?id=" + id + "&rowVersion=" + current.rowVersion() + "&code=";
        var events = reader.json(reader.get(path + "2").andExpect(status().isOk()));
        assertThat(events).hasSize(2);
        assertThat(events.at("/0/callerName").asText()).isEqualTo("가상취소");
        assertThat(events.at("/1/nextCaller").asText()).isEqualTo("가상현재");
        assertThat(events.get(1).has("callerEmployeeId")).isFalse();
        reader.get(path + "0").andExpect(status().isBadRequest());
        reader.get(path + "1").andExpect(status().isConflict());
        reader.get(ASSIGN + "/assignments/history?id=" + id + "&code=2&rowVersion=" + row.rowVersion())
                .andExpect(status().isConflict());
        outside.get(path + "2").andExpect(status().isNotFound());
        caller.get(path + "2").andExpect(status().isForbidden());
    }

    @Test void completedAndImportedResultsBlockSingleAndMixedCancellation() throws Exception {
        var admin = loggedInAdmin();
        var lead = loggedIn(createAccount(createPackage("가상 과거 배분", perms("callingAssign", rw()), org("R1","D1"))));
        var target = create(admin, "가상 과거 배분", "R1");
        long id = target.get("id").asLong();
        String path = ASSIGN + "/assignments", item = ASSIGN + "/items/" + id + "/worksheet";
        var scope = new ScopeSpec(false, Set.of(new DistrictKey("R1", "D1")));
        var today = LocalDate.parse(lead.json(lead.get(ASSIGN + "/options")).get("today").asText());
        // 15:00 UTC is the start of the next day in Korea.
        for (int code = 1; code <= 3; code++) {
            var row = repository.find(id, scope, false).orElseThrow();
            var stamp = new AuditStamp("test", "test", "127.0.0.1", today.minusDays(code == 1 ? 9 : 2).atTime(LocalTime.of(15,0)));
            var round = new RoundEntry(Integer.toString(code), code + "차", null, "가상 콜링자", "E-VIRT-1");
            var update = new CallingSheetRepository.Update(Map.of(), List.of(round), List.of(), false, null, code == 1,
                    "{\"f\":{\"_notionRounds\":{\"v\":1,\"r\":{\"2\":\"부재\"}}}}");
            assertThat(repository.update(id,update,row.rowVersion(),scope,stamp).outcome()).isEqualTo(CallingSheetRepository.Outcome.OK);
        }
        var row = lead.json(lead.get(item)).get("item");
        var call = attempt("create"); call.put("notes","기존 메모");
        call.put("details",Map.of("meetingTime","17:30","preferredPlace","가상역"));
        lead.post(ASSIGN + "/items/with-results",Map.of("items",List.of(Map.of("id",id,"rowVersion",row.get("rowVersion"),
                "attempts",List.of(call))))).andExpect(status().isOk());
        var previous = today.minusDays(8);
        String period = path + "?assignedFrom=" + previous + "&assignedTo=" + previous;
        var past = lead.json(lead.get(period).andExpect(status().isOk())).at("/items/0");
        assertThat(past.path("id").asLong()).isEqualTo(id);
        assertThat(past.at("/roundResults/1/result").asText()).isEqualTo("부재");
        assertThat(past.at("/roundMigrated/2").asText()).isEqualTo("부재");
        row = lead.json(lead.get(item)).get("item");
        var first = change(row,"1",null);
        var second = change(row,"2",null);
        lead.post(path,Map.of("items",List.of(first,second))).andExpect(status().isConflict());
        first.put("clearResults",true); second.put("clearResults",true);
        lead.post(path,Map.of("items",List.of(first,first))).andExpect(status().isBadRequest());
        lead.post(path,Map.of("items",List.of(first,change(row,"3","E-VIRT-1")))).andExpect(status().isBadRequest());
        lead.post(path,Map.of("items",List.of(first,change(row,"4",null)))).andExpect(status().isConflict());
        lead.post(path,Map.of("items",List.of(first,second))).andExpect(status().isConflict());
        lead.post(path,Map.of("items",List.of(change(row,"3",null),second))).andExpect(status().isConflict());
        assertThat(lead.json(lead.get(item)).get("item")).isEqualTo(row);
        assertThat(lead.json(lead.get(period)).at("/items/0/archived")).isEmpty();
        lead.post(path,Map.of("items",List.of(change(row,"3",null)))).andExpect(status().isOk());
        var after = lead.json(lead.get(item)).get("item");
        assertThat(after.path("rounds")).hasSize(2);
        assertThat(after.at("/roundResults/1")).isEqualTo(row.at("/roundResults/1"));
        assertThat(after.at("/roundMigrated/2").asText()).isEqualTo("부재");
        lead.post(path,Map.of("items",List.of(change(after,"2",null)))).andExpect(status().isConflict());
    }

    @Test void completedMeetingCannotBeCancelledEvenByOldClientsOrSheetEdits() throws Exception {
        var lead = loggedInAdmin();
        var target = create(lead,"가상 회차 취소","R1");
        String path = ASSIGN + "/assignments", id = target.get("id").asText(), item = ASSIGN + "/items/" + id + "/worksheet";
        var row = lead.json(lead.get(item)).get("item");
        for (String code : List.of("1","2")) {
            var call = attempt("create");
            call.put("roundCode",code); call.put("date","2026-12-1"+code);
            call.put("result", code.equals("1") ? "부재" : "만픽");
            call.put("details",Map.of("meetingTime","1" + code + ":30","preferredPlace","장소"+code));
            lead.post(ASSIGN + "/items/with-results", Map.of("items",List.of(Map.of("id",id,"rowVersion",row.get("rowVersion"),
                    "rounds",List.of(Map.of("code",code,"callerEmployeeId","E-VIRT-1")), "attempts",List.of(call))))).andExpect(status().isOk());
            if (code.equals("1")) {
                var first = lead.json(lead.get(item)).get("item");
                lead.patch(NOTION + "/items/" + id, Map.of("rowVersion",first.get("rowVersion"),"callResult","차후 재콜링"))
                        .andExpect(status().isOk());
            }
            row = lead.json(lead.get(item)).get("item");
        }
        assertThat(row.at("/latestAttempt/result").asText()).isEqualTo("만픽");
        var second = change(row,"2",null);
        second.put("clearResults", true);
        lead.post(path,Map.of("items",List.of(second))).andExpect(status().isConflict());
        lead.post(path,Map.of("items",List.of(change(row,"2",null)))).andExpect(status().isConflict());
        for (var base : List.of(NOTION, ASSIGN)) {
            lead.patch(base + "/items/" + id, Map.of("rowVersion",row.get("rowVersion"),
                    "rounds",List.of(Map.of("code","2","remove",true)))).andExpect(status().isConflict());
        }
        var after = lead.json(lead.get(item)).get("item");
        assertThat(after.path("rounds")).hasSize(2);
        assertThat(after.at("/roundResults")).isEqualTo(row.at("/roundResults"));
        assertThat(after.at("/latestAttempt/details/meetingTime").asText()).isEqualTo("12:30");
        assertThat(after.at("/latestAttempt/details/preferredPlace").asText()).isEqualTo("장소2");
        assertThat(after.get("rowVersion")).isEqualTo(row.get("rowVersion"));
    }

    @Test void savedCallersArePersonalScopedAndMayBeCleared() throws Exception {
        String path = ASSIGN + "/assignments/defaults";
        var pkg = createPackage("가상 기본 명단", perms("callingAssign", rw()), org("R1","D1"));
        var lead = loggedIn(createAccount(pkg));
        var other = loggedIn(createAccount(pkg));
        lead.put(path, Map.of("ids",List.of("E-VIRT-1"))).andExpect(status().isOk());
        lead.get(path).andExpect(jsonPath("$.members[0].id").value("E-VIRT-1"));
        other.get(path).andExpect(jsonPath("$.configured").value(false));
        lead.put(path, Map.of("ids",List.of("UNKNOWN"))).andExpect(status().isBadRequest());
        lead.get(path).andExpect(jsonPath("$.members.length()").value(1));
        lead.put(path, Map.of("ids",List.of())).andExpect(status().isOk());
        lead.get(path).andExpect(jsonPath("$.members.length()").value(0));
    }

    @Test void personalSamdongSettingsNeverTakeADestinationOrTriggerSending() throws Exception {
        var user = loggedIn(createAccount(createPackage("가상 삼동", perms("callingDistribute", ro()), org("R1","D1"))));
        String path = "/api/auth/samdong";
        user.postWithoutCsrf(path, Map.of("action","begin")).andExpect(status().isForbidden());
        user.post(path, Map.of("action","send","telegramId","123")).andExpect(status().isBadRequest());
        user.post(path, Map.of("action","unlink","version","")).andExpect(status().isBadRequest());
        user.post(path, Map.of("action","confirm","confirm","bad")).andExpect(status().isBadRequest());
        user.get("/api/admin/after-telegram").andExpect(status().isForbidden());
        assertThat(SamdongClient.identity("A","11")).hasSize(64)
                .isNotEqualTo(SamdongClient.identity("A","12")).isNotEqualTo(SamdongClient.identity("A1","1"));
    }

    @Test void samdongHandoffRespectsAssignmentScopeAndRequiresAValidVersion() throws Exception {
        var admin = loggedInAdmin();
        var caller = loggedIn(createAccount(createPackage("가상 삼동", perms("callingDistribute", rw()), org("R1","D1"))));
        var reader = loggedIn(createAccount(createPackage("가상 열람", perms("callingDistribute", ro()), org("R1","D1"))));
        var row = create(admin, "가상 양식", "R1");
        String id = row.path("id").asText();
        String route = BASE + "/samdong/" + id;
        var request = new LinkedHashMap<String,Object>();
        request.put("action", "defaults");
        request.put("rowVersion", row.path("rowVersion").asLong());
        request.put("roundCode", "1");
        reader.post(route, request).andExpect(status().isForbidden());
        caller.postWithoutCsrf(route, request).andExpect(status().isForbidden());
        caller.post(route, request).andExpect(status().isConflict());
        caller.post(BASE + "/samdong/" + create(admin, "가상 외부", "R2").path("id").asText(), request)
                .andExpect(status().isNotFound());
        admin.post(ASSIGN + "/assignments", Map.of("items", List.of(change(row,"1","E-VIRT-1")))).andExpect(status().isOk());
        caller.post(route, request).andExpect(status().isConflict());
        var item = admin.json(admin.get(ASSIGN + "/items/" + id + "/worksheet")).path("item");
        request.put("rowVersion", item.path("rowVersion").asLong());
        caller.post(route, request).andExpect(status().isConflict());
        var attempt = attempt("create");
        attempt.put("result","만픽");
        caller.post(BASE + "/results", Map.of("items",List.of(Map.of("id",id,"rowVersion",item.get("rowVersion"),
                "attempts",List.of(attempt))))).andExpect(status().isOk());
        item = admin.json(admin.get(ASSIGN + "/items/" + id + "/worksheet")).path("item");
        request.put("rowVersion", item.path("rowVersion").asLong());
        request.put("attemptId",item.at("/roundResults/1/id").asText());
        request.put("attemptVersion",item.at("/roundResults/1/rowVersion").asText());
        caller.post(route, request).andExpect(status().isOk()).andExpect(jsonPath("$.districtNumber").isString())
                .andExpect(jsonPath("$.districtLeader").isString()).andExpect(jsonPath("$.phone").doesNotExist());
        request.put("action", "prepare");
        request.put("category", "노방");
        request.put("text", "가상 양식");
        request.put("introducerName", "별도 인도자");
        request.put("districtNumber", "11");
        caller.post(route, request).andExpect(status().isBadRequest());
        request.put("districtNumber", "3");
        request.put("introducerName", "가상 | 오류");
        caller.post(route, request).andExpect(status().isBadRequest());
        request.put("introducerName", "별도 인도자");
        request.put("attemptId", "stale");
        caller.post(route, request).andExpect(status().isConflict());
    }

    @Test void callDetailsSurviveEditsAndAreExportedOnlyForCurrentManpik() throws Exception {
        var admin = loggedInAdmin();
        var lead = loggedIn(createAccount(createPackage("가상 만픽", perms("callingAssign", full()), org("R1","D1"))));
        var row = create(admin, "가상 만픽 확인", "R1");
        String id = row.path("id").asText(), path = ASSIGN + "/items/" + id;
        String export = ASSIGN + "/export/manpik?q=" + tag;
        lead.post(ASSIGN + "/assignments", Map.of("items", List.of(change(row,"1","E-VIRT-1")))).andExpect(status().isOk());
        row = lead.json(lead.get(path + "/worksheet")).path("item");
        var call = attempt("create");
        call.put("result","만픽"); call.put("notes","약속 메모");
        call.put("details", Map.of("preferredPlace","역 입구", "schoolWork","학교 010-1234-5678", "mbti","INFP", "meetingDate","2026-12-20","meetingTime","12:30"));
        var body = Map.of("operationId", UUID.randomUUID().toString(), "rowVersion", row.path("rowVersion").asLong(),
                "roundRevisions", Map.of(), "attempts", List.of(call));
        row = lead.json(lead.post(path + "/autosave",body).andExpect(status().isOk())).path("item");
        lead.post(path + "/autosave",body).andExpect(jsonPath("$.replayed").value(true));
        var latest = row.at("/roundResults/1");
        assertThat(latest.at("/details/schoolWork").asText()).contains("학교").doesNotContain("1234");
        assertThat(latest.at("/details/mbti").asText()).isEqualTo("INFP");
        var exported = lead.json(lead.get(export).andExpect(status().isOk()));
        assertThat(exported.at("/0/latestAttempt/details/preferredPlace").asText()).isEqualTo("역 입구");
        assertThat(exported.at("/0/latestAttempt/details/meetingDate").asText()).isEqualTo("2026-12-20");
        assertThat(exported.at("/0/latestAttempt/details/meetingTime").asText()).isEqualTo("12:30");
        assertThat(exported.at("/0/assignedCallerName").asText()).isNotBlank()
                .isNotEqualTo("가상 콜링자");
        assertThat(exported.get(0).has("phone")).isFalse();
        lead.post(ASSIGN + "/export/samdong/" + id, Map.of("action", "defaults",
                "rowVersion", exported.at("/0/rowVersion").asLong(), "attemptId", latest.path("id").asText(),
                "attemptVersion", latest.path("rowVersion").asText())).andExpect(status().isOk());
        assertThat(exported.get(0).has("roundResults")).isFalse();
        assertThat(lead.json(lead.post(export,Map.of(id,"1")).andExpect(status().isOk()))).hasSize(1);
        assertThat(lead.json(lead.post(export,Map.of(id,"2")).andExpect(status().isOk()))).isEmpty();
        call.put("action","edit"); call.put("callingId",latest.path("id").asText());
        call.put("callingVersion",latest.path("rowVersion").asLong()); call.put("notes","변경");
        call.put("details", Map.of("preferredPlace","학교 앞", "schoolWork","", "mbti","ENTP"));
        lead.post(ASSIGN + "/items/with-results", Map.of("items", List.of(Map.of("id",id,
                "rowVersion",row.path("rowVersion").asLong(),"attempts",List.of(call))))).andExpect(status().isOk());
        row = lead.json(lead.get(path + "/worksheet")).path("item");
        assertThat(row.at("/latestAttempt/details/mbti").asText()).isEqualTo("ENTP");
        assertThat(row.at("/latestAttempt/notes").asText()).isEqualTo("변경");
        assertThat(row.at("/latestAttempt/details/meetingTime").asText()).isEqualTo("12:30");
        assertThat(row.at("/latestAttempt/details/meetingDate").asText()).isEqualTo("2026-12-20");
        admin.patch(NOTION + "/items/" + id, Map.of("rowVersion",row.path("rowVersion").asLong(),"callResult","부재"))
                .andExpect(status().isOk());
        assertThat(lead.json(lead.get(export))).isEmpty();
        row = lead.json(lead.get(path + "/worksheet")).path("item");
        var reset = Map.of("action","reset", "roundCode","1", "revision",row.at("/roundRevisions/1").asText());
        lead.post(ASSIGN + "/items/with-results", Map.of("items", List.of(Map.of("id",id,
                "rowVersion",row.path("rowVersion").asLong(),"attempts",List.of(reset))))).andExpect(status().isOk());
        assertThat(lead.json(lead.get(path + "/worksheet")).at("/item/roundResults")).isEmpty();
    }

    @Test void readOnlyAssignMenuCannotAssign() throws Exception {
        var admin = loggedInAdmin();
        var viewer = loggedIn(createAccount(createPackage("가상 팀장 조회", perms("callingAssign", ro()), org("R1", "D1"))));
        var row = create(admin, "가상 팀장 조회 대상", "R1");
        viewer.get(ASSIGN + "/options").andExpect(jsonPath("$.canWrite").value(false));
        viewer.put(ASSIGN + "/assignments/defaults", Map.of("ids",List.of())).andExpect(status().isForbidden());
        viewer.get(ASSIGN + "/export/manpik").andExpect(status().isForbidden());
        viewer.post(ASSIGN + "/assignments", Map.of("items", List.of(change(row,"1","E-VIRT-1")))).andExpect(status().isForbidden());
        viewer.post(ASSIGN + "/items/batch", assignment(row)).andExpect(status().isForbidden());
        viewer.put(ASSIGN + "/notion/views", Map.of()).andExpect(status().isForbidden());
    }
}
