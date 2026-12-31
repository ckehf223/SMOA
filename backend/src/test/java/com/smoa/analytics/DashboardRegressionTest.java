package com.smoa.analytics;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import com.smoa.access.AccessGrant;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.records.*;
import com.smoa.reference.ReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

class DashboardRegressionTest {
    @SuppressWarnings("unchecked")
    @Test
    void 미확인_찾은날은_실적에서_빼고_활동건수와_노방시간을_구분한다() {
        ObjectProvider<AnalyticsMapper> mapper = mock(ObjectProvider.class);
        var records = mock(RecordRepository.class);
        var reference = mock(ReferenceRepository.class);
        var enforcer = mock(ScopeEnforcer.class);
        var grant = mock(AccessGrant.class);
        when(enforcer.effectiveScope(org.mockito.ArgumentMatchers.eq(grant), org.mockito.ArgumentMatchers.any())).thenReturn(DataScope.all());
        when(records.searchPeople(any(), any())).thenReturn(List.of(
                new Person("1", null, Map.of(PersonField.FOUND_DATE, "2026-11-10", PersonField.DATE_UNKNOWN, true),
                        null, false, 1L, null, null),
                new Person("2", null, Map.of(PersonField.FOUND_DATE, "2026-11-10", PersonField.DATE_UNKNOWN, false),
                        null, false, 1L, null, null)));
        when(records.searchActivities(any(), any())).thenReturn(List.of(
                new Activity("1", null, null, Map.of(ActivityField.MINUTES, 60, ActivityField.CLASSIFICATION2, "노방"), 1L, null, null),
                new Activity("2", null, null, Map.of(ActivityField.MINUTES, 120, ActivityField.CLASSIFICATION2, "소셜링"), 1L, null, null)));
        var service = new AnalyticsService(mapper, records, enforcer, reference);
        var result = service.dashboard(grant, "2026-11-01", "2026-11-27", null, null);
        assertThat(result.totals().people()).isEqualTo(2);
        assertThat(result.totals().findings()).isEqualTo(1);
        assertThat(result.totals().activities()).isEqualTo(2);
        assertThat(result.totals().minutes()).isEqualTo(60);
        assertThat(result.days().stream().mapToLong(AnalyticsService.DayTotal::total).sum()).isEqualTo(1);
    }

    @SuppressWarnings("unchecked")
    @Test
    void 실DB는_자료실_식별자_없이_구역_선택에서_미배정_자료를_제외한다() {
        ObjectProvider<AnalyticsMapper> mapper = mock(ObjectProvider.class);
        var sql = mock(AnalyticsMapper.class);
        var records = mock(RecordRepository.class);
        var reference = mock(ReferenceRepository.class);
        var enforcer = mock(ScopeEnforcer.class);
        var grant = mock(AccessGrant.class);
        var key = new DistrictKey("R1", "D1");
        var allowed = List.of(key);
        Map<String, Object> schema = Map.of("introducerCodes", true);
        when(mapper.getIfAvailable()).thenReturn(sql);
        when(sql.dashboardSchema()).thenReturn(schema);
        when(enforcer.effectiveScope(org.mockito.ArgumentMatchers.eq(grant), org.mockito.ArgumentMatchers.any())).thenReturn(DataScope.allListed(allowed));
        var service = new AnalyticsService(mapper, records, enforcer, reference);

        var filter = new AnalyticsService.Query("2026-11-01", "2026-11-27", "R1", "D1");
        service.dashboard(grant, filter.from(), filter.to(), filter.regionCode(), filter.districtCode());
        verify(sql).selectPeopleMetrics(schema, filter, allowed, false);
        verify(sql).selectActivityMetrics(schema, filter, allowed, false);

        var all = new AnalyticsService.Query(filter.from(), filter.to(), null, null);
        service.dashboard(grant, all.from(), all.to(), null, null);
        verify(sql).selectPeopleMetrics(schema, all, allowed, true);
        verify(sql).selectActivityMetrics(schema, all, allowed, true);
        verifyNoInteractions(records);
    }
}
