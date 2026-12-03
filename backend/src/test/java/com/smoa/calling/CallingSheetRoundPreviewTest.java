package com.smoa.calling;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.util.LinkedHashMap;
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
    private static final String MANAGE = "/api/programs/callingManage";

    @Test
    void managementEditsDeletesAndLegacyFallbackAgreeWithSearchStatsAndExcel() throws Exception {
        var admin = loggedInAdmin();
        var sheet = create(admin, "가상 동기화 흐름", "R1");
        String id = sheet.path("id").asText();
        admin.patch(BASE + "/items/" + id, Map.of("rowVersion",sheet.path("rowVersion").asLong(),"callResult","이전 원본","notes","공통 메모"))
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
        admin.get(BASE+"/items/"+id).andExpect(jsonPath("$.callResult").value("이전 원본"))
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
    void roundsAppendRealCallingRecordsAndLatestUsesDateTimeThenRecordId() throws Exception {
        var admin = loggedInAdmin();
        JsonNode sheet = create(admin, "가상 차수 흐름", "R1");
        String id = sheet.path("id").asText();
        post(admin, sheet, "1", "2026-12-03", "10:00", "부재");
        sheet = item(admin, id);
        post(admin, sheet, "2", "2026-12-03", "11:00", "만픽");
        sheet = item(admin, id);
        post(admin, sheet, "5", "2026-12-02", "18:00", "재통화");
        sheet = item(admin, id);
        assertThat(sheet.path("callResult").asText()).isEqualTo("만픽");
        assertThat(sheet.path("callStatus").asText()).isEqualTo("2차");
        post(admin, sheet, "0", "2026-12-03", "11:00", "연결 후 일정 확인");
        sheet = item(admin, id);
        assertThat(sheet.path("callResult").asText()).isEqualTo("연결 후 일정 확인");
        assertThat(sheet.path("callStatus").asText()).isEqualTo("NEW");
        admin.get(BASE + "/worksheet?q=가상 차수 흐름").andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].attemptCount").value(4))
                .andExpect(jsonPath("$.items[0].latestAttempt.roundCode").value("0"))
                .andExpect(jsonPath("$.items[0].roundResults.1.result").value("부재"))
                .andExpect(jsonPath("$.items[0].roundResults.5.roundLabel").value("5차"));
        admin.get(MANAGE + "/page?search=가상 차수 흐름").andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(4));
        admin.get(BASE + "/items/" + id + "/attempts").andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$[0].result").value("연결 후 일정 확인"))
                .andExpect(jsonPath("$[3].roundCode").value("5"));
        admin.get(BASE + "/items?callResult=일정&q=가상 차수 흐름").andExpect(jsonPath("$.total").value(1));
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
        post(admin, sheet, "1", "2026-12-03", "10:00", "재통화");
        admin.get(path).andExpect(jsonPath("$.length()").value(2)).andExpect(jsonPath("$[0].result").value("재통화"));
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
        var reader = loggedIn(createAccount(createPackage("차수 읽기", perms("callingSheet", ro(), "callingManage", ro()), org("R1", "D1"))));
        reader.get(path).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1));
        reader.post(path, body).andExpect(status().isForbidden());
    }

    @Test
    void validatesBeforeEitherWriteAndMasksPhoneInsideFreeText() throws Exception {
        var admin = loggedInAdmin();
        var sheet = create(admin, "가상 검증 흐름", "R1");
        String path = BASE + "/items/" + sheet.path("id").asText() + "/attempts";
        for (var change : Map.of("roundCode", "6", "result", "", "date", "2026-02-30", "time", "25:90", "caller", "").entrySet()) {
            var body = new LinkedHashMap<>(body(sheet, "1", "2026-12-03", "10:00", "부재"));
            body.put(change.getKey(), change.getValue());
            admin.post(path, body).andExpect(status().isBadRequest());
        }
        admin.get(path).andExpect(jsonPath("$.length()").value(0));
        admin.get(MANAGE + "/page?search=가상 검증 흐름").andExpect(jsonPath("$.total").value(0));
        var valid = new LinkedHashMap<>(body(sheet, "5", "2026-12-03", "", "전화 010-0000-1234 확인"));
        valid.put("notes", "메모 010-0000-1234");
        var receipt = admin.json(admin.post(path, valid).andExpect(status().isCreated()));
        admin.get(MANAGE + "/items/" + receipt.path("callingId").asText()).andExpect(status().isOk())
                .andExpect(jsonPath("$.roundLabel").value("5차"))
                .andExpect(jsonPath("$.resultText").value("전화 ***-****-1234 확인"))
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
