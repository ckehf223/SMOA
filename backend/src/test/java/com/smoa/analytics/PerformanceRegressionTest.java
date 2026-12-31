package com.smoa.analytics;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import com.smoa.access.AccessGrant;
import com.smoa.analysis.PerformanceParticipation;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.scope.ScopeEnforcer;
import com.smoa.settings.SystemSettingsService;

class PerformanceRegressionTest {
    @Test
    void reportPeriodHandlesOpenBoundsAndMultipleYearsWithoutChangingDashboardDefaults() {
        assertThat(PerformanceService.reportPeriod(null, "2026-11-21", null, null, true).from()).isNull();
        assertThat(PerformanceService.reportPeriod("2024-01-01", null, null, null, true).to()).isNull();
        assertThat(PerformanceService.reportPeriod("2023-01-01", "2026-11-21", null, null, false).from()).isEqualTo("2023-01-01");
        assertThat(PerformanceService.reportPeriod(null, "2026-11-21", null, null, false).from()).isEqualTo("2026-11-01");
    }

    @Test
    void 같은_반은_조회_구역_전체에서_한_행으로_합치고_개인은_구역별로_유지한다() {
        var analytics = mock(AnalyticsService.class);
        var mapper = mock(AnalyticsMapper.class);
        var scope = mock(ScopeEnforcer.class);
        var activities = mock(PerformanceParticipation.class);
        when(activities.read(any(), any(), any(), nullable(String.class), anyMap())).thenReturn(PerformanceParticipation.Summary.empty());
        var r1 = new DistrictKey("R1", "D1");
        var r2 = new DistrictKey("R1", "D2");
        var grant = mock(AccessGrant.class);
        when(scope.effectiveScope(grant)).thenReturn(DataScope.org(Set.of(r1, r2)));
        when(analytics.districtNames(any(), any())).thenReturn(Map.of(r1, "1구역", r2, "2구역"));
        when(mapper.dashboardSchema()).thenReturn(Map.of());
        when(mapper.selectPerformancePeople(anyMap(), any(), anyList(), anyBoolean())).thenReturn(List.of(
                Map.of("regionCode", "R1", "districtCode", "D1", "groupKey", "1반", "findings", 2L),
                Map.of("regionCode", "R1", "districtCode", "D2", "groupKey", "1반", "findings", 3L)));
        when(activities.read(any(), any(), any(), nullable(String.class), anyMap())).thenReturn(new PerformanceParticipation.Summary(List.of(
                Map.of("regionCode", "R1", "districtCode", "D2", "groupKey", "1반", "activities", 4L, "minutes", 60L)), List.of(), List.of(), List.of()));
        var classScopes = mock(ClassReportScope.class);
        when(classScopes.resolve(eq(grant), anyString(), any())).thenReturn(new ClassReportScope.Access(DataScope.org(Set.of(r1, r2)), null));
        var service = new PerformanceService(analytics, mapper, activities, classScopes, mock(SystemSettingsService.class));
        var classes = service.overview(grant, "classData", "2026-11-01", "2026-11-27", null, null, null, null);
        assertThat(classes.rows()).hasSize(1);
        assertThat(classes.rows().getFirst().group()).isEqualTo("1반");
        assertThat(classes.rows().getFirst().values()).containsEntry("findings", 5L).containsEntry("activities", 4L);
        assertThat(classes.total()).containsEntry("findings", 5L).containsEntry("minutes", 60L);
        var members = service.overview(grant, "memberData", "2026-11-01", "2026-11-27", null, null, null, null);
        assertThat(members.rows()).hasSize(2);
    }

    @Test
    void 조직과_반_표시는_이름_대신_DB에서_전달한_순서를_사용한다() {
        var analytics = mock(AnalyticsService.class);
        var mapper = mock(AnalyticsMapper.class);
        var scope = mock(ScopeEnforcer.class);
        var activities = mock(PerformanceParticipation.class);
        when(activities.read(any(), any(), any(), nullable(String.class), anyMap())).thenReturn(PerformanceParticipation.Summary.empty());
        var first = new DistrictKey("R1", "D1");
        var tenth = new DistrictKey("R1", "D10");
        var grant = mock(AccessGrant.class);
        var districts = new LinkedHashMap<DistrictKey, String>();
        districts.put(first, "1구역");
        districts.put(tenth, "10구역");
        var classNames = new LinkedHashMap<String, String>();
        classNames.put("3", "세 번째 반");
        classNames.put("1", "첫 번째 반");
        when(scope.effectiveScope(grant)).thenReturn(DataScope.org(Set.of(tenth, first)));
        when(analytics.districtNames(any(), any())).thenReturn(districts);
        when(analytics.classNames()).thenReturn(classNames);
        when(mapper.dashboardSchema()).thenReturn(Map.of());
        when(mapper.selectPerformancePeople(anyMap(), any(), anyList(), anyBoolean())).thenReturn(List.of(
                Map.of("regionCode", "R1", "districtCode", "D10", "groupKey", "1", "findings", 2L),
                Map.of("regionCode", "R1", "districtCode", "D1", "groupKey", "3", "findings", 3L)));
        var classScopes = mock(ClassReportScope.class);
        when(classScopes.resolve(eq(grant), anyString(), any())).thenReturn(new ClassReportScope.Access(DataScope.org(Set.of(tenth, first)), null));
        var service = new PerformanceService(analytics, mapper, activities, classScopes, mock(SystemSettingsService.class));
        assertThat(service.overview(grant, "memberData", "2026-11-01", "2026-11-27", null, null, null, null).rows())
                .extracting(PerformanceService.Line::district).containsExactly("1구역", "10구역");
        assertThat(service.overview(grant, "classData", "2026-11-01", "2026-11-27", null, null, null, null).rows())
                .extracting(PerformanceService.Line::group).containsExactly("세 번째 반", "첫 번째 반");
    }
}
