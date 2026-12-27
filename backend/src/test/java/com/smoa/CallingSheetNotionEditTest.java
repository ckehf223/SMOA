package com.smoa;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import com.fasterxml.jackson.databind.JsonNode;
import com.smoa.callingsheet.CallingSheetRepository.Update;
import com.smoa.callingsheet.RoundEntry;
import com.smoa.callingsheet.ScopeSpec;
import com.smoa.callingsheet.SheetLocalEdits;
import com.smoa.callingsheet.SheetField;
import com.smoa.callingsheet.memory.MemoryCallingSheetRepository;
import com.smoa.audit.AuditStamp;
import com.smoa.support.ApiTestBase;
import com.smoa.support.TestClient;

class CallingSheetNotionEditTest extends ApiTestBase {
    private static final String SOURCE = "/api/programs/callingSheet";
    private static final String NOTION = "/api/programs/callingSheetNotion";

    @Test void notionPropertyOptionsUseSourceCatalogAndProtectUnlistedLegacyValues() throws Exception {
        var admin = loggedInAdmin();
        var writer = notionWriter();
        writer.get(NOTION + "/options").andExpect(status().isOk())
                .andExpect(jsonPath("$.propertyOptions.sexCode.length()").value(2))
                .andExpect(jsonPath("$.propertyOptions.preferredPlace.length()").value(79))
                .andExpect(jsonPath("$.propertyOptions.consultTopic.length()").value(4))
                .andExpect(jsonPath("$.propertyOptions.sexCode[0].value").value("여"))
                .andExpect(jsonPath("$.propertyOptions.sexCode[0].color").value("pink"))
                .andExpect(jsonPath("$.propertyOptions.preferredPlace[0].value").value("건대"))
                .andExpect(jsonPath("$.propertyOptions.consultTopic[2].value").value("멘탈 관리"));
        admin.get(SOURCE + "/options").andExpect(jsonPath("$.propertyOptions").doesNotExist());
        var legacy = fixture("가상 이전 옵션 보존");
        legacy.put("sexCode", "이전 분류"); legacy.put("preferredPlace", "이전 장소"); legacy.put("consultTopic", "이전 주제");
        var row = admin.json(admin.post(SOURCE + "/items", legacy).andExpect(status().isCreated()));
        String path = NOTION + "/items/" + row.path("id").asText();
        writer.get(path).andExpect(jsonPath("$.preferredPlace").value("이전 장소"));
        var same = writer.json(writer.patch(path, Map.of("rowVersion", row.path("rowVersion").asLong(),
                "sexCode", "이전 분류", "preferredPlace", "이전 장소", "consultTopic", "이전 주제", "targetName", "가상 옵션 보존 확인"))
                .andExpect(status().isOk()));
        assertThat(same.path("preferredPlace").asText()).isEqualTo("이전 장소");
        for (String key : List.of("sexCode", "preferredPlace", "consultTopic")) {
            writer.patch(path, Map.of("rowVersion", same.path("rowVersion").asLong(), key, "새로 만든 임의 값"))
                    .andExpect(status().isBadRequest());
            writer.post(path + "/autosave", Map.of("operationId", UUID.randomUUID().toString(),
                    "rowVersion", same.path("rowVersion").asLong(), "fields", Map.of(key, "새로 만든 임의 값")))
                    .andExpect(status().isBadRequest());
            var invalidCreate = fixture("가상 잘못된 옵션 등록"); invalidCreate.put(key, "새로 만든 임의 값");
            writer.post(NOTION + "/items", invalidCreate).andExpect(status().isBadRequest());
        }
        var selected = writer.json(writer.post(path + "/autosave", Map.of("operationId", UUID.randomUUID().toString(),
                "rowVersion", same.path("rowVersion").asLong(),
                "fields", Map.of("sexCode", "MM", "preferredPlace", "천호", "consultTopic", "커리어")))
                .andExpect(status().isOk())).path("item");
        assertThat(selected.path("sexCode").asText()).isEqualTo("남");
        assertThat(selected.path("preferredPlace").asText()).isEqualTo("천호");
        assertThat(selected.path("consultTopic").asText()).isEqualTo("커리어");
        var cleared = writer.json(writer.patch(path, Map.of("rowVersion", selected.path("rowVersion").asLong(),
                "sexCode", "", "preferredPlace", "", "consultTopic", "")).andExpect(status().isOk()));
        for (String key : List.of("sexCode", "preferredPlace", "consultTopic")) assertThat(cleared.path(key).asText()).isEmpty();
        var validCreate = fixture("가상 옵션 등록");
        validCreate.put("sexCode", "여"); validCreate.put("preferredPlace", "잠실"); validCreate.put("consultTopic", "아이덴티티");
        writer.post(NOTION + "/items", validCreate).andExpect(status().isCreated())
                .andExpect(jsonPath("$.consultTopic").value("아이덴티티"));
    }

    @Test void notionRoundAlwaysFollowsAssignmentsDespiteExistingManualMarkerAndCannotBeWritten() throws Exception {
        var admin = loggedInAdmin();
        String id = create(admin, "가상 자동 차수");
        long numericId = Long.parseLong(id);
        var raw = sheets.raw(numericId).orElseThrow();
        String source = SheetLocalEdits.mark(raw.sourceEnc(), raw, Map.of(SheetField.CALL_STATUS, "이전 직접 차수"),
                false, false, null, null);
        sheets.update(numericId, new Update(Map.of(), List.of(), List.of(), false, null, true, source), 1,
                new ScopeSpec(true, java.util.Set.of(new com.smoa.permission.DistrictKey("R1", "D1"))), AuditStamp.system());
        var writer = notionWriter();
        String path = NOTION + "/items/" + id;
        admin.get(SOURCE + "/items/" + id).andExpect(jsonPath("$.callStatus").value("이전 직접 차수"));
        writer.get(path).andExpect(status().isOk()).andExpect(jsonPath("$.callStatus").value("1차"));
        writer.get(path + "/worksheet").andExpect(jsonPath("$.item.callStatus").value("1차"));
        var options = writer.json(writer.get(NOTION + "/options").andExpect(status().isOk()));
        assertThat(options.path("statuses")).isEqualTo(TestClient.mapper().valueToTree(List.of("0차", "1차", "2차", "3차", "4차", "5차")));
        for (Object value : List.of("5차", "", 0)) {
            var manual = Map.of("rowVersion", 2, "callStatus", value);
            writer.patch(path, manual).andExpect(status().isBadRequest());
            writer.put(path, manual).andExpect(status().isBadRequest());
            var create = fixture("가상 잘못된 차수"); create.put("callStatus", value);
            writer.post(NOTION + "/items", create).andExpect(status().isBadRequest());
        }
        var nullStatus = new LinkedHashMap<String,Object>(); nullStatus.put("rowVersion", 2); nullStatus.put("callStatus", null);
        writer.patch(path, nullStatus).andExpect(status().isBadRequest());
        writer.patch(path, Map.of("rowVersion", 2, "rounds",
                List.of(Map.of("code", "5", "callerEmployeeId", "E-VIRT-1"))))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("ASSIGNMENT_PENDING"));
        // 기존에 여러 차수가 배분된 이관 자료는 최고 차수를 표시하고 취소하면 이전 차수로 돌아간다.
        var legacy = new RoundEntry("5", "5차", null, "가상 콜링자", "E-VIRT-1");
        sheets.update(numericId, new Update(Map.of(), List.of(legacy), List.of(), false, null, false, null), 2,
                new ScopeSpec(true, java.util.Set.of(new com.smoa.permission.DistrictKey("R1", "D1"))), AuditStamp.system());
        var fifth = writer.json(writer.get(path).andExpect(status().isOk()));
        assertThat(fifth.path("callStatus").asText()).isEqualTo("5차");
        for (String endpoint : List.of("/items", "/worksheet", "/stats")) {
            writer.get(NOTION + endpoint + "?q=가상 자동 차수&notion=false&callStatus=5차")
                    .andExpect(status().isOk()).andExpect(jsonPath("$.total").value(1));
            writer.get(NOTION + endpoint + "?q=가상 자동 차수&callStatus=이전 직접 차수")
                    .andExpect(status().isOk()).andExpect(jsonPath("$.total").value(0));
        }
        writer.get(NOTION + "/column-values?q=가상 자동 차수&column=callStatus")
                .andExpect(jsonPath("$.items[0].value").value("5차"));
        byte[] exported = writer.get(NOTION + "/export/items.xlsx?q=가상 자동 차수")
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        try (var workbook = new org.apache.poi.xssf.usermodel.XSSFWorkbook(new java.io.ByteArrayInputStream(exported))) {
            assertThat(workbook.getSheet("콜링시트").getRow(1).getCell(1).getStringCellValue()).isEqualTo("5차");
        }
        var backToOne = writer.json(writer.patch(path, Map.of("rowVersion", fifth.path("rowVersion").asLong(),
                "rounds", List.of(Map.of("code", "5", "remove", true)))).andExpect(status().isOk()));
        assertThat(backToOne.path("callStatus").asText()).isEqualTo("1차");
        writer.post(path + "/autosave", Map.of("operationId", UUID.randomUUID().toString(),
                "rowVersion", backToOne.path("rowVersion").asLong(), "roundRevisions", Map.of(),
                "rounds", List.of(Map.of("code", "1", "remove", true))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.item.callStatus").value("0차"));
        admin.get(SOURCE + "/items/" + id).andExpect(jsonPath("$.callStatus").value("이전 직접 차수"));
    }

    @Autowired private MemoryCallingSheetRepository sheets;

    @BeforeEach void resetSheets() { sheets.clear(); }

    @Test void autosaveAppendsOnceAndReturnsTheLatestAuthorizedWorksheetOnRetry() throws Exception {
        var admin = loggedInAdmin();
        var writer = notionWriter();
        String id = create(admin, "가상 자동 저장 재전송");
        String path = NOTION + "/items/" + id;
        var body = Map.<String,Object>of("operationId", UUID.randomUUID().toString(), "rowVersion", 1,
                "fields", Map.of("notesAppend", "추가 특이사항", "phone", "010-0000-7777"));
        var first = writer.json(writer.post(path + "/autosave", body).andExpect(status().isOk())
                .andExpect(jsonPath("$.replayed").value(false)).andExpect(jsonPath("$.item.rowVersion").value(2))
                .andExpect(jsonPath("$.item.callStatus").value("1차")).andExpect(jsonPath("$.item.phone").value("010-0000-7777"))
                .andExpect(jsonPath("$.item.notes").value("기존 특이사항  추가 특이사항")));
        assertThat(first.has("sourceEnc")).isFalse();
        assertThat(first.path("item").has("sourceEnc")).isFalse();
        assertThat(sheets.raw(Long.parseLong(id)).orElseThrow().sourceEnc()).doesNotContain("010-0000-7777");
        var read = writer.get(path + "/worksheet").andExpect(status().isOk());
        assertThat(read.andReturn().getResponse().getHeader("Cache-Control")).contains("no-store");
        assertThat(writer.json(read)).isEqualTo(first);
        admin.patch(SOURCE + "/items/" + id, Map.of("rowVersion", 2, "manpikInfo", "다른 사용자 변경"))
                .andExpect(status().isOk());
        writer.post(path + "/autosave", body).andExpect(status().isOk()).andExpect(jsonPath("$.replayed").value(true))
                .andExpect(jsonPath("$.item.rowVersion").value(3)).andExpect(jsonPath("$.item.manpikInfo").value("다른 사용자 변경"))
                .andExpect(jsonPath("$.item.notes").value("기존 특이사항  추가 특이사항"));
        admin.post(path + "/autosave", body).andExpect(status().isConflict());
        var changed = new LinkedHashMap<>(body);
        changed.put("rowVersion", 3);
        changed.put("fields", Map.of("notesAppend", "다른 입력"));
        writer.post(path + "/autosave", changed).andExpect(status().isConflict());
        writer.get(path).andExpect(jsonPath("$.rowVersion").value(3)).andExpect(jsonPath("$.phone").doesNotExist());
    }

    @Test void concurrentAutosavesFromOneVersionHaveExactlyOneWinner() throws Exception {
        var admin = loggedInAdmin();
        var writer = notionWriter();
        String path = NOTION + "/items/" + create(admin, "가상 동시 저장");
        var start = new CyclicBarrier(2);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var futures = List.of(admin, writer).stream().map(client -> pool.submit(() -> {
                var request = Map.of("operationId", UUID.randomUUID().toString(), "rowVersion", 1,
                        "fields", Map.of("notesAppend", client == admin ? "첫 번째" : "두 번째"));
                start.await(10, TimeUnit.SECONDS);
                return client.post(path + "/autosave", request).andReturn().getResponse().getStatus();
            })).toList();
            assertThat(List.of(futures.get(0).get(15, TimeUnit.SECONDS), futures.get(1).get(15, TimeUnit.SECONDS)))
                    .containsExactlyInAnyOrder(200, 409);
        }
        var item = admin.json(admin.get(path + "/worksheet").andExpect(status().isOk())).path("item");
        assertThat(item.path("notes").asText()).isIn("기존 특이사항  첫 번째", "기존 특이사항  두 번째");
        assertThat(item.path("rowVersion").asLong()).isEqualTo(2);
    }

    @Test void autosavePreservesNotionScopePermissionsAndProtectedFields() throws Exception {
        var admin = loggedInAdmin();
        String path = NOTION + "/items/" + create(admin, "가상 자동 저장 권한");
        var reader = loggedIn(createAccount(createPackage("가상 자동 조회", perms("callingSheetNotion", ro()), org("R1", "D1"))));
        var other = loggedIn(createAccount(createPackage("가상 자동 외부", perms("callingSheetNotion", full()), org("R2", "D1"))));
        var original = loggedIn(createAccount(createPackage("가상 자동 원본", perms("callingSheet", full()), org("R1", "D1"))));
        var body = Map.of("operationId", UUID.randomUUID().toString(), "rowVersion", 1, "fields", Map.of("targetName", "수정"));
        reader.get(path + "/worksheet").andExpect(status().isOk()).andExpect(jsonPath("$.item.phone").value("010-0000-1234"));
        reader.post(path + "/autosave", body).andExpect(status().isForbidden());
        original.get(path + "/worksheet").andExpect(status().isForbidden());
        original.post(path + "/autosave", body).andExpect(status().isForbidden());
        other.get(path + "/worksheet").andExpect(status().isNotFound());
        other.post(path + "/autosave", body).andExpect(status().isNotFound());
        admin.postWithoutCsrf(path + "/autosave", body).andExpect(status().isForbidden());
        for (String field : List.of("callStatus", "applicationRemarks", "foundDate", "history", "rounds", "sourceEnc", "rowVersion")) {
            admin.post(path + "/autosave", Map.of("operationId", UUID.randomUUID().toString(), "rowVersion", 1,
                    "fields", Map.of(field, "수정"))).andExpect(status().isBadRequest());
        }
        admin.get(path).andExpect(jsonPath("$.rowVersion").value(1));
    }

    @Test void newNotionRowsKeepTheirDateButAllowRepeatedNoteCorrectionsAndClearing() throws Exception {
        var writer = notionWriter();
        var created = writer.json(writer.post(NOTION + "/items", fixture("가상 노션 신규 기록"))
                .andExpect(status().isCreated()));
        String path = NOTION + "/items/" + created.path("id").asText();
        assertThat(created.path("foundDate").asText()).isEqualTo("2026-12-10");
        assertThat(created.path("notes").asText()).isEqualTo("기존 특이사항");
        writer.patch(path, Map.of("rowVersion", 1, "foundDate", "2026-12-16")).andExpect(status().isBadRequest());
        writer.patch(path, Map.of("rowVersion", 1, "notes", "기존 기록 교체")).andExpect(status().isOk())
                .andExpect(jsonPath("$.notes").value("기존 기록 교체"));
        writer.post(path + "/autosave", Map.of("operationId", UUID.randomUUID().toString(), "rowVersion", 2,
                "fields", Map.of("notes", "다시\n수정 010-0000-9876"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.item.notes").value("다시  수정 ***-****-9876"));
        writer.patch(path, Map.of("rowVersion", 2, "notes", "충돌")).andExpect(status().isConflict());
        writer.patch(path, Map.of("rowVersion", 3, "notes", "", "notesAppend", "추가")).andExpect(status().isBadRequest());
        writer.patch(path, Map.of("rowVersion", 3, "notes", "")).andExpect(status().isOk());
        var mixedNotes = fixture("가상 잘못된 신규 기록"); mixedNotes.put("notesAppend", "혼합 추가");
        writer.post(NOTION + "/items", mixedNotes).andExpect(status().isBadRequest());
        writer.get(path).andExpect(jsonPath("$.rowVersion").value(4)).andExpect(jsonPath("$.notes").value(""))
                .andExpect(jsonPath("$.foundDate").value("2026-12-10"));
    }

    @Test void editableCellsSaveWithoutChangingLinkedPeopleOrSourceIdentifiers() throws Exception {
        var admin = loggedInAdmin();
        var person = admin.json(admin.post("/api/programs/people/items", Map.of("name", "가상 원본 대상자",
                "regionCode", "R1", "districtCode", "D1", "stageId", "찾B")).andExpect(status().isCreated()));
        String personId = person.path("id").asText();
        var personBefore = admin.json(admin.get("/api/programs/people/items/" + personId).andExpect(status().isOk()));
        var initial = fixture("가상 편집 시트");
        initial.put("targetId", Long.parseLong(personId));
        initial.put("introducerId", "E-VIRT-1");
        var sheet = admin.json(admin.post(SOURCE + "/items", initial).andExpect(status().isCreated()));
        String id = sheet.path("id").asText();
        var owner = createAccount(createPackage("가상 담당 계정", perms("callingSheetNotion", ro()), org("R1", "D1")));
        var writer = notionWriter();
        var patch = new LinkedHashMap<String,Object>();
        patch.put("rowVersion", 1);
        patch.put("targetName", "가상 변경 이름");
        patch.put("phone", "010-0000-9876");
        patch.put("callResult", "구역자체콜링");
        patch.put("introducerName", "가상 표시 인도자");
        patch.put("sexCode", "여");
        patch.put("ageText", "2000년생");
        patch.put("residence", "가상 변경 거주지");
        patch.put("preferredPlace", "잠실");
        patch.put("consultTopic", "커리어");
        patch.put("manpikConfirmedAt", "2026-12-16T17:30");
        patch.put("manpikInfo", "첫 일정\n둘째 일정");
        patch.put("assignedUserId", owner.id());
        patch.put("rounds", List.of(Map.of("code", "1", "callerEmployeeId", "E-VIRT-2")));
        var saved = writer.json(writer.patch(NOTION + "/items/" + id, patch).andExpect(status().isOk()));
        for (String key : List.of("targetName", "callResult", "introducerName", "sexCode", "ageText",
                "residence", "preferredPlace", "consultTopic", "manpikInfo", "assignedUserId"))
            assertThat(saved.path(key).asText()).as(key).isEqualTo(patch.get(key));
        assertThat(saved.path("phoneLast4").asText()).isEqualTo("9876");
        assertThat(saved.path("targetId").asText()).isEqualTo(personId);
        assertThat(saved.path("introducerId").asText()).isEqualTo("E-VIRT-1");
        assertThat(saved.path("foundDate").asText()).isEqualTo("2026-12-10");
        assertThat(saved.path("notes").asText()).isEqualTo("기존 특이사항");
        assertThat(saved.path("rounds").get(0).path("callerEmployeeId").asText()).isEqualTo("E-VIRT-2");
        assertThat(saved.path("manpikConfirmedAt").asText()).startsWith("2026-12-16T17:30");
        writer.get(NOTION + "/worksheet?q=가상 변경 이름&notion=true").andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].phone").value("010-0000-9876"))
                .andExpect(jsonPath("$.items[0].callStatus").value("1차"));
        assertThat(admin.json(admin.get("/api/programs/people/items/" + personId).andExpect(status().isOk())))
                .isEqualTo(personBefore);
        admin.get("/api/programs/callingManage/page?search=가상 변경 이름").andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(0));
    }

    @Test void protectedCellsAndSourceLinksCannotBeWrittenByPatchPutOrBatch() throws Exception {
        var admin = loggedInAdmin();
        String first = create(admin, "가상 보호 대상"), second = create(admin, "가상 일괄 보존");
        var writer = notionWriter();
        var forbidden = Map.<String,Object>of("foundDate", "2026-12-16", "history", List.of(),
                "applicationRemarks", "비고 덮어쓰기", "targetId", 99,
                "introducerId", "E-VIRT-2", "assignedUserName", "임의 담당", "sourceEnc", "{}",
                "callStatus", "임의 상태");
        for (var field : forbidden.entrySet()) {
            var patch = Map.of("rowVersion", 1, field.getKey(), field.getValue());
            writer.patch(NOTION + "/items/" + first, patch).andExpect(status().isBadRequest());
            writer.put(NOTION + "/items/" + first, patch).andExpect(status().isBadRequest());
            var invalid = new LinkedHashMap<String,Object>(patch); invalid.put("id", first);
            writer.post(NOTION + "/items/batch", Map.of("items", List.of(
                    Map.of("id", second, "rowVersion", 1, "targetName", "반영하면 안 되는 이름"), invalid)))
                    .andExpect(status().isBadRequest());
        }
        admin.get(SOURCE + "/items/" + first).andExpect(jsonPath("$.rowVersion").value(1))
                .andExpect(jsonPath("$.notes").value("기존 특이사항"))
                .andExpect(jsonPath("$.foundDate").value("2026-12-10"));
        admin.get(SOURCE + "/items/" + second).andExpect(jsonPath("$.rowVersion").value(1))
                .andExpect(jsonPath("$.targetName").value("가상 일괄 보존"));
    }

    @Test void legacyNoteAppendsPreserveOldTextAndSealedNumbersAndRejectStaleOrInvalidAppends() throws Exception {
        var admin = loggedInAdmin();
        var initial = fixture("가상 특이사항 추가"); initial.put("notes", "원래 첫 줄\n원래 연락 010-0000-1111");
        var sheet = admin.json(admin.post(SOURCE + "/items", initial).andExpect(status().isCreated()));
        String id = sheet.path("id").asText();
        long numericId = Long.parseLong(id);
        var source = TestClient.mapper().readTree(sheets.raw(numericId).orElseThrow().sourceEnc());
        var oldEnvelopes = source.path("f").path("notes").deepCopy();
        ((com.fasterxml.jackson.databind.node.ObjectNode) source.path("f")).putObject("_notionImport")
                .put("source", "sealed-original").put("sourceId", "original-page");
        sheets.update(numericId, new Update(Map.of(), List.of(), List.of(), false, null, true, source.toString()),
                1, new ScopeSpec(true, java.util.Set.of(new com.smoa.permission.DistrictKey("R1", "D1"))), AuditStamp.system());
        var writer = notionWriter();
        String added = "추가 첫 줄\n추가 연락 010-0000-2222";
        var saved = writer.json(writer.patch(NOTION + "/items/" + id, Map.of("rowVersion", 2, "notesAppend", added))
                .andExpect(status().isOk()));
        assertThat(saved.path("notes").asText()).isEqualTo("원래 첫 줄  원래 연락 ***-****-1111  추가 첫 줄  추가 연락 ***-****-2222");
        var after = TestClient.mapper().readTree(sheets.raw(numericId).orElseThrow().sourceEnc());
        assertThat(sheets.raw(numericId).orElseThrow().notes()).isEqualTo("원래 첫 줄  원래 연락 ***-****-1111");
        assertThat(after.path("f").path("_notionEdits").path("values").path("notes").asText()).isEqualTo(saved.path("notes").asText());
        assertThat(after.path("f").path("_notionImport")).isEqualTo(source.path("f").path("_notionImport"));
        assertThat(after.path("f").path("notes")).hasSize(oldEnvelopes.size() + 1);
        for (int i = 0; i < oldEnvelopes.size(); i++)
            assertThat(after.path("f").path("notes").get(i)).isEqualTo(oldEnvelopes.get(i));
        assertThat(after.toString()).doesNotContain("010-0000-1111", "010-0000-2222");
        writer.patch(NOTION + "/items/" + id, Map.of("rowVersion", 2, "notesAppend", "만료된 추가"))
                .andExpect(status().isConflict());
        writer.patch(NOTION + "/items/" + id, Map.of("rowVersion", 3, "notesAppend", " \n\t "))
                .andExpect(status().isOk()).andExpect(jsonPath("$.rowVersion").value(3));
        for (Object invalid : new Object[]{List.of("목록"), 1, "가".repeat(2001)})
            writer.patch(NOTION + "/items/" + id, Map.of("rowVersion", 3, "notesAppend", invalid))
                    .andExpect(status().isBadRequest());
        admin.get(SOURCE + "/items/" + id).andExpect(jsonPath("$.notes").value(saved.path("notes").asText()))
                .andExpect(jsonPath("$.rowVersion").value(3));
    }

    @Test void appendingDoesNotTruncateOrRejectLegacyNotesAlreadyLongerThanTheNewEntryLimit() throws Exception {
        var admin = loggedInAdmin(); String id = create(admin, "가상 긴 원본 특이사항");
        String original = "첫 줄\r\n" + "원본".repeat(1500);
        String visible = "첫 줄  " + "원본".repeat(1500);
        sheets.update(Long.parseLong(id), new Update(Map.of(com.smoa.callingsheet.SheetField.NOTES, original),
                List.of(), List.of(), false, null, false, null), 1,
                new ScopeSpec(true, java.util.Set.of(new com.smoa.permission.DistrictKey("R1", "D1"))), AuditStamp.system());
        admin.get(SOURCE + "/items/" + id).andExpect(jsonPath("$.notes").value(visible));
        notionWriter().patch(NOTION + "/items/" + id, Map.of("rowVersion", 2, "notesAppend", "추가".repeat(1000)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.notes").value(visible + "  " + "추가".repeat(1000)));
        notionWriter().patch(NOTION + "/items/" + id, Map.of("rowVersion", 3, "notes", visible + " 수정"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.notes").value(visible + " 수정"));
        assertThat(sheets.raw(Long.parseLong(id)).orElseThrow().notes()).isEqualTo(original);
    }

    @Test void multilineManpikInfoIsMaskedAndCanBeClearedWithoutDroppingOtherFields() throws Exception {
        var admin = loggedInAdmin(); String id = create(admin, "가상 여러 줄 만픽");
        var writer = notionWriter();
        writer.patch(NOTION + "/items/" + id, Map.of("rowVersion", 1, "manpikInfo", "첫 약속\n연락 010-0000-\n3333"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.manpikInfo").value("첫 약속\n연락 ***-****-\n3333"));
        assertThat(sheets.raw(Long.parseLong(id)).orElseThrow().sourceEnc()).doesNotContain("010-0000");
        var sealed = TestClient.mapper().readTree(sheets.raw(Long.parseLong(id)).orElseThrow().sourceEnc()).path("f").path("manpikInfo").deepCopy();
        writer.patch(NOTION + "/items/" + id, Map.of("rowVersion", 2, "manpikInfo", "첫 약속\n연락 ***-****-\n3333"))
                .andExpect(status().isOk());
        assertThat(TestClient.mapper().readTree(sheets.raw(Long.parseLong(id)).orElseThrow().sourceEnc()).path("f").path("manpikInfo"))
                .isEqualTo(sealed);
        writer.patch(NOTION + "/items/" + id, Map.of("rowVersion", 3, "manpikInfo", ""))
                .andExpect(status().isOk()).andExpect(jsonPath("$.manpikInfo").value(""))
                .andExpect(jsonPath("$.notes").value("기존 특이사항"));
    }

    @Test void clearingAnEditedContactCannotRestoreTheOriginalStoredPhone() throws Exception {
        var admin = loggedInAdmin(); String id = create(admin, "가상 연락처 비움");
        String originalEnvelope = sheets.phoneForTest(Long.parseLong(id)).orElseThrow().envelope();
        var writer = notionWriter();
        writer.patch(NOTION + "/items/" + id, Map.of("rowVersion", 1, "phone", "010-0000-9876"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.phoneLast4").value("9876"));
        assertThat(sheets.phoneForTest(Long.parseLong(id)).orElseThrow().envelope()).isEqualTo(originalEnvelope);
        var cleared = new LinkedHashMap<String,Object>(); cleared.put("rowVersion", 2); cleared.put("phone", null);
        writer.patch(NOTION + "/items/" + id, cleared).andExpect(status().isOk())
                .andExpect(jsonPath("$.phoneLast4").doesNotExist());
        writer.get(NOTION + "/worksheet?q=가상 연락처 비움&notion=true").andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].phone").doesNotExist()).andExpect(jsonPath("$.items[0].phoneLast4").doesNotExist());
        assertThat(sheets.phoneForTest(Long.parseLong(id)).orElseThrow().envelope()).isEqualTo(originalEnvelope);
    }

    @Test void districtDisplayEditsRequireDestinationPermissionAndDoNotReassignSourceOwnership() throws Exception {
        var admin = loggedInAdmin(); String id = create(admin, "가상 구역 표시 편집");
        var writer = notionWriter();
        writer.patch(NOTION + "/items/" + id, Map.of("rowVersion", 1, "regionCode", "R2", "districtCode", "D1"))
                .andExpect(status().isForbidden());
        admin.patch(NOTION + "/items/" + id, Map.of("rowVersion", 1, "regionCode", "R2", "districtCode", "D1"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.regionCode").value("R2"));
        assertThat(sheets.raw(Long.parseLong(id)).orElseThrow().regionCode()).isEqualTo("R1");
        writer.get(NOTION + "/items/" + id).andExpect(status().isOk()).andExpect(jsonPath("$.regionCode").value("R2"));
        var destinationOnly = loggedIn(createAccount(createPackage("표시 구역 조회", perms("callingSheetNotion", ro()), org("R2", "D1"))));
        destinationOnly.get(NOTION + "/items/" + id).andExpect(status().isNotFound());
        destinationOnly.get(NOTION + "/worksheet?q=가상 구역 표시 편집&notion=true").andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(0));
    }

    @Test void readOnlyOtherMenuAndOutOfScopeAccountsCannotAppendOrEditCells() throws Exception {
        var admin = loggedInAdmin(); String first = create(admin, "가상 권한 보호");
        var reader = loggedIn(createAccount(createPackage("노션 조회", perms("callingSheetNotion", ro()), org("R1", "D1"))));
        var sourceOnly = loggedIn(createAccount(createPackage("기존 조회", perms("callingSheet", full()), org("R1", "D1"))));
        for (var denied : List.of(reader, sourceOnly))
            for (String field : List.of("targetName", "notesAppend", "manpikInfo"))
                denied.patch(NOTION + "/items/" + first, Map.of("rowVersion", 1, field, "가상 변경"))
                        .andExpect(status().isForbidden());
        var other = loggedIn(createAccount(createPackage("노션 다른 구역", perms("callingSheetNotion", full()), org("R2", "D1"))));
        other.patch(NOTION + "/items/" + first, Map.of("rowVersion", 1, "notesAppend", "범위 밖 추가"))
                .andExpect(status().isNotFound());
        admin.get(SOURCE + "/items/" + first).andExpect(jsonPath("$.rowVersion").value(1));
    }

    private TestClient notionWriter() throws Exception {
        return loggedIn(createAccount(createPackage("노션 셀 편집", perms("callingSheetNotion", full()), org("R1", "D1"))));
    }

    private String create(TestClient admin, String name) throws Exception {
        return admin.json(admin.post(SOURCE + "/items", fixture(name)).andExpect(status().isCreated())).path("id").asText();
    }

    private static LinkedHashMap<String,Object> fixture(String name) {
        var result = new LinkedHashMap<String,Object>();
        result.put("targetName", name); result.put("regionCode", "R1"); result.put("districtCode", "D1");
        result.put("foundDate", "2026-12-10"); result.put("notes", "기존 특이사항"); result.put("phone", "010-0000-1234");
        result.put("rounds", List.of(Map.of("code", "1", "callerEmployeeId", "E-VIRT-1")));
        return result;
    }
}
