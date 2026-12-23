package com.smoa;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.ByteArrayInputStream;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import com.fasterxml.jackson.databind.JsonNode;
import com.smoa.audit.AuditStamp;
import com.smoa.callingsheet.CallingSheetAad;
import com.smoa.callingsheet.CallingSheetRepository.NewSheet;
import com.smoa.callingsheet.SheetField;
import com.smoa.callingsheet.CallingSheetXlsx;
import com.smoa.callingsheet.memory.MemoryCallingSheetRepository;
import com.smoa.crypto.ContactVault;
import com.smoa.support.ApiTestBase;
import com.smoa.support.TestClient;

class CallingSheetApiTest extends ApiTestBase {

    private static final String BASE = "/api/programs/callingSheet";
    private static final String ITEMS = BASE + "/items";
    private static final String TEST_PHONE = "010-0000-2468";

    @Autowired
    private MemoryCallingSheetRepository sheets;
    @Autowired
    private ContactVault vault;

    @BeforeEach
    void resetSheets() {
        sheets.clear();
    }

    @Test
    void 차수결과_미리보기는_별도_프로파일_없이는_열리지_않는다() throws Exception {
        var admin = loggedInAdmin();
        admin.get(BASE + "/options").andExpect(status().isOk())
                .andExpect(jsonPath("$.roundResultsEnabled").doesNotExist());
        admin.get(BASE + "/items/1/attempts").andExpect(status().isNotFound());
    }

    @Test
    void 목록_차트_다운로드와_단건에서_지역과_구역_권한을_공통_적용한다() throws Exception {
        TestClient admin = loggedInAdmin();
        String visible = create(admin, "R1", "가상대상자").path("id").asText();
        String hidden = create(admin, "R2", "가상대상자").path("id").asText();
        assertThat(visible).isNotEqualTo(hidden);
        TestClient restricted = loggedIn(createAccount(createPackage("구역", perms("callingSheet", full()), org("R1", "D1"))));
        restricted.get("/pages/callingSheet.html").andExpect(status().isOk());
        restricted.get(BASE + "/options").andExpect(status().isOk())
                .andExpect(jsonPath("$.districts.length()").value(1));
        restricted.get(ITEMS + "?phoneLast4=2468&roundCode=1&roundState=has&size=1").andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1)).andExpect(jsonPath("$.items[0].id").value(visible));
        restricted.get(BASE + "/stats?phoneLast4=2468&roundCode=1&roundState=has").andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1)).andExpect(jsonPath("$.manpik").value(1))
                .andExpect(jsonPath("$.byDistrict[0].regionCode").value("R1"));
        restricted.get(ITEMS + "?regionCode=R2&districtCode=D1").andExpect(jsonPath("$.total").value(0));
        restricted.get(ITEMS + "/" + hidden).andExpect(status().isNotFound());
        var sheetReader = loggedIn(createAccount(createPackage("시트 읽기", perms("callingSheet", ro()), org("R1", "D1"))));
        sheetReader.get(BASE + "/worksheet").andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1)).andExpect(jsonPath("$.items[0].id").value(visible))
                .andExpect(jsonPath("$.items[0].phone").value(TEST_PHONE))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.header().string("Cache-Control", "no-store"));
        sheetReader.get(BASE + "/worksheet?regionCode=R2&districtCode=D1").andExpect(jsonPath("$.total").value(0));
        sheetReader.get(ITEMS + "/" + visible).andExpect(jsonPath("$.phone").doesNotExist());
        sheetReader.post(ITEMS + "/batch", Map.of("items", List.of(Map.of("id", visible,"rowVersion", 1,"notes","수정"))))
                .andExpect(status().isForbidden());
        restricted.patch(ITEMS + "/" + hidden, Map.of("rowVersion", 1, "notes", "금지"))
                .andExpect(status().isNotFound());
        restricted.patch(ITEMS + "/" + visible, Map.of("rowVersion", 1, "regionCode", "R2"))
                .andExpect(status().isForbidden());

        byte[] exported = restricted.get(BASE + "/export/items.xlsx?roundCode=1&roundState=has")
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        try (var workbook = new XSSFWorkbook(new ByteArrayInputStream(exported))) {
            var main = workbook.getSheet("콜링시트");
            assertThat(main.getPhysicalNumberOfRows()).isEqualTo(2);
            Row row = main.getRow(1);
            assertThat(row.getCell(0).getStringCellValue()).isEqualTo(visible);
            assertThat(row.getCell(6).getStringCellValue()).isEqualTo("2468");
            assertThat(row.getCell(11).getStringCellValue()).isEqualTo("2000년생");
            assertThat(row.getCell(14).getStringCellValue()).doesNotContain(TEST_PHONE);
            assertThat(main.getRow(0).getLastCellNum()).isEqualTo((short) CallingSheetXlsx.HEADERS.size());
            assertThat(workbook.getSheet("회차").getPhysicalNumberOfRows()).isEqualTo(3);
        }

        TestClient readOnly = loggedIn(createAccount(createPackage("조회", perms("callingSheet", ro()), org("R1", "D1"))));
        readOnly.get(BASE + "/options").andExpect(status().isOk())
                .andExpect(jsonPath("$.canWrite").value(false)).andExpect(jsonPath("$.accounts").doesNotExist());
        readOnly.get(ITEMS + "/" + visible).andExpect(status().isOk());
        readOnly.get(ITEMS + "?trash=true").andExpect(status().isForbidden());
        readOnly.get(BASE + "/export/items.xlsx").andExpect(status().isForbidden());
        readOnly.post(ITEMS, Map.of("targetName", "쓰기 거부")).andExpect(status().isForbidden());
    }

    @Test
    void 연락처를_행에_결합해_봉인하고_버전_검사와_회차_삭제_휴지통_복구를_적용한다() throws Exception {
        TestClient admin = loggedInAdmin();
        JsonNode created = create(admin, "R1", "가상 연락처 검증");
        String id = created.path("id").asText();
        assertThat(created.toString()).doesNotContain(TEST_PHONE, "sourceEnc", "phoneEnc");
        var stored = sheets.raw(Long.parseLong(id)).orElseThrow();
        assertThat(stored.phoneLast4()).isEqualTo("2468");
        assertThat(stored.sourceEnc()).contains("notes").doesNotContain(TEST_PHONE, "01000002468");
        assertThat(stored.notes()).doesNotContain(TEST_PHONE);
        String envelope = sheets.phoneForTest(Long.parseLong(id)).orElseThrow().envelope();
        assertThat(envelope).doesNotContain(TEST_PHONE);
        assertThat(vault.openForVerification(envelope, List.of(CallingSheetAad.phone(sheets.libraryId(), Long.parseLong(id)))))
                .isEqualTo(TEST_PHONE);
        assertThat(sheets.auditEntries().getFirst().afterJson()).doesNotContain(TEST_PHONE, "가상메모", "가상 연락처 검증");

        String url = ITEMS + "/" + id;
        admin.patch(url, Map.of("rowVersion", 1, "rounds", List.of(Map.of("code", "1", "remove", true))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.rowVersion").value(2))
                .andExpect(jsonPath("$.rounds[0].code").value("추가"));
        admin.patch(url, Map.of("rowVersion", 1, "notes", "다른 변경")).andExpect(status().isConflict());
        admin.delete(url + "?rowVersion=2").andExpect(status().isOk()).andExpect(jsonPath("$.deleted").value(true));
        admin.get(url).andExpect(status().isNotFound());
        admin.get(ITEMS + "?trash=true").andExpect(jsonPath("$.total").value(1));
        admin.post(url + "/undelete?rowVersion=3", Map.of()).andExpect(status().isOk())
                .andExpect(jsonPath("$.rowVersion").value(4)).andExpect(jsonPath("$.deleted").value(false));
    }

    @Test
    void 명부_동명이인과_구역_권한을_검증하고_선택한_ID를_보존한다() throws Exception {
        TestClient admin = loggedInAdmin();
        String id = create(admin, "R1", "가상 신규 배정").path("id").asText();
        TestClient restricted = loggedIn(createAccount(createPackage("명부배정", perms("callingSheet", full()), org("R1", "D1"))));
        restricted.get(BASE + "/options").andExpect(status().isOk())
                .andExpect(jsonPath("$.defaultRounds[0].code").value("0"))
                .andExpect(jsonPath("$.defaultRounds[5].code").value("5"))
                .andExpect(jsonPath("$.defaultRounds[6].code").value("001"))
                .andExpect(jsonPath("$.defaultRounds[6].label").value("당일콜링"))
                .andExpect(jsonPath("$.defaultRounds.length()").value(7));
        restricted.get(BASE + "/members").andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].name").value("가상인도자"))
                .andExpect(jsonPath("$[1].name").value("가상인도자"));
        String url = ITEMS + "/" + id;
        restricted.patch(url, Map.of("rowVersion", 1, "rounds", List.of(Map.of("code", "0", "callerEmployeeId", "E-VIRT-3"))))
                .andExpect(status().isBadRequest());
        restricted.patch(url, Map.of("rowVersion", 1, "rounds", List.of(Map.of("code", "99", "callerEmployeeId", "E-VIRT-1"))))
                .andExpect(status().isBadRequest());
        restricted.patch(url, Map.of("rowVersion", 1, "manpikInfo", List.of("문자열이 아닌 값")))
                .andExpect(status().isBadRequest());
        restricted.patch(url, Map.of("rowVersion", 1, "notes", "명부 배정 확인", "rounds",
                        List.of(Map.of("code", "0", "callerEmployeeId", "E-VIRT-2", "callerName", "임의 이름"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.rounds[0].callerEmployeeId").value("E-VIRT-2"))
                .andExpect(jsonPath("$.rounds[0].callerName").value("가상인도자"))
                .andExpect(jsonPath("$.rounds[0].label").value("신규"))
                .andExpect(jsonPath("$.notes").value("명부 배정 확인"));
        restricted.patch(url, Map.of("rowVersion", 2, "rounds", List.of(Map.of("code", "001", "callerEmployeeId", "E-VIRT-2"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.rounds[2].code").value("001"))
                .andExpect(jsonPath("$.rounds[2].label").value("당일콜링"));
    }

    @Test
    void 일괄_변경에서_하나의_버전이_만료되면_다른_행도_변하지_않는다() throws Exception {
        TestClient admin = loggedInAdmin();
        String first = create(admin, "R1", "첫 행").path("id").asText();
        String second = create(admin, "R1", "둘째 행").path("id").asText();
        var updates = List.of(Map.of("id", first, "rowVersion", 1, "targetName", "변경"),
                Map.of("id", second, "rowVersion", 99, "targetName", "버전 만료"));
        admin.post(ITEMS + "/batch", Map.of("items", updates)).andExpect(status().isConflict());
        admin.get(ITEMS + "/" + first).andExpect(jsonPath("$.targetName").value("첫 행"));
    }

    @Test
    void 비고는_수정하지_않고_콜링_특이사항의_줄바꿈마다_공백_두_칸을_저장한다() throws Exception {
        TestClient admin = loggedInAdmin();
        String id = create(admin, "R1", "가상 비고 검증").path("id").asText();
        String url = ITEMS + "/" + id;
        admin.patch(url, Map.of("rowVersion", 1, "applicationRemarks", "기존 비고 수정"))
                .andExpect(status().isBadRequest());
        admin.patch(url, Map.of("rowVersion", 1, "notes", "첫 줄\r\n둘째 줄\r셋째\n\n넷째 010-0000-\n2468"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.notes").value("첫 줄  둘째 줄  셋째    넷째 ***-****-  2468"));
        assertThat(sheets.raw(Long.parseLong(id)).orElseThrow().notes()).isEqualTo("첫 줄  둘째 줄  셋째    넷째 ***-****-  2468");
        admin.patch(url, Map.of("rowVersion", 2, "notes", "가".repeat(1998) + "\n끝"))
                .andExpect(status().isBadRequest());
        assertThat(sheets.raw(Long.parseLong(id)).orElseThrow().sourceEnc()).contains("notes").doesNotContain("010-0000");
    }

    @Test
    void 신규_보기는_기존_초기_상태를_모으고_진행된_행은_제외한다() throws Exception {
        TestClient admin = loggedInAdmin();
        for (String phase : List.of("NEW", "0차", "신규", "2차")) {
            admin.post(ITEMS, Map.of("targetName", "가상 상태 " + phase, "regionCode", "R1", "districtCode", "D1",
                    "callStatus", phase)).andExpect(status().isCreated());
        }
        admin.get(BASE + "/worksheet?callStatus=NEW").andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(3));
        admin.get(BASE + "/stats?callStatus=NEW").andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(3));
        admin.get(ITEMS + "?callStatus=2차").andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1)).andExpect(jsonPath("$.items[0].callStatus").value("2차"));
    }

    // 이전 표기는 신규 입력 API를 통하지 않고 이미 저장된 자료로 준비한다.
    private void existingResult(String region, String result) {
        sheets.insert(new NewSheet(Map.of(SheetField.TARGET_NAME,"가상 결과 " + result,
                SheetField.REGION_CODE,region,SheetField.DISTRICT_CODE,"D1",
                SheetField.CALL_STATUS,"신규",SheetField.CALL_RESULT,result),List.of()),null,AuditStamp.system());
    }

    @Test
    void 콜링결과_부분검색은_목록_시트_집계_엑셀에_같이_적용하고_특수문자는_그대로_찾는다() throws Exception {
        TestClient admin = loggedInAdmin();
        for (String result : List.of("재통화 예정", "통화 완료", "연결 100%_완료!", "Call back")) {
            existingResult("R1",result);
        }
        existingResult("R2","재통화 예정");
        admin.post(ITEMS, Map.of("targetName", "가상 신규", "regionCode", "R1", "districtCode", "D1",
                "callResult", "재통화 예정")).andExpect(status().isBadRequest());
        create(admin, "R1", "결과 미입력");
        TestClient restricted = loggedIn(createAccount(createPackage("결과검색", perms("callingSheet", full()), org("R1", "D1"))));
        for (String endpoint : List.of(ITEMS, BASE + "/worksheet", BASE + "/stats")) {
            restricted.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(endpoint)
                    .param("callResult", "통화")).andExpect(status().isOk()).andExpect(jsonPath("$.total").value(2));
        }
        for (String literal : List.of("%", "_", "!", "call")) {
            restricted.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(ITEMS)
                    .param("callResult", literal)).andExpect(status().isOk()).andExpect(jsonPath("$.total").value(1));
        }
        byte[] exported = restricted.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                .get(BASE + "/export/items.xlsx").param("callResult", "통화"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        try (var workbook = new XSSFWorkbook(new ByteArrayInputStream(exported))) {
            assertThat(workbook.getSheet("콜링시트").getPhysicalNumberOfRows()).isEqualTo(3);
        }
    }

    @Test
    void 헤더필터는_페이지밖값과_빈칸을_포함하고_여러열을_목록집계엑셀에_함께적용한다() throws Exception {
        var admin=loggedInAdmin();
        for (String result:List.of("완료","부재","")) existingResult("R1",result);
        existingResult("R2","비공개");
        var client=loggedIn(createAccount(createPackage("열필터",perms("callingSheet",full()),org("R1","D1"))));
        client.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(BASE+"/column-values")
                .param("column","callResult").param("size","1"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(3))
                .andExpect(jsonPath("$.items[0].value").value(""))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.header().string("Cache-Control","no-store"));
        String selected=new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(Map.of(
                "callStatus",Map.of("values",List.of("신규"),"exclude",false),
                "callResult",Map.of("values",List.of("완료",""),"exclude",false)));
        for (String endpoint:List.of(ITEMS,BASE+"/worksheet",BASE+"/stats")) client.perform(
                org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(endpoint).param("columns",selected).param("size","1"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.total").value(2));
        client.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(BASE+"/column-values")
                .param("column","callResult").param("columns",selected))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(3));
        byte[] exported=client.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(BASE+"/export/items.xlsx")
                .param("columns",selected)).andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(exported))){assertThat(book.getSheet("콜링시트").getPhysicalNumberOfRows()).isEqualTo(3);}
        String excluded="{\"callResult\":{\"values\":[\"완료\",\"부재\"],\"exclude\":true}}";
        client.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(ITEMS).param("columns",excluded))
                .andExpect(status().isOk()).andExpect(jsonPath("$.total").value(1));
        client.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(ITEMS)
                .param("columns","{\"callResult\":{\"values\":[],\"exclude\":false}}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.total").value(0));
    }

    @Test
    void 열값조회는_읽기권한으로_가능하고_차수담당과_비정상필터를_검증한다() throws Exception {
        var admin=loggedInAdmin();create(admin,"R1","차수 필터 가상");create(admin,"R2","범위밖 차수");
        var reader=loggedIn(createAccount(createPackage("열값읽기",perms("callingSheet",ro()),org("R1","D1"))));
        reader.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(BASE+"/column-values")
                .param("column","round-1").param("valueSearch","가상"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].value").value("가상 담당자"))
                .andExpect(jsonPath("$.items[0].count").value(1));
        reader.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(ITEMS)
                .param("columns","{\"round-1\":{\"values\":[\"가상 담당자\"],\"exclude\":false}}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.total").value(1));
        for(String bad:List.of("not-json","[]","{\"PHONE_ENC\":{\"values\":[],\"exclude\":true}}",
                "{\"callResult\":{\"values\":[3],\"exclude\":false}}")) reader.perform(
                org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(ITEMS).param("columns",bad)).andExpect(status().isBadRequest());
        reader.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(BASE+"/column-values")
                .param("column","SOURCE_ENC")).andExpect(status().isBadRequest());
    }

    private static JsonNode create(TestClient client, String region, String name) throws Exception {
        Map<String, Object> values = new LinkedHashMap<>();
        values.put("targetName", name);
        values.put("regionCode", region);
        values.put("districtCode", "D1");
        values.put("callStatus", "신규");
        values.put("foundDate", "2026-11-01");
        values.put("manpikConfirmedAt", "2026-11-29T16:00");
        values.put("ageText", "2000년생");
        values.put("phone", TEST_PHONE);
        values.put("notes", "가상메모 " + TEST_PHONE);
        values.put("rounds", List.of(Map.of("code", "1", "callerName", "가상 담당자"),
                Map.of("code", "추가", "label", "추가 회차", "callerName", "가상 추가 담당자")));
        return client.json(client.post(ITEMS, values).andExpect(status().isCreated()));
    }
}
