package com.smoa.callingsheet.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.never;
import static org.mockito.ArgumentMatchers.anyMap;

import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import com.smoa.callingsheet.ScopeSpec;
import com.smoa.callingsheet.SheetQuery;
import com.smoa.permission.DistrictKey;
import com.smoa.audit.AuditStamp;
import com.smoa.callingsheet.CallingSheetRepository.Outcome;

class MyBatisCallingSheetRepositoryTest {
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
        verify(mapper).countSheets(filters.capture(), org.mockito.ArgumentMatchers.eq(false),
                org.mockito.ArgumentMatchers.eq(scope.districtPairs()));
        assertThat(filters.getValue().get("callResultLike")).isEqualTo("%연결 100!%!_완료!!%");
        assertThat(filters.getValue()).doesNotContainKey("callResult");
    }
}
