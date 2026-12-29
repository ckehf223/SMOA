package com.smoa.callingsheet;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Supplier;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockHttpServletRequest;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.account.AccountRepository;
import com.smoa.account.UnitOfWork;
import com.smoa.common.ApiException;
import com.smoa.crypto.ContactVault;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.program.Program;
import com.smoa.program.ProgramAction;
import com.smoa.program.ProgramCategory;
import com.smoa.reference.memory.MemoryReferenceRepository;

class CallingSheetNotionDbEditServiceTest {
    private final CallingSheetRepository repository = mock(CallingSheetRepository.class);
    private final AccountRepository accounts = mock(AccountRepository.class);
    private final ContactVault vault = mock(ContactVault.class);
    private final UnitOfWork unit = new UnitOfWork() { public <T> T execute(Supplier<T> work) { return work.get(); } };
    private final CallingSheetService service = new CallingSheetService(repository, new MemoryReferenceRepository(),
            accounts, vault, unit);

    @org.junit.jupiter.api.BeforeEach void runBatch() {
        when(repository.executeBatch(any())).thenCallRealMethod();
    }

    @Test void manualCreationKeepsAgeAndResidenceInTheWorksheetProjection() {
        when(repository.assignmentOnly()).thenReturn(true);
        when(repository.insert(any(), any(), any())).thenAnswer(invocation -> {
            java.util.function.LongFunction<CallingSheetRepository.Secrets> seal = invocation.getArgument(1);
            var source = seal.apply(77L).sourceEnc();
            assertThat(SheetLocalEdits.has(source, "ageText")).isTrue();
            assertThat(SheetLocalEdits.has(source, "targetName")).isFalse();
            return SheetLocalEdits.apply(row().with(Map.of(), null, false, null, true, source, 1, "created"));
        });
        var saved = service.create(grant(false), Map.of("targetName", "가상 신규", "ageText", "21",
                "residence", "가상 동네", "regionCode", "R1", "districtCode", "D1"));
        assertThat(saved.ageText()).isEqualTo("21");
        assertThat(saved.residence()).isEqualTo("가상 동네");
    }

    @Test void dbAssignmentModeAllowsNotionCellsThroughSourceOverridesInsteadOfWritingLinkedSourceFields() throws Exception {
        when(repository.assignmentOnly()).thenReturn(true);
        var current = row();
        when(repository.find(eq(77L), any(), eq(false))).thenReturn(Optional.of(current));
        when(accounts.findById("owner")).thenReturn(Optional.of(new Account("owner", "owner", "가상 담당", "pkg", "unused", true, 1)));
        when(repository.update(eq(77L), any(), eq(1L), any(), any())).thenAnswer(call -> {
            CallingSheetRepository.Update update = call.getArgument(1);
            return CallingSheetRepository.Result.ok(SheetLocalEdits.apply(current.with(update.changes(), null,
                    update.phoneChange(), null, update.sourceChange(), update.sourceEnc(), 2, "updated")));
        });
        var edit = new LinkedHashMap<String,Object>();
        edit.put("rowVersion", 1); edit.put("targetName", "가상 표시 이름"); edit.put("introducerName", "가상 표시 인도자");
        edit.put("regionCode", "R2"); edit.put("districtCode", "D1"); edit.put("sexCode", "여"); edit.put("ageText", "2000년생");
        edit.put("residence", "가상 거주지"); edit.put("preferredPlace", "잠실"); edit.put("consultTopic", "");
        edit.put("manpikInfo", "가상 첫 일정\n가상 둘째 일정");
        edit.put("manpikConfirmedAt", "2026-12-16T17:30"); edit.put("assignedUserId", "owner");
        edit.put("notesAppend", "가상 추가 특이사항");
        var saved = service.update(grant(true), 77, edit);
        assertThat(saved.targetName()).isEqualTo("가상 표시 이름");
        assertThat(saved.callStatus()).isEqualTo("0차");
        assertThat(saved.manpikInfo()).isEqualTo("가상 첫 일정\n가상 둘째 일정");
        assertThat(saved.notes()).isEqualTo("기존 메모  가상 추가 특이사항");
        assertThat(saved.targetId()).isEqualTo(99L);
        assertThat(saved.introducerId()).isEqualTo("E-VIRT-1");
        assertThat(saved.foundDate()).isEqualTo("2026-12-10");
        @SuppressWarnings("unchecked") ArgumentCaptor<CallingSheetRepository.Update> update = ArgumentCaptor.forClass(CallingSheetRepository.Update.class);
        verify(repository).update(eq(77L), update.capture(), eq(1L), any(), any());
        assertThat(update.getValue().changes()).isEmpty();
        assertThat(update.getValue().phoneChange()).isFalse();
        assertThat(update.getValue().sourceChange()).isTrue();
        var marker = new ObjectMapper().readTree(update.getValue().sourceEnc()).path("f");
        assertThat(marker.path("_notionEdits").path("values").path("consultTopic").asText()).isEmpty();
        assertThat(marker.path("_notionEdits").path("values").path("assignedUserName").asText()).isEqualTo("가상 담당");
        assertThat(marker.path("_notionEdits").path("values").path("notes").asText()).isEqualTo("기존 메모  가상 추가 특이사항");
        assertThat(marker.path("_notionImport").path("source").asText()).isEqualTo("sealed-original-page");
        assertThat(marker.path("notes").get(0).asText()).isEqualTo("sealed-old-note");
        verify(repository, never()).appendAudit(any(), any());
    }

    @Test void protectedNotionCellsAndExistingOriginalMenuRestrictionsStillFailBeforeAnyDbWrite() {
        when(repository.assignmentOnly()).thenReturn(true);
        when(repository.find(eq(77L), any(), eq(false))).thenReturn(Optional.of(row()));
        for (var invalid : Map.<String,Object>of("callStatus", "5차", "foundDate", "2026-12-16", "notes", List.of("잘못된 입력"),
                "applicationRemarks", "비고 금지", "targetId", 2, "introducerId", "E-VIRT-2", "history", List.of()).entrySet())
            assertThatThrownBy(() -> service.update(grant(true), 77, Map.of("rowVersion", 1, invalid.getKey(), invalid.getValue())))
                    .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> service.update(grant(false), 77, Map.of("rowVersion", 1, "targetName", "기존 경로 수정")))
                .isInstanceOf(ApiException.class);
        verify(repository, never()).update(anyLong(), any(), anyLong(), any(), any());
    }

    @Test void worksheetNeverReopensApplicationPhoneOrTopicAfterExplicitSheetClears() {
        String source = SheetLocalEdits.mark(row().sourceEnc(), row(), Map.of(SheetField.CONSULT_TOPIC, ""),
                false, true, null, null);
        var cleared = SheetLocalEdits.apply(row().with(Map.of(), null, false, null, true, source, 2, "updated"));
        when(repository.search(any(), any())).thenReturn(new CallingSheetRepository.Page(List.of(cleared), 1));
        when(repository.worksheetSecrets(anyList(), any())).thenReturn(Map.of(77L,
                new CallingSheetRepository.WorksheetSecret("sealed-original-application-phone", "APP-77", "sealed-application-details", null)));
        when(vault.available()).thenReturn(true);
        var worksheet = service.worksheet(grant(true), Map.of("notion", "true"));
        var item = (Map<?,?>) ((List<?>) worksheet.get("items")).getFirst();
        assertThat(item.get("consultTopic")).isEqualTo("");
        assertThat(item.get("phone")).isNull();
        assertThat(item.get("phoneLast4")).isNull();
        verify(vault, never()).openText(anyString(), anyString());
    }

    private static AccessGrant grant(boolean notion) {
        String id = notion ? "callingSheetNotion" : "callingSheet";
        var program = new Program(id, "가상 시트", "콜링", ProgramCategory.BUSINESS, "/pages/" + id + ".html", id,
                Set.of(ProgramAction.READ, ProgramAction.WRITE, ProgramAction.EXPORT), false, true, 1);
        var account = new Account("fixture", "fixture", "가상 계정", "pkg", "unused", true, 1);
        var raw = new AccessGrant(account, "pkg", "가상", true, false,
                Map.of(id, new ActionPermission(true, true, true, true)), Map.of(id, program), DataScope.all());
        return CallingSheetAccess.forRequest(raw, new MockHttpServletRequest("PATCH", "/api/programs/" + id + "/items/77"));
    }

    private static SheetRow row() {
        return new SheetRow(77, 99L, "NEW", "2026-12-10", "부재", "가상 신청서 원본", "E-VIRT-1", "가상 인도자",
                "R1", "D1", "남", "20", "원본 거주지", "원본 장소", "기존 메모", "원본 주제", null, "",
                null, "", "1234", List.of(), 1, false, "created", "updated",
                "{\"v\":1,\"f\":{\"notes\":[\"sealed-old-note\"],\"_notionImport\":{\"source\":\"sealed-original-page\"}}}", "신청서 비고");
    }
}
