package com.smoa.callingsheet.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import com.smoa.callingsheet.ScopeSpec;
import com.smoa.callingsheet.SheetQuery;
import com.smoa.permission.DistrictKey;

class MyBatisCallingSheetRepositoryTest {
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
