package com.smoa.calling;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.io.ByteArrayInputStream;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.ActiveProfiles;
import com.fasterxml.jackson.databind.JsonNode;
import com.smoa.support.ApiTestBase;
import com.smoa.support.TestClient;

@ActiveProfiles({"local-memory", "calling-round-preview"})
class CallingSheetRoundPreviewTest extends ApiTestBase {
    private static final String BASE = "/api/programs/callingSheet";
    private static final String NOTION = "/api/programs/callingSheetNotion";
    private static final String MANAGE = "/api/programs/callingManage";

    @org.springframework.beans.factory.annotation.Autowired
    private com.smoa.callingsheet.memory.MemoryCallingSheetRepository sheetRows;

    @Test
    void autosaveGuardsTheRoundSnapshotAndReplaysWithoutReinsertingOrRenewingManualResults() throws Exception {
        var admin = loggedInAdmin();
        var coordinator = loggedIn(createAccount(createPackage("가상 자동 저장 담당",
                perms("callingSheetNotion", full()), org("R1", "D1"))));
        var sheet = create(admin, "가상 자동 저장 콜링 연동", "R1");
        String path = NOTION + "/items/" + sheet.path("id").asText();
        String save = path + "/autosave";
        var assignment = new LinkedHashMap<String,Object>();
        assignment.put("rowVersion", sheet.path("rowVersion").asLong());
        assignment.put("operationId", UUID.randomUUID().toString());
        assignment.put("rounds", List.of(Map.of("code", "1", "callerEmployeeId", "E-VIRT-1")));
        coordinator.post(save, assignment).andExpect(status().isBadRequest());
        assignment.put("roundRevisions", Map.of());
        var assigned = coordinator.json(coordinator.post(save, assignment).andExpect(status().isOk())
                .andExpect(jsonPath("$.item.callStatus").value("1차")).andExpect(jsonPath("$.item.attemptCount").value(0))).path("item");

        var pending = new LinkedHashMap<>(body(assigned, "1", "2026-12-15", "10:00", "부재"));
        pending.remove("rowVersion");
        pending.put("action", "create");
        var createRequest = Map.of("operationId", UUID.randomUUID().toString(), "rowVersion", assigned.path("rowVersion").asLong(),
                "attempts", List.of(pending), "roundRevisions", Map.of());
        coordinator.post(save, createRequest).andExpect(status().isForbidden());
        var created = admin.json(admin.post(save, createRequest).andExpect(status().isOk())
                .andExpect(jsonPath("$.replayed").value(false)).andExpect(jsonPath("$.item.attemptCount").value(1))
                .andExpect(jsonPath("$.item.callResult").value("부재"))).path("item");
        var duplicate = admin.json(admin.post(save, createRequest).andExpect(status().isOk())
                .andExpect(jsonPath("$.replayed").value(true))).path("item");
        assertThat(duplicate).isEqualTo(created);
        var revisions = created.path("roundRevisions");
        assertThat(revisions.path("1").asText()).isNotBlank();
        var visible = coordinator.json(coordinator.get(path + "/worksheet").andExpect(status().isOk())).path("item");
        assertThat(visible.path("roundRevisions")).isEqualTo(revisions);
        var missing = new LinkedHashMap<String,Object>();
        missing.put("operationId", UUID.randomUUID().toString());
        missing.put("rowVersion", created.path("rowVersion").asLong());
        missing.put("fields", Map.of("callResult", "구역자체콜링"));
        coordinator.post(save, missing).andExpect(status().isBadRequest());
        missing.put("roundRevisions", Map.of());
        coordinator.post(save, missing).andExpect(status().isConflict());
        var manual = Map.of("operationId", UUID.randomUUID().toString(), "rowVersion", created.path("rowVersion").asLong(),
                "fields", Map.of("callResult", "구역자체콜링"), "roundRevisions", revisions);
        var direct = coordinator.json(coordinator.post(save, manual).andExpect(status().isOk())
                .andExpect(jsonPath("$.item.callResult").value("구역자체콜링"))).path("item");
        var call = created.path("roundResults").path("1");
        String callPath = MANAGE + "/items/" + call.path("id").asText();
        admin.put(callPath, Map.of("rowVersion", call.path("rowVersion").asLong(), "date", "2026-12-15",
                "caller", "가상 콜링자", "round", "1차", "result", "재통화")).andExpect(status().isOk());
        var latest = coordinator.json(coordinator.get(path + "/worksheet").andExpect(status().isOk())
                .andExpect(jsonPath("$.item.callResult").value("재통화"))).path("item");
        assertThat(latest.path("rowVersion")).isEqualTo(direct.path("rowVersion"));
        assertThat(latest.path("roundRevisions")).isNotEqualTo(revisions);
        coordinator.post(save, manual).andExpect(status().isOk()).andExpect(jsonPath("$.replayed").value(true))
                .andExpect(jsonPath("$.item.callResult").value("재통화"));
        for (var stale : List.of(Map.of("fields", Map.of("callResult", "구역자체콜링")),
                Map.of("rounds", List.of(Map.of("code", "1", "callerEmployeeId", "E-VIRT-2"))),
                Map.of("attempts", List.of(Map.of("action", "reset", "roundCode", "1", "revision", revisions.path("1").asText()))))) {
            var request = new LinkedHashMap<String,Object>(stale);
            request.put("operationId", UUID.randomUUID().toString());
            request.put("rowVersion", direct.path("rowVersion").asLong());
            request.put("roundRevisions", revisions);
            admin.post(save, request).andExpect(status().isConflict());
        }
        admin.get(MANAGE + "/page?search=가상 자동 저장 콜링 연동").andExpect(jsonPath("$.total").value(1));
        var reset = Map.of("operationId", UUID.randomUUID().toString(), "rowVersion", latest.path("rowVersion").asLong(),
                "roundRevisions", latest.path("roundRevisions"), "attempts", List.of(Map.of("action", "reset", "roundCode", "1",
                        "revision", latest.path("roundRevisions").path("1").asText())));
        admin.post(save, reset).andExpect(status().isOk()).andExpect(jsonPath("$.item.attemptCount").value(0));
        admin.post(save, createRequest).andExpect(status().isOk()).andExpect(jsonPath("$.replayed").value(true))
                .andExpect(jsonPath("$.item.attemptCount").value(0));
        admin.get(MANAGE + "/page?search=가상 자동 저장 콜링 연동").andExpect(jsonPath("$.total").value(0));
    }

    @Test
    void rejectedSecondRoundRollsBackTheFirstAttemptAssignmentsNotesAndReceipt() throws Exception {
        var admin = loggedInAdmin();
        var row = create(admin, "가상 자동 저장 통합 취소", "R1");
        String path = NOTION + "/items/" + row.path("id").asText();
        var first = new LinkedHashMap<>(body(row, "1", "2026-12-15", "10:00", "부재"));
        first.remove("rowVersion");
        first.put("action", "create");
        var second = new LinkedHashMap<>(first);
        second.put("roundCode", "2");
        second.put("requestId", UUID.randomUUID().toString());
        var request = new LinkedHashMap<String,Object>();
        request.put("operationId", UUID.randomUUID().toString());
        request.put("rowVersion", row.path("rowVersion").asLong());
        request.put("fields", Map.of("notesAppend", "한 번만 추가"));
        request.put("rounds", List.of(Map.of("code", "1", "callerEmployeeId", "E-VIRT-1")));
        request.put("roundRevisions", Map.of());
        request.put("attempts", List.of(first, second));
        admin.post(path + "/autosave", request).andExpect(status().isBadRequest());
        var unchanged = admin.json(admin.get(path + "/worksheet").andExpect(status().isOk())).path("item");
        assertThat(unchanged.path("rowVersion")).isEqualTo(row.path("rowVersion"));
        assertThat(unchanged.path("rounds")).isEmpty();
        assertThat(unchanged.path("notes").asText()).doesNotContain("한 번만 추가");
        admin.get(MANAGE + "/page?search=가상 자동 저장 통합 취소").andExpect(jsonPath("$.total").value(0));
        request.put("attempts", List.of(first));
        admin.post(path + "/autosave", request).andExpect(status().isOk()).andExpect(jsonPath("$.item.attemptCount").value(1))
                .andExpect(jsonPath("$.item.notes").value("한 번만 추가"));
    }

    @Test
    void notionCellBundleProtectsCompletedCallerAndPreservesExistingHistoryDuringOtherEdits() throws Exception {
        var admin = loggedInAdmin(); var sheet = create(admin, "가상 노션 셀 편집 이력 보존", "R1");
        String id = sheet.path("id").asText(), path = NOTION + "/items/" + id;
        admin.patch(BASE + "/items/" + id, Map.of("rowVersion", sheet.path("rowVersion").asLong(), "rounds",
                java.util.List.of(Map.of("code", "1", "callerEmployeeId", "E-VIRT-1")))).andExpect(status().isOk());
        post(admin, item(admin,id), "1", "2026-12-16", "10:00", "부재");
        var history = admin.json(admin.get(path + "/attempts").andExpect(status().isOk()));
        var page = admin.json(admin.get(NOTION + "/worksheet?q=가상 노션 셀 편집 이력 보존&notion=true")
                .andExpect(status().isOk())).path("items").get(0);
        var roundResult = page.path("roundResults").path("1").deepCopy();
        assertThat(roundResult.path("result").asText()).isEqualTo("부재");
        var writer = loggedIn(createAccount(createPackage("노션 통합 셀 편집",
                perms("callingSheetNotion", full(), "callingManage", full()), org("R1", "D1"))));
        var edits = Map.of("id", id, "rowVersion", page.path("rowVersion").asLong(),
                "fields", Map.of("targetName", "가상 노션 셀 편집 후",
                        "manpikInfo", "첫 약속\n둘째 약속", "notesAppend", "가상 추가 메모"),
                "rounds", java.util.List.of(Map.of("code", "1", "callerEmployeeId", "E-VIRT-2")));
        writer.post(NOTION + "/items/with-results", Map.of("items", java.util.List.of(edits)))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("ROUND_CLOSED"));
        var onlyFields = Map.of("id", id, "rowVersion", page.path("rowVersion").asLong(), "fields", edits.get("fields"));
        writer.post(NOTION + "/items/with-results", Map.of("items", java.util.List.of(onlyFields)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.resultsSaved").value(0));
        assertThat(admin.json(admin.get(path + "/attempts").andExpect(status().isOk()))).isEqualTo(history);
        var edited = admin.json(admin.get(NOTION + "/worksheet?q=가상 노션 셀 편집 후&notion=true")
                .andExpect(status().isOk())).path("items").get(0);
        assertThat(edited.path("roundResults").path("1")).isEqualTo(roundResult);
        assertThat(edited.path("callStatus").asText()).isEqualTo("1차");
        assertThat(edited.path("rounds").get(0).path("callerEmployeeId").asText()).isEqualTo("E-VIRT-1");
        writer.patch(path, Map.of("rowVersion", edited.path("rowVersion").asLong(), "rounds",
                java.util.List.of(Map.of("code", "5", "callerEmployeeId", "E-VIRT-2"))))
                .andExpect(status().isOk());
        post(admin, item(admin,id), "2", "2026-12-16", "11:00", "차후 재콜링");
        for (String endpoint : java.util.List.of("/items", "/worksheet", "/stats"))
            writer.get(NOTION + endpoint + "?q=가상 노션 셀 편집 후&callStatus=5차")
                    .andExpect(status().isOk()).andExpect(jsonPath("$.total").value(1));
        writer.get(NOTION + "/column-values?q=가상 노션 셀 편집 후&notion=true&column=callStatus")
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].value").value("5차"));
        byte[] bytes = writer.get(NOTION + "/export/items.xlsx?q=가상 노션 셀 편집 후&notion=true")
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        try (var workbook = new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
            assertThat(workbook.getSheet("콜링시트").getRow(1).getCell(1).getStringCellValue()).isEqualTo("5차");
        }
        var automatic = new LinkedHashMap<String,Object>();
        automatic.put("rowVersion", item(admin,id).path("rowVersion").asLong()); automatic.put("callStatus", null);
        writer.patch(path, automatic).andExpect(status().isBadRequest());
        writer.get(NOTION + "/worksheet?q=가상 노션 셀 편집 후&notion=true").andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].callStatus").value("5차"));
        admin.get(MANAGE + "/page?search=가상 노션 셀 편집").andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(2));
    }

    @Test
    void notionProtectedFieldInCombinedSaveRejectsCallingAndSheetWritesTogether() throws Exception {
        var admin = loggedInAdmin(); var sheet = create(admin, "가상 노션 보호 통합 저장", "R1");
        String id = sheet.path("id").asText();
        var writer = loggedIn(createAccount(createPackage("노션 보호 통합 권한",
                perms("callingSheetNotion", full(), "callingManage", full()), org("R1", "D1"))));
        for (var invalid : Map.<String,Object>of("foundDate", "2026-12-16", "history", java.util.List.of(),
                "notes", "기존 내용 교체", "applicationRemarks", "비고 교체", "callStatus", "임의 차수").entrySet()) {
            var attempt = new LinkedHashMap<String,Object>(body(sheet, "1", "2026-12-16", "12:00", "부재"));
            attempt.remove("rowVersion"); attempt.put("action", "create");
            var row = Map.of("id", id, "rowVersion", sheet.path("rowVersion").asLong(),
                    "fields", Map.of(invalid.getKey(), invalid.getValue()), "attempts", java.util.List.of(attempt));
            writer.post(NOTION + "/items/with-results", Map.of("items", java.util.List.of(row)))
                    .andExpect(status().isBadRequest());
        }
        assertThat(item(admin,id).path("rowVersion")).isEqualTo(sheet.path("rowVersion"));
        writer.get(NOTION + "/items/" + id + "/attempts").andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
        admin.get(MANAGE + "/page?search=가상 노션 보호 통합 저장").andExpect(jsonPath("$.total").value(0));
    }

    @Test
    void coordinatorResultDoesNotCreateCallingAndARealNewerAttemptSupersedesIt() throws Exception {
        var admin = loggedInAdmin();
        var sheet = create(admin, "가상 직접 결과", "R1");
        String id = sheet.path("id").asText();
        admin.patch(BASE+"/items/"+id,Map.of("rowVersion",sheet.path("rowVersion").asLong(),"callResult","구역자체콜링"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.callResult").value("구역자체콜링"));
        admin.get(MANAGE+"/page?search=가상 직접 결과").andExpect(jsonPath("$.total").value(0));
        post(admin,item(admin,id),"1","2026-12-15","11:00","부재");
        sheet = item(admin,id);
        assertThat(sheet.path("callResult").asText()).isEqualTo("부재");
        admin.patch(BASE+"/items/"+id,Map.of("rowVersion",sheet.path("rowVersion").asLong(),"callResult","구역자체콜링"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.callResult").value("구역자체콜링"));
        sheet = item(admin,id);
        admin.patch(BASE+"/items/"+id,Map.of("rowVersion",sheet.path("rowVersion").asLong(),"notes","담당자 없이 작성한 메모"))
                .andExpect(status().isOk());
        assertManualResultViews(admin,"가상 직접 결과",id,"구역자체콜링");
        admin.get(MANAGE+"/page?search=가상 직접 결과").andExpect(jsonPath("$.total").value(1));
        post(admin,item(admin,id),"2","2026-12-15","12:00","만픽");
        admin.get(BASE+"/items/"+id).andExpect(jsonPath("$.callResult").value("만픽"));
        admin.get(MANAGE+"/page?search=가상 직접 결과").andExpect(jsonPath("$.total").value(2));
    }

    @Test
    void equalManualTextIsAnExplicitDecisionAndManagementEditsSupersedeItsSnapshot() throws Exception {
        var admin = loggedInAdmin();
        var sheet = create(admin,"가상 같은 결과","R1");
        String id=sheet.path("id").asText();
        post(admin,sheet,"1","2026-12-15","11:00","부재");
        sheet=item(admin,id);
        long version=sheet.path("rowVersion").asLong();
        admin.patch(BASE+"/items/"+id,Map.of("rowVersion",version,"callResult","부재"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.rowVersion").value(version+1));
        var page=admin.json(admin.get(BASE+"/worksheet?q=가상 같은 결과").andExpect(status().isOk())).path("items").get(0);
        var call=page.path("roundResults").path("1");
        admin.put(MANAGE+"/items/"+call.path("id").asText(),Map.of("rowVersion",call.path("rowVersion").asLong(),
                "date","2026-12-15","time","11:00","caller","가상 콜링자","round","1차","result","재통화"))
                .andExpect(status().isOk());
        admin.get(BASE+"/items/"+id).andExpect(jsonPath("$.callResult").value("재통화"));
        admin.patch(BASE+"/items/"+id,Map.of("rowVersion",version,"callResult","거절"))
                .andExpect(status().isConflict());
        admin.patch(BASE+"/items/"+id,Map.of("rowVersion",item(admin,id).path("rowVersion").asLong(),"_manualCallResult",Map.of()))
                .andExpect(status().isBadRequest());
    }

    @Test
    void resettingOrDeletingHistoricalCallsDoesNotResurrectTheirResultOverAManualDecision() throws Exception {
        var admin=loggedInAdmin();
        var sheet=admin.json(admin.post(BASE+"/items",Map.of("targetName","가상 수동 결과 보존","regionCode","R1","districtCode","D1",
                "callStatus","1차","callResult","거절" )).andExpect(status().isCreated()));
        String id=sheet.path("id").asText();
        post(admin,sheet,"1","2026-12-15","11:00","부재");
        post(admin,item(admin,id),"2","2026-12-15","12:00","차후 재콜링");
        sheet=item(admin,id);
        admin.patch(BASE+"/items/"+id,Map.of("rowVersion",sheet.path("rowVersion").asLong(),"callResult","구역자체콜링"))
                .andExpect(status().isOk());
        for(String round:java.util.List.of("2","1")) {
            var page=admin.json(admin.get(BASE+"/worksheet?q=가상 수동 결과 보존").andExpect(status().isOk())).path("items").get(0);
            admin.post(BASE+"/items/"+id+"/attempts/reset",Map.of("rowVersion",page.path("rowVersion").asLong(),"roundCode",round,
                    "revision",page.path("roundRevisions").path(round).asText())).andExpect(status().isOk());
            admin.get(BASE+"/items/"+id).andExpect(jsonPath("$.callResult").value("구역자체콜링"));
        }
        admin.get(MANAGE+"/page?search=가상 수동 결과 보존").andExpect(jsonPath("$.total").value(0));
    }

    @Test
    void sheetCoordinatorUsesCodesOnlyAndCannotCreateFreeTextResults() throws Exception {
        var admin=loggedInAdmin();var sheet=create(admin,"가상 시트 담당 결과","R1");
        String id=sheet.path("id").asText();
        var coordinator=loggedIn(createAccount(createPackage("결과 조정",perms("callingSheet",full()),org("R1","D1"))));
        coordinator.patch(BASE+"/items/"+id,Map.of("rowVersion",sheet.path("rowVersion").asLong(),"callResult","확인 010-0000-4321"))
                .andExpect(status().isBadRequest());
        coordinator.patch(BASE+"/items/"+id,Map.of("rowVersion",sheet.path("rowVersion").asLong(),"callResult","환비"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.callResult").value("환비"));
        admin.get(MANAGE+"/page?search=가상 시트 담당 결과").andExpect(jsonPath("$.total").value(0));
    }

    private void assertManualResultViews(TestClient admin,String name,String id,String result) throws Exception {
        for(String suffix:java.util.List.of("", "&notion=true")) {
            admin.get(BASE+"/items?q="+name+"&callResult="+result+suffix).andExpect(jsonPath("$.total").value(1))
                    .andExpect(jsonPath("$.items[0].callResult").value(result));
            admin.get(BASE+"/worksheet?q="+name+suffix).andExpect(jsonPath("$.items[0].callResult").value(result))
                    .andExpect(jsonPath("$.items[0].latestAttempt.result").value("부재"));
            admin.get(BASE+"/stats?q="+name+"&callResult="+result+suffix).andExpect(jsonPath("$.total").value(1))
                    .andExpect(jsonPath("$.byResult[0].key").value(result));
            admin.get(BASE+"/column-values?q="+name+"&column=callResult"+suffix)
                    .andExpect(jsonPath("$.items[0].value").value(result));
            byte[] xlsx=admin.get(BASE+"/export/items.xlsx?q="+name+suffix).andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsByteArray();
            try(var book=new XSSFWorkbook(new ByteArrayInputStream(xlsx))) {
                assertThat(book.getSheet("콜링시트").getRow(1).getCell(3).getStringCellValue()).isEqualTo(result);
            }
        }
        admin.get(BASE+"/items/"+id).andExpect(jsonPath("$.callResult").value(result))
                .andExpect(jsonPath("$._manualCallResult").doesNotExist()).andExpect(jsonPath("$.sourceEnc").doesNotExist());
    }

    @Test
    void combinedSaveAssignsAndRecordsMultipleRoundsThenEditsAndResetsWithoutDuplicates() throws Exception {
        var admin=loggedInAdmin();var sheet=create(admin,"가상 통합 저장","R1");String id=sheet.path("id").asText();
        var six=new LinkedHashMap<String,Object>(body(sheet,"001","2026-12-09","17:00","부재"));six.remove("rowVersion");six.put("action","create");
        var zero=new LinkedHashMap<String,Object>(body(sheet,"0","2026-12-09","23:00","만픽"));zero.remove("rowVersion");zero.put("action","create");
        var item=Map.of("id",id,"rowVersion",sheet.path("rowVersion").asLong(),"fields",Map.of("notes","함께 저장한 메모"),
                "rounds",java.util.List.of(Map.of("code","001","callerEmployeeId","E-VIRT-2"),Map.of("code","0","callerEmployeeId","E-VIRT-2")),
                "attempts",java.util.List.of(six,zero));
        admin.post(BASE+"/items/with-results",Map.of("items",java.util.List.of(item))).andExpect(status().isOk())
                .andExpect(jsonPath("$.resultsSaved").value(2));
        admin.post(BASE+"/items/with-results",Map.of("items",java.util.List.of(item))).andExpect(status().isConflict());
        var page=admin.json(admin.get(BASE+"/worksheet?q=가상 통합 저장").andExpect(status().isOk())).path("items").get(0);
        assertThat(page.path("attemptCount").asInt()).isEqualTo(2);
        assertThat(page.path("roundResults").path("001").path("time").asText()).isEqualTo("17:00");
        assertThat(page.path("roundResults").path("0").path("time").asText()).isEqualTo("23:00");
        assertThat(page.path("notes").asText()).isEqualTo("함께 저장한 메모");
        var prior=page.path("roundResults").path("001");
        var edit=Map.of("action","edit","roundCode","001","callingId",prior.path("id").asText(),"callingVersion",prior.path("rowVersion").asLong(),
                "date","2026-12-09","time","18:00","caller","가상 콜링자","result","거절");
        admin.post(BASE+"/items/with-results",Map.of("items",java.util.List.of(Map.of("id",id,"rowVersion",page.path("rowVersion").asLong(),
                "fields",Map.of("notes","수정도 함께"),"attempts",java.util.List.of(edit))))).andExpect(status().isOk());
        admin.get(MANAGE+"/items/"+prior.path("id").asText()).andExpect(jsonPath("$.result").value("거절"));
        page=admin.json(admin.get(BASE+"/worksheet?q=가상 통합 저장").andExpect(status().isOk())).path("items").get(0);
        var reset=Map.of("action","reset","roundCode","001","revision",page.path("roundRevisions").path("001").asText());
        admin.post(BASE+"/items/with-results",Map.of("items",java.util.List.of(Map.of("id",id,"rowVersion",page.path("rowVersion").asLong(),
                "rounds",java.util.List.of(Map.of("code","001","callerEmployeeId","E-VIRT-1")),"attempts",java.util.List.of(reset)))))
                .andExpect(status().isOk());
        admin.get(BASE+"/worksheet?q=가상 통합 저장").andExpect(jsonPath("$.items[0].attemptCount").value(1))
                .andExpect(jsonPath("$.items[0].roundResults.0.result").value("만픽"))
                .andExpect(jsonPath("$.items[0].rounds[1].callerEmployeeId").value("E-VIRT-1"));
        admin.get(MANAGE+"/page?search=가상 통합 저장").andExpect(jsonPath("$.total").value(1));
    }

    @Test
    void combinedSaveRequiresAssignmentAndRollsBackAllRowsAndReceiptsOnLateFailure() throws Exception {
        var admin=loggedInAdmin();var one=create(admin,"가상 묶음 첫째","R1");var two=create(admin,"가상 묶음 둘째","R1");
        var result=new LinkedHashMap<String,Object>(body(one,"001","2026-12-09","17:00","부재"));result.remove("rowVersion");result.put("action","create");
        var noCaller=Map.of("id",one.path("id").asText(),"rowVersion",one.path("rowVersion").asLong(),"fields",Map.of("notes","실패 시 보존"),"attempts",java.util.List.of(result));
        admin.post(BASE+"/items/with-results",Map.of("items",java.util.List.of(noCaller))).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("CALLER_REQUIRED"));
        var first=Map.of("id",one.path("id").asText(),"rowVersion",one.path("rowVersion").asLong(),"rounds",java.util.List.of(Map.of("code","001","callerEmployeeId","E-VIRT-2")),"attempts",java.util.List.of(result));
        var bad=new LinkedHashMap<>(result);bad.put("requestId",UUID.randomUUID().toString());bad.put("result","");
        var second=Map.of("id",two.path("id").asText(),"rowVersion",two.path("rowVersion").asLong(),"rounds",java.util.List.of(Map.of("code","001","callerEmployeeId","E-VIRT-2")),"attempts",java.util.List.of(bad));
        admin.post(BASE+"/items/with-results",Map.of("items",java.util.List.of(first,second))).andExpect(status().isBadRequest());
        admin.get(BASE+"/items/"+one.path("id").asText()).andExpect(jsonPath("$.rowVersion").value(1))
                .andExpect(jsonPath("$.rounds.length()").value(0)).andExpect(jsonPath("$.notes").value(""));
        admin.get(MANAGE+"/page?search=가상 묶음").andExpect(jsonPath("$.total").value(0));
        admin.post(BASE+"/items/with-results",Map.of("items",java.util.List.of(first))).andExpect(status().isOk());
        admin.get(MANAGE+"/page?search=가상 묶음").andExpect(jsonPath("$.total").value(1));
    }

    @Test
    void sheetEditAndWholeRoundResetUseCanonicalRowsAndRejectStaleVersions() throws Exception {
        var admin=loggedInAdmin();
        var sheet=create(admin,"가상 수정 초기화","R1");
        String id=sheet.path("id").asText();
        post(admin,sheet,"1","2026-12-08","17:23","부재");
        post(admin,item(admin,id),"1","2026-12-09","23:00","차후 재콜링");
        post(admin,item(admin,id),"001","2026-12-08","18:00","만픽");
        var page=admin.json(admin.get(BASE+"/worksheet?q=가상 수정 초기화").andExpect(status().isOk())).path("items").get(0);
        var prior=page.path("roundResults").path("1");
        String callId=prior.path("id").asText();
        var edit=new LinkedHashMap<String,Object>();
        edit.put("rowVersion",page.path("rowVersion").asLong());edit.put("roundCode","1");edit.put("callingId",callId);
        edit.put("callingVersion",prior.path("rowVersion").asLong());edit.put("date","2026-12-09");edit.put("time","17:23");
        edit.put("caller","가상 수정자");edit.put("result","개인콜링");edit.put("notes","수정 특이사항");
        admin.put(BASE+"/items/"+id+"/attempts",edit).andExpect(status().isOk());
        admin.put(BASE+"/items/"+id+"/attempts",edit).andExpect(status().isConflict());
        admin.get(MANAGE+"/items/"+callId).andExpect(jsonPath("$.resultText").value("개인콜링"))
                .andExpect(jsonPath("$.time").value("17:23"));
        page=admin.json(admin.get(BASE+"/worksheet?q=가상 수정 초기화").andExpect(status().isOk())).path("items").get(0);
        assertThat(page.path("attemptCount").asInt()).isEqualTo(3);
        assertThat(page.path("roundAttemptCounts").path("1").asInt()).isEqualTo(2);
        var reset=Map.<String,Object>of("rowVersion",page.path("rowVersion").asLong(),"roundCode","1",
                "revision",page.path("roundRevisions").path("1").asText());
        // Calling management can change a record without touching the sheet row version.
        var call=admin.json(admin.get(MANAGE+"/items/"+callId).andExpect(status().isOk()));
        admin.put(MANAGE+"/items/"+callId,Map.of("rowVersion",call.path("rowVersion").asLong(),"date","2026-12-09",
                "caller","가상 수정자","round","1차","result","외부 수정")).andExpect(status().isOk());
        admin.post(BASE+"/items/"+id+"/attempts/reset",reset).andExpect(status().isConflict());
        page=admin.json(admin.get(BASE+"/worksheet?q=가상 수정 초기화").andExpect(status().isOk())).path("items").get(0);
        admin.post(BASE+"/items/"+id+"/attempts/reset",Map.of("rowVersion",page.path("rowVersion").asLong(),"roundCode","1",
                "revision",page.path("roundRevisions").path("1").asText())).andExpect(status().isOk())
                .andExpect(jsonPath("$.resetCount").value(2));
        admin.get(MANAGE+"/items/"+callId).andExpect(status().isNotFound());
        admin.get(BASE+"/worksheet?q=가상 수정 초기화").andExpect(jsonPath("$.items[0].attemptCount").value(1))
                .andExpect(jsonPath("$.items[0].callStatus").value("당일콜링"))
                .andExpect(jsonPath("$.items[0].roundResults.001.result").value("만픽"))
                .andExpect(jsonPath("$.items[0].roundAttemptCounts.1").doesNotExist());
        admin.get(MANAGE+"/page?search=가상 수정 초기화").andExpect(jsonPath("$.total").value(1));
    }

    @Test
    void clearingLastRoundDoesNotResurrectItsLegacyResultOrChangeAssignments() throws Exception {
        var admin=loggedInAdmin();
        var sheet=admin.json(admin.post(BASE+"/items",Map.of("targetName","가상 초기화 원본","regionCode","R1","districtCode","D1",
                "callStatus","1차","callResult","거절","rounds",java.util.List.of(Map.of("code","1","callerName","가상 담당자"))))
                .andExpect(status().isCreated()));
        String id=sheet.path("id").asText();
        post(admin,sheet,"1","2026-12-09","17:23","부재");
        var page=admin.json(admin.get(BASE+"/worksheet?q=가상 초기화 원본").andExpect(status().isOk())).path("items").get(0);
        admin.post(BASE+"/items/"+id+"/attempts/reset",Map.of("rowVersion",page.path("rowVersion").asLong(),"roundCode","1",
                "revision",page.path("roundRevisions").path("1").asText())).andExpect(status().isOk());
        admin.get(BASE+"/items/"+id).andExpect(jsonPath("$.callStatus").value("1차"))
                .andExpect(jsonPath("$.callResult").value(""))
                .andExpect(jsonPath("$.rounds[0].callerName").value("가상 담당자"));
        admin.get(MANAGE+"/page?search=가상 초기화 원본").andExpect(jsonPath("$.total").value(0));
    }

    @Test
    void sameDayRoundUsesCanonicalCallingAndSurvivesHistoryAndManagementEdits() throws Exception {
        var admin = loggedInAdmin();
        var sheet = create(admin, "가상 당일콜링", "R1");
        String id = sheet.path("id").asText();
        var request = body(sheet, "001", "2026-12-09", "10:00", "부재");
        var receipt = admin.json(admin.post(BASE + "/items/" + id + "/attempts", request).andExpect(status().isCreated()));
        admin.post(BASE + "/items/" + id + "/attempts", request).andExpect(status().isCreated())
                .andExpect(jsonPath("$.duplicate").value(true));
        admin.get(BASE + "/worksheet?q=가상 당일콜링").andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].attemptCount").value(1))
                .andExpect(jsonPath("$.items[0].callStatus").value("당일콜링"))
                .andExpect(jsonPath("$.items[0].roundResults.001.result").value("부재"));
        String callId = receipt.path("callingId").asText();
        var call = admin.json(admin.get(MANAGE + "/items/" + callId).andExpect(status().isOk()));
        assertThat(call.path("roundLabel").asText()).isEqualTo("당일콜링");
        admin.put(MANAGE + "/items/" + callId, Map.of("rowVersion",call.path("rowVersion").asLong(),
                "date","2026-12-09","caller","가상 콜링자","result","만픽","round","당일콜링"))
                .andExpect(status().isOk());
        admin.get(BASE + "/items/" + id + "/attempts").andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].roundCode").value("001"))
                .andExpect(jsonPath("$[0].roundLabel").value("당일콜링"))
                .andExpect(jsonPath("$[0].result").value("만픽"));
        admin.get(BASE + "/stats?q=가상 당일콜링&callStatus=당일콜링").andExpect(jsonPath("$.total").value(1));
    }

    @Test
    void managementEditsDeletesAndLegacyFallbackAgreeWithSearchStatsAndExcel() throws Exception {
        var admin = loggedInAdmin();
        var sheet = create(admin, "가상 동기화 흐름", "R1");
        String id = sheet.path("id").asText();
        admin.patch(BASE + "/items/" + id, Map.of("rowVersion",sheet.path("rowVersion").asLong(),"callResult","차단","notes","공통 메모"))
                .andExpect(status().isOk());
        sheet = item(admin,id);
        var originalRequest = body(sheet,"1","2026-12-03","10:00","부재");
        var receipt = admin.json(admin.post(BASE + "/items/" + id + "/attempts",originalRequest).andExpect(status().isCreated()));
        String callingId = receipt.path("callingId").asText();
        var call = admin.json(admin.get(MANAGE + "/items/" + callingId).andExpect(status().isOk()));
        var edit = new LinkedHashMap<String,Object>();
        edit.put("rowVersion",call.path("rowVersion").asLong()); edit.put("date","2026-12-04"); edit.put("time","11:00");
        edit.put("caller","가상 콜링자"); edit.put("round","5차"); edit.put("result","만픽 확인"); edit.put("notes","개별 메모");
        admin.put(MANAGE + "/items/" + callingId, edit).andExpect(status().isOk());
        admin.get(BASE + "/worksheet?q=가상 동기화 흐름&callResult=픽 확").andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].roundResults.5.result").value("만픽 확인"))
                .andExpect(jsonPath("$.items[0].callStatus").value("5차"));
        admin.get(BASE + "/stats?q=가상 동기화 흐름&callResult=픽 확").andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.byResult[0].key").value("만픽 확인"));
        byte[] xlsx=admin.get(BASE + "/export/items.xlsx?q=가상 동기화 흐름&callResult=픽 확").andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray();
        try (var book=new XSSFWorkbook(new ByteArrayInputStream(xlsx))) {
            assertThat(book.getSheet("콜링시트").getPhysicalNumberOfRows()).isEqualTo(2);
            assertThat(book.getSheet("콜링시트").getRow(1).getCell(3).getStringCellValue()).isEqualTo("만픽 확인");
        }
        var changed=admin.json(admin.get(MANAGE+"/items/"+callingId).andExpect(status().isOk()));
        admin.delete(MANAGE+"/items/"+callingId+"?rowVersion="+changed.path("rowVersion").asText()).andExpect(status().isNoContent());
        admin.get(BASE+"/items/"+id).andExpect(jsonPath("$.callResult").value("차단"))
                .andExpect(jsonPath("$.notes").value("공통 메모"));
        admin.get(BASE+"/items/"+id+"/attempts").andExpect(jsonPath("$.length()").value(0));
        admin.post(BASE+"/items/"+id+"/attempts",originalRequest).andExpect(status().isConflict());
    }

    @Test
    void linkedTargetCannotBeChangedAndOtherTargetsAreNeverMatchedByName() throws Exception {
        var admin=loggedInAdmin();
        var first=create(admin,"가상 동명이인","R1");
        var second=create(admin,"가상 동명이인","R1");
        var receipt=admin.json(admin.post(BASE+"/items/"+first.path("id").asText()+"/attempts",
                body(first,"1","2026-12-03","10:00","부재")).andExpect(status().isCreated()));
        String callId=receipt.path("callingId").asText();
        admin.get(BASE+"/items/"+second.path("id").asText()+"/attempts").andExpect(jsonPath("$.length()").value(0));
        var call=admin.json(admin.get(MANAGE+"/items/"+callId).andExpect(status().isOk()));
        admin.put(MANAGE+"/items/"+callId,Map.of("rowVersion",call.path("rowVersion").asLong(),"personId","9999",
                "date","2026-12-03","caller","가상 콜링자","result","부재","round","1차")).andExpect(status().isBadRequest());
    }

    @Test
    void highestRegularRoundIsIndependentOfTheNewestCallAndWorksWithoutAssignments() throws Exception {
        var admin = loggedInAdmin();
        JsonNode sheet = create(admin, "가상 차수 흐름", "R1");
        String id = sheet.path("id").asText();
        post(admin, sheet, "1", "2026-12-03", "10:00", "부재");
        sheet = item(admin, id);
        post(admin, sheet, "2", "2026-12-03", "11:00", "만픽");
        sheet = item(admin, id);
        post(admin, sheet, "5", "2026-12-02", "18:00", "차후 재콜링");
        sheet = item(admin, id);
        assertThat(sheet.path("callResult").asText()).isEqualTo("만픽");
        assertThat(sheet.path("callStatus").asText()).isEqualTo("5차");
        post(admin, sheet, "0", "2026-12-03", "11:00", "재콜링 요청");
        sheet = item(admin, id);
        assertThat(sheet.path("callResult").asText()).isEqualTo("재콜링 요청");
        assertThat(sheet.path("callStatus").asText()).isEqualTo("5차");
        assertThat(sheet.path("rounds")).isEmpty();
        for (String base : List.of(BASE, NOTION)) {
            admin.get(base + "/items/" + id).andExpect(jsonPath("$.callStatus").value("5차"));
            admin.get(base + "/worksheet?q=가상 차수 흐름&callStatus=5차").andExpect(jsonPath("$.total").value(1));
            admin.get(base + "/stats?q=가상 차수 흐름&callStatus=NEW").andExpect(jsonPath("$.total").value(0));
            admin.get(base + "/column-values?q=가상 차수 흐름&column=callStatus")
                    .andExpect(jsonPath("$.items[0].value").value("5차"));
        }
        admin.get(BASE + "/worksheet?q=가상 차수 흐름").andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].attemptCount").value(4))
                .andExpect(jsonPath("$.items[0].latestAttempt.roundCode").value("0"))
                .andExpect(jsonPath("$.items[0].roundResults.1.result").value("부재"))
                .andExpect(jsonPath("$.items[0].roundResults.5.roundLabel").value("5차"));
        admin.get(MANAGE + "/page?search=가상 차수 흐름").andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(4));
        admin.get(BASE + "/items/" + id + "/attempts").andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$[0].result").value("재콜링 요청"))
                .andExpect(jsonPath("$[3].roundCode").value("5"));
        admin.get(BASE + "/items?callResult=요청&q=가상 차수 흐름").andExpect(jsonPath("$.total").value(1));
    }

    @Test
    void sameRoundKeepsAllHistoryAndRequestRetryDoesNotDuplicate() throws Exception {
        var admin = loggedInAdmin();
        var sheet = create(admin, "가상 중복 요청", "R1");
        String path = BASE + "/items/" + sheet.path("id").asText() + "/attempts";
        var body = body(sheet, "1", "2026-12-03", "09:00", "부재");
        var first = admin.json(admin.post(path, body).andExpect(status().isCreated()));
        admin.post(path, body).andExpect(status().isCreated())
                .andExpect(jsonPath("$.duplicate").value(true))
                .andExpect(jsonPath("$.callingId").value(first.path("callingId").asText()));
        var reused = new LinkedHashMap<>(body);
        reused.put("result", "만픽");
        admin.post(path, reused).andExpect(status().isConflict());
        var stale = new LinkedHashMap<>(body);
        stale.put("requestId", UUID.randomUUID().toString());
        admin.post(path, stale).andExpect(status().isConflict());
        sheet = item(admin, sheet.path("id").asText());
        post(admin, sheet, "1", "2026-12-03", "10:00", "차후 재콜링");
        admin.get(path).andExpect(jsonPath("$.length()").value(2)).andExpect(jsonPath("$[0].result").value("차후 재콜링"));
        admin.get(MANAGE + "/page?search=가상 중복 요청").andExpect(jsonPath("$.total").value(2));
    }

    @Test
    void requiresBothWritePermissionsCsrfAndExactDistrictScope() throws Exception {
        var admin = loggedInAdmin();
        var visible = create(admin, "가상 권한 흐름", "R1");
        var hidden = create(admin, "가상 다른 지역", "R2");
        var writer = loggedIn(createAccount(createPackage("차수 쓰기", perms("callingSheet", full(), "callingManage", full()), org("R1", "D1"))));
        String path = BASE + "/items/" + visible.path("id").asText() + "/attempts";
        var body = body(visible, "1", "2026-12-03", "10:00", "부재");
        writer.postWithoutCsrf(path, body).andExpect(status().isForbidden());
        writer.post(path, body).andExpect(status().isCreated());
        String hiddenPath = BASE + "/items/" + hidden.path("id").asText() + "/attempts";
        writer.get(hiddenPath).andExpect(status().isNotFound());
        writer.post(hiddenPath, body(hidden, "2", "2026-12-03", "11:00", "만픽")).andExpect(status().isNotFound());
        var sheetOnly = loggedIn(createAccount(createPackage("시트만", perms("callingSheet", full()), org("R1", "D1"))));
        sheetOnly.get(BASE + "/options").andExpect(jsonPath("$.roundResultsEnabled").value(true))
                .andExpect(jsonPath("$.canRecordAttempts").value(false));
        sheetOnly.post(path, body).andExpect(status().isForbidden());
        sheetOnly.put(path, Map.of()).andExpect(status().isForbidden());
        sheetOnly.post(BASE+"/items/with-results",Map.of("items",java.util.List.of(Map.of("id",visible.path("id").asText(),"rowVersion",1)))).andExpect(status().isForbidden());
        writer.post(BASE+"/items/with-results",Map.of("items",java.util.List.of(Map.of("id",hidden.path("id").asText(),"rowVersion",1)))).andExpect(status().isNotFound());
        writer.postWithoutCsrf(BASE+"/items/with-results",Map.of()).andExpect(status().isForbidden());
        sheetOnly.post(path+"/reset",Map.of()).andExpect(status().isForbidden());
        writer.put(hiddenPath,Map.of("rowVersion",1,"roundCode","1")).andExpect(status().isNotFound());
        writer.post(hiddenPath+"/reset",Map.of("rowVersion",1,"roundCode","1")).andExpect(status().isNotFound());
        writer.postWithoutCsrf(path+"/reset",Map.of()).andExpect(status().isForbidden());
        var reader = loggedIn(createAccount(createPackage("차수 읽기", perms("callingSheet", ro(), "callingManage", ro()), org("R1", "D1"))));
        reader.get(path).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1));
        reader.post(path, body).andExpect(status().isForbidden());
        reader.put(path,Map.of()).andExpect(status().isForbidden());
        reader.post(path+"/reset",Map.of()).andExpect(status().isForbidden());
    }

    @Test
    void multiPackageAttemptsUseTheIntersectionOfBothScreensWriteDistricts() throws Exception {
        var admin=loggedInAdmin();var sheet=create(admin,"가상 교집합 확인","R1");
        String id=sheet.path("id").asText();String path=BASE+"/items/"+id+"/attempts";
        var sheetWrite=createPackage("시트 1구역",perms("callingSheet",full()),org("R1","D1"));
        var manageRead=createPackage("콜링 전체 조회",perms("callingManage",ro()),com.smoa.permission.DataScope.all());
        var manageOther=createPackage("콜링 다른 구역",perms("callingManage",full()),org("R2","D1"));
        var account=createAccount(sheetWrite).withPackageIds(java.util.List.of(sheetWrite.packageId(),manageRead.packageId(),manageOther.packageId()));
        accounts.update(account);var writer=loggedIn(account);
        writer.post(path,body(sheet,"1","2026-12-03","10:00","부재")).andExpect(status().isNotFound());
        writer.put(path,Map.of("rowVersion",1,"roundCode","1")).andExpect(status().isNotFound());
        writer.post(path+"/reset",Map.of("rowVersion",1,"roundCode","1")).andExpect(status().isNotFound());
        writer.post(BASE+"/items/with-results",Map.of("items",java.util.List.of(Map.of("id",id,"rowVersion",sheet.path("rowVersion").asLong()))))
                .andExpect(status().isNotFound());
        admin.get(path).andExpect(jsonPath("$.length()").value(0));
        admin.get(MANAGE+"/page?search=가상 교집합 확인").andExpect(jsonPath("$.total").value(0));
        var manageSame=createPackage("콜링 같은 구역",perms("callingManage",full()),org("R1","D1"));
        accounts.update(account.withPackageIds(java.util.List.of(sheetWrite.packageId(),manageRead.packageId(),manageOther.packageId(),manageSame.packageId())));
        writer.post(path,body(sheet,"1","2026-12-03","10:00","부재")).andExpect(status().isCreated());
        admin.get(MANAGE+"/page?search=가상 교집합 확인").andExpect(jsonPath("$.total").value(1));
    }

    @Test
    void notionOnlySheetEntryRecordsRealAttemptsVisibleInManagementWithoutOriginalEntryAccess() throws Exception {
        var admin=loggedInAdmin();var sheet=create(admin,"가상 노션 독립 결과","R1");
        String id=sheet.path("id").asText(),path=NOTION+"/items/"+id+"/attempts";
        var writer=loggedIn(createAccount(createPackage("노션 결과 쓰기",
                perms("callingSheetNotion",full(),"callingManage",full()),org("R1","D1"))));
        writer.get(NOTION+"/options").andExpect(status().isOk()).andExpect(jsonPath("$.canRecordAttempts").value(true));
        var receipt=writer.json(writer.post(path,body(sheet,"1","2026-12-15","10:00","부재")).andExpect(status().isCreated()));
        writer.get(path).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].id").value(receipt.path("callingId").asText()))
                .andExpect(jsonPath("$[0].result").value("부재"));
        writer.get(NOTION+"/items/"+id).andExpect(status().isOk()).andExpect(jsonPath("$.callResult").value("부재"));
        writer.get(NOTION+"/worksheet?q=가상 노션 독립 결과").andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].attemptCount").value(1)).andExpect(jsonPath("$.items[0].roundResults.1.result").value("부재"));
        writer.get(MANAGE+"/items/"+receipt.path("callingId").asText()).andExpect(status().isOk())
                .andExpect(jsonPath("$.result").value("부재"));
        writer.get(MANAGE+"/page?search=가상 노션 독립 결과").andExpect(status().isOk()).andExpect(jsonPath("$.total").value(1));
        writer.get(BASE+"/items/"+id).andExpect(status().isForbidden());
        writer.get(BASE+"/items/"+id+"/attempts").andExpect(status().isForbidden());
        writer.post(BASE+"/items/"+id+"/attempts",body(sheet,"2","2026-12-15","11:00","만픽")).andExpect(status().isForbidden());
    }

    @Test
    void notionAttemptsRequireManagementWriteAndOriginalOnlyAccountsCannotUseNotionEntry() throws Exception {
        var admin=loggedInAdmin();var sheet=create(admin,"가상 노션 콜링 권한","R1");
        String id=sheet.path("id").asText(),path=NOTION+"/items/"+id+"/attempts";
        var noManage=loggedIn(createAccount(createPackage("노션 단독",
                perms("callingSheetNotion",full()),org("R1","D1"))));
        var manageReadOnly=loggedIn(createAccount(createPackage("노션 콜링 조회",
                perms("callingSheetNotion",full(),"callingManage",ro()),org("R1","D1"))));
        for(var denied:java.util.List.of(noManage,manageReadOnly)) {
            denied.get(NOTION+"/options").andExpect(status().isOk()).andExpect(jsonPath("$.canRecordAttempts").value(false));
            // Sheet-linked history retains the existing sheet READ policy.
            denied.get(path).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
            denied.post(path,body(sheet,"1","2026-12-15","10:00","부재")).andExpect(status().isForbidden());
            denied.put(path,Map.of()).andExpect(status().isForbidden());
            denied.post(path+"/reset",Map.of()).andExpect(status().isForbidden());
            denied.post(NOTION+"/items/with-results",Map.of("items",java.util.List.of(Map.of("id",id,
                    "rowVersion",sheet.path("rowVersion").asLong())))).andExpect(status().isForbidden());
        }
        var originalOnly=loggedIn(createAccount(createPackage("기존 시트 결과 쓰기",
                perms("callingSheet",full(),"callingManage",full()),org("R1","D1"))));
        originalOnly.get(BASE+"/items/"+id+"/attempts").andExpect(status().isOk());
        originalOnly.get(path).andExpect(status().isForbidden());
        originalOnly.post(path,body(sheet,"1","2026-12-15","10:00","부재")).andExpect(status().isForbidden());
        admin.get(MANAGE+"/page?search=가상 노션 콜링 권한").andExpect(jsonPath("$.total").value(0));
        assertThat(item(admin,id).path("rowVersion")).isEqualTo(sheet.path("rowVersion"));
    }

    @Test
    void notionAttemptsIntersectWriteScopesWithoutBorrowingBroadReadScopesAcrossPackages() throws Exception {
        var admin=loggedInAdmin();var one=create(admin,"가상 노션 교집합 일","R1");var two=create(admin,"가상 노션 교집합 이","R2");
        var notionWrite=createPackage("노션 쓰기 1구역",perms("callingSheetNotion",full()),org("R1","D1"));
        var notionRead=createPackage("노션 전체 조회",perms("callingSheetNotion",ro()),com.smoa.permission.DataScope.all());
        var manageRead=createPackage("노션 콜링 전체 조회",perms("callingManage",ro()),com.smoa.permission.DataScope.all());
        var manageOther=createPackage("노션 콜링 쓰기 2구역",perms("callingManage",full()),org("R2","D1"));
        var account=createAccount(notionWrite).withPackageIds(java.util.List.of(notionWrite.packageId(),notionRead.packageId(),manageRead.packageId(),manageOther.packageId()));
        accounts.update(account);var writer=loggedIn(account);
        for(var sheet:java.util.List.of(one,two)) {
            String id=sheet.path("id").asText(),path=NOTION+"/items/"+id+"/attempts";
            String itemPath = NOTION + "/items/" + id;
            writer.get(itemPath + "/worksheet").andExpect(status().isOk());
            var pending = new LinkedHashMap<>(body(sheet, "1", "2026-12-15", "10:00", "부재"));
            pending.remove("rowVersion");
            pending.put("action", "create");
            writer.post(itemPath + "/autosave", Map.of("operationId", UUID.randomUUID().toString(),
                    "rowVersion", sheet.path("rowVersion").asLong(), "roundRevisions", Map.of(),
                    "rounds", List.of(Map.of("code", "1", "callerEmployeeId", "E-VIRT-1")), "attempts", List.of(pending)))
                    .andExpect(status().isNotFound());
            if (sheet == two) {
                writer.post(itemPath + "/autosave", Map.of("operationId", UUID.randomUUID().toString(),
                        "rowVersion", sheet.path("rowVersion").asLong(), "roundRevisions", Map.of(),
                        "fields", Map.of("callResult", "구역자체콜링"))).andExpect(status().isNotFound());
            }
            writer.get(path).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
            writer.post(path,body(sheet,"1","2026-12-15","10:00","부재")).andExpect(status().isNotFound());
            writer.put(path,Map.of("rowVersion",sheet.path("rowVersion").asLong(),"roundCode","1")).andExpect(status().isNotFound());
            writer.post(path+"/reset",Map.of("rowVersion",sheet.path("rowVersion").asLong(),"roundCode","1")).andExpect(status().isNotFound());
            writer.post(NOTION+"/items/with-results",Map.of("items",java.util.List.of(Map.of("id",id,
                    "rowVersion",sheet.path("rowVersion").asLong())))).andExpect(status().isNotFound());
            assertThat(item(admin,id).path("rowVersion")).isEqualTo(sheet.path("rowVersion"));
        }
        admin.get(MANAGE+"/page?search=가상 노션 교집합").andExpect(jsonPath("$.total").value(0));
        var manageSame=createPackage("노션 콜링 쓰기 1구역",perms("callingManage",full()),org("R1","D1"));
        accounts.update(account.withPackageIds(java.util.List.of(notionWrite.packageId(),notionRead.packageId(),manageRead.packageId(),
                manageOther.packageId(),manageSame.packageId())));
        writer.post(NOTION+"/items/"+one.path("id").asText()+"/attempts",body(one,"1","2026-12-15","10:00","부재"))
                .andExpect(status().isCreated());
        writer.get(MANAGE+"/page?search=가상 노션 교집합 일").andExpect(status().isOk()).andExpect(jsonPath("$.total").value(1));
        writer.post(NOTION+"/items/"+two.path("id").asText()+"/attempts",body(two,"1","2026-12-15","10:00","부재"))
                .andExpect(status().isNotFound());
    }

    @Test
    void validatesBeforeEitherWriteAndMasksPhoneInsideFreeText() throws Exception {
        var admin = loggedInAdmin();
        var sheet = create(admin, "가상 검증 흐름", "R1");
        String path = BASE + "/items/" + sheet.path("id").asText() + "/attempts";
        for (var change : Map.of("roundCode", "7", "result", "", "date", "2026-02-30", "time", "25:90", "caller", "").entrySet()) {
            var body = new LinkedHashMap<>(body(sheet, "1", "2026-12-03", "10:00", "부재"));
            body.put(change.getKey(), change.getValue());
            admin.post(path, body).andExpect(status().isBadRequest());
        }
        admin.get(path).andExpect(jsonPath("$.length()").value(0));
        admin.get(MANAGE + "/page?search=가상 검증 흐름").andExpect(jsonPath("$.total").value(0));
        var valid = new LinkedHashMap<>(body(sheet, "5", "2026-12-03", "", "전화 010-0000-1234 확인"));
        admin.post(path, valid).andExpect(status().isBadRequest());
        valid.put("result", "기타");
        valid.put("notes", "메모 010-0000-1234");
        var receipt = admin.json(admin.post(path, valid).andExpect(status().isCreated()));
        admin.get(MANAGE + "/items/" + receipt.path("callingId").asText()).andExpect(status().isOk())
                .andExpect(jsonPath("$.roundLabel").value("5차"))
                .andExpect(jsonPath("$.resultText").value("기타"))
                .andExpect(jsonPath("$.notes").value("메모 ***-****-1234"));
    }

    private JsonNode create(TestClient admin, String name, String region) throws Exception {
        return admin.json(admin.post(BASE + "/items", Map.of("targetName", name, "regionCode", region, "districtCode", "D1",
                "callStatus", "NEW", "foundDate", "2026-12-01")).andExpect(status().isCreated()));
    }
    private JsonNode item(TestClient admin, String id) throws Exception {
        return admin.json(admin.get(BASE + "/items/" + id).andExpect(status().isOk()));
    }
    private void post(TestClient admin, JsonNode sheet, String round, String date, String time, String result) throws Exception {
        admin.post(BASE + "/items/" + sheet.path("id").asText() + "/attempts", body(sheet, round, date, time, result)).andExpect(status().isCreated());
    }
    private Map<String, Object> body(JsonNode sheet, String round, String date, String time, String result) {
        return Map.of("rowVersion", sheet.path("rowVersion").asLong(), "requestId", UUID.randomUUID().toString(),
                "roundCode", round, "date", date, "time", time, "caller", "가상 콜링자", "result", result, "notes", "가상 차수별 메모");
    }
}
