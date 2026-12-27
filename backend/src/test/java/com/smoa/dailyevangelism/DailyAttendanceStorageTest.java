package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.HashMap;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;

import com.smoa.audit.AuditStamp;
import com.smoa.config.LibraryContext;
import com.smoa.permission.DistrictKey;

class DailyAttendanceStorageTest {
    @Test void settingsUseTheCompositeDistrictAndKeepLargeEmployeeIdsExact() {
        var mapper = mock(DailyEvangelismMapper.class);
        var library = mock(LibraryContext.class);
        when(library.id()).thenReturn("fixture");
        var values = new HashMap<String,String>();
        when(mapper.upsertAttendanceExclusions(anyMap())).thenAnswer(invocation -> {
            Map<String,Object> query = invocation.getArgument(0);
            assertThat(query).containsEntry("storageKey","fixture").containsKey("stamp");
            String key = (String)query.get("fromKey");
            assertThat(key).matches("DAE1_[a-f0-9]{64}");
            values.put(key, (String)query.get("value"));
            return 1;
        });
        when(mapper.selectDraft(anyMap())).thenAnswer(invocation -> {
            Map<String,Object> query = invocation.getArgument(0);
            assertThat(query).containsEntry("storageKey","fixture");
            return values.get(query.get("fromKey"));
        });
        var repo = new MyBatisDailyEvangelismRepository(mapper, library, null, null, null, null, event -> {});
        var one = new DistrictKey("R1","23");
        var two = new DistrictKey("R12","3");
        assertThat(repo.attendanceExclusions(one)).isEmpty();
        repo.saveAttendanceExclusions(one, Set.of(42L,Long.MAX_VALUE), AuditStamp.system());
        assertThat(values.values()).containsExactly("[\"42\",\"9223372036854775807\"]");
        repo.saveAttendanceExclusions(two, Set.of(77L), AuditStamp.system());
        assertThat(repo.attendanceExclusions(one)).containsExactlyInAnyOrder(42L,Long.MAX_VALUE);
        repo.saveAttendanceExclusions(one, Set.of(), AuditStamp.system());
        assertThat(repo.attendanceExclusions(one)).isEmpty();
        assertThat(repo.attendanceExclusions(two)).containsExactly(77L);
    }
}
