package com.smoa.callingsheet.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.never;
import static org.mockito.ArgumentMatchers.anyMap;

import java.util.Map;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import com.smoa.callingsheet.ScopeSpec;
import com.smoa.callingsheet.SheetQuery;
import com.smoa.callingsheet.SheetLocalEdits;
import com.smoa.callingsheet.CallingSheetRepository.Update;
import com.smoa.permission.DistrictKey;
import com.smoa.audit.AuditStamp;
import com.smoa.callingsheet.CallingSheetRepository.Outcome;

class MyBatisCallingSheetRepositoryTest {
    @Test void sourceOnlyCellEditsKeepPhysicalApplicationColumnsAndExistingRoundAssignmentsUntouched() {
        var mapper = mock(CallingSheetMapper.class);
        var repository = new MyBatisCallingSheetRepository(mapper);
        var scope = new ScopeSpec(false, Set.of(new DistrictKey("R1", "D1")));
        String source = "{\"v\":1,\"f\":{\"_notionEdits\":{\"v\":1,\"values\":{\"targetName\":\"가상 시트 이름\","
                + "\"regionCode\":\"R2\",\"districtCode\":\"D2\",\"manpikInfo\":\"첫 줄\\n둘째 줄\"},"
                + "\"originalDistrict\":{\"regionCode\":\"R1\",\"districtCode\":\"D1\"},"
                + "\"phone\":{\"present\":true,\"enc\":\"sealed-sheet-phone\",\"last4\":\"9876\"}},"
                + "\"_notionImport\":{\"source\":\"sealed-original-page\"}}}";
        var stored = new java.util.HashMap<String,Object>(Map.of("id", 77L, "targetId", 99L,
                "rowVersion", 2L, "targetName", "가상 신청서 원본 이름", "regionCode", "R1", "districtCode", "D1",
                "phoneLast4", "1234", "sourceEnc", source));
        when(mapper.updateSheet(anyMap())).thenReturn(1);
        when(mapper.selectSheetById(77L, false, scope.districtPairs(), false)).thenReturn(stored);
        when(mapper.selectRounds(List.of(77L), false, scope.districtPairs(), true)).thenReturn(List.of(
                Map.of("sheetId", 77L, "code", "1", "label", "1차", "callerName", "가상 기존 담당", "callerEmployeeId", "1")));
        var result = repository.update(77L, new Update(Map.of(), List.of(), List.of(), false, null, true, source),
                1L, scope, AuditStamp.system());
        assertThat(result.outcome()).isEqualTo(Outcome.OK);
        assertThat(result.row().targetName()).isEqualTo("가상 시트 이름");
        assertThat(result.row().targetId()).isEqualTo(99L);
        assertThat(result.row().phoneLast4()).isEqualTo("9876");
        assertThat(result.row().manpikInfo()).isEqualTo("첫 줄\n둘째 줄");
        assertThat(SheetLocalEdits.securityDistrict(result.row())).isEqualTo(new DistrictKey("R1", "D1"));
        assertThat(result.row().rounds()).hasSize(1);
        assertThat(result.row().rounds().get(0).callerName()).isEqualTo("가상 기존 담당");
        @SuppressWarnings("unchecked") ArgumentCaptor<Map<String,Object>> values = ArgumentCaptor.forClass(Map.class);
        verify(mapper).updateSheet(values.capture());
        assertThat(values.getValue()).containsEntry("sourceChange", true).containsEntry("sourceEnc", source)
                .containsEntry("expectedVersion", 1L).containsEntry("districts", scope.districtPairs())
                .containsEntry("changed", List.of()).doesNotContainKeys("targetName", "targetId", "introducerId",
                        "regionCode", "districtCode", "phoneEnc", "phoneLast4", "manpikInfo", "foundDate");
        verify(mapper, never()).upsertRound(anyMap());
        verify(mapper, never()).deleteRound(org.mockito.ArgumentMatchers.anyLong(), org.mockito.ArgumentMatchers.anyString());
    }

    @Test void staleSourceEditsDoNotChangeRoundRowsOrReturnASuccessfulSave() {
        var mapper = mock(CallingSheetMapper.class); var repository = new MyBatisCallingSheetRepository(mapper);
        var scope = new ScopeSpec(false, Set.of(new DistrictKey("R1", "D1")));
        when(mapper.updateSheet(anyMap())).thenReturn(0);
        when(mapper.selectSheetById(77L, false, scope.districtPairs(), false))
                .thenReturn(Map.of("id", 77L, "rowVersion", 3L, "sourceEnc", "{\"v\":1}"));
        var update = new Update(Map.of(), List.of(new com.smoa.callingsheet.RoundEntry("1", "1차", null, "가상", "1", null)),
                List.of("2"), false, null, true, "{\"v\":1,\"f\":{}}");
        assertThat(repository.update(77L, update, 1, scope, AuditStamp.system()).outcome()).isEqualTo(Outcome.CONFLICT);
        verify(mapper, never()).upsertRound(anyMap());
        verify(mapper, never()).deleteRound(org.mockito.ArgumentMatchers.anyLong(), org.mockito.ArgumentMatchers.anyString());
    }

    @Test void deletionUsesCurrentScopedVersionAndReturnsTheDeletedState() {
        var mapper=mock(CallingSheetMapper.class);var repo=new MyBatisCallingSheetRepository(mapper);
        var scope=new ScopeSpec(false,Set.of(new DistrictKey("R1","D1")));
        var before=new java.util.HashMap<String,Object>(Map.of("id",77L,"rowVersion",1L,"targetName","가상 대상자","deleted",0));
        var after=new java.util.HashMap<>(before);after.put("rowVersion",2L);after.put("deleted",1);
        when(mapper.selectSheetById(77L,false,scope.districtPairs(),true)).thenReturn(before,after);
        when(mapper.setDeleted(anyMap())).thenReturn(1);
        var result=repo.setDeleted(77L,true,1L,scope,AuditStamp.system());
        assertThat(result.outcome()).isEqualTo(Outcome.OK);assertThat(result.row().deleted()).isTrue();
        assertThat(result.row().rowVersion()).isEqualTo(2L);
        @SuppressWarnings("unchecked") ArgumentCaptor<Map<String,Object>> values=ArgumentCaptor.forClass(Map.class);
        verify(mapper).setDeleted(values.capture());
        assertThat(values.getValue()).containsEntry("expectedVersion",1L).containsEntry("wasDeleted",false)
                .containsEntry("districts",scope.districtPairs()).containsEntry("includeDeleted",true);
        assertThat(values.getValue().get("sourceEnc").toString()).contains("TRASHED","history");
    }
    @Test void missingAndStaleRowsNeverWriteTheSourceEnvelope() {
        var mapper=mock(CallingSheetMapper.class);var repo=new MyBatisCallingSheetRepository(mapper);
        var scope=new ScopeSpec(false,Set.of(new DistrictKey("R1","D1")));
        assertThat(repo.setDeleted(77L,true,1L,scope,AuditStamp.system()).outcome()).isEqualTo(Outcome.NOT_FOUND);
        when(mapper.selectSheetById(77L,false,scope.districtPairs(),true)).thenReturn(Map.of("rowVersion",2L,"deleted",0));
        assertThat(repo.setDeleted(77L,true,1L,scope,AuditStamp.system()).outcome()).isEqualTo(Outcome.CONFLICT);
        verify(mapper,never()).setDeleted(anyMap());
    }
    @Test
    void resultSearchBindsEscapedContainsPatternWithoutExpandingScope() {
        var mapper = mock(CallingSheetMapper.class);
        var repository = new MyBatisCallingSheetRepository(mapper);
        var scope = new ScopeSpec(false, Set.of(new DistrictKey("L3", "G1")));
        var query = new SheetQuery(null, null, null, null, "연결 100%_완료!", null, null, null, null, null,
                null, null, null, null, false, "foundDate", true, 0, 25);
        repository.search(query, scope);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, Object>> filters = ArgumentCaptor.forClass(Map.class);
        verify(mapper).selectSheets(filters.capture(), org.mockito.ArgumentMatchers.eq(false),
                org.mockito.ArgumentMatchers.eq(scope.districtPairs()),
                org.mockito.ArgumentMatchers.eq(0), org.mockito.ArgumentMatchers.eq(25));
        verify(mapper, never()).countSheets(anyMap(), org.mockito.ArgumentMatchers.anyBoolean(),
                org.mockito.ArgumentMatchers.anyList());
        assertThat(filters.getValue().get("callResultLike")).isEqualTo("%연결 100!%!_완료!!%");
        assertThat(filters.getValue()).doesNotContainKey("callResult");
    }
}
