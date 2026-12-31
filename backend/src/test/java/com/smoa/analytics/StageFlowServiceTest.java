package com.smoa.analytics;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.smoa.access.AccessGrant;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.program.ProgramAction;
import com.smoa.scope.ScopeEnforcer;

class StageFlowServiceTest {
    @Test
    void partialPeriodsUseTheExplicitBoundWithoutSelectingAnExactGoal() {
        var mapper = mock(StageFlowMapper.class);
        var analytics = mock(AnalyticsMapper.class);
        var enforcer = mock(ScopeEnforcer.class);
        var grant = mock(AccessGrant.class);
        var service = new StageFlowService(mapper, analytics, null, enforcer, null);
        var district = new DistrictKey("R", "D");
        List<DistrictKey> allowed = List.of(district);
        Map<String, Object> schema = Map.of();
        String today = LocalDate.now(ZoneId.of("Asia/Seoul")).toString();
        var startOnly = new AnalyticsService.Query("2020-01-01", today, "R", "D");
        var endOnly = new AnalyticsService.Query(null, "2020-01-31", "R", "D");
        when(grant.canAll("stages", ProgramAction.ACCESS, ProgramAction.READ)).thenReturn(true);
        when(enforcer.effectiveScope(org.mockito.ArgumentMatchers.eq(grant), org.mockito.ArgumentMatchers.any())).thenReturn(DataScope.org(allowed));
        when(analytics.dashboardSchema()).thenReturn(schema);

        Map<String, String> starting = Map.of("from", startOnly.from(), "allPeriod", "true", "regionCode", "R", "districtCode", "D");
        Map<String, String> ending = Map.of("to", endOnly.to(), "allPeriod", "true", "regionCode", "R", "districtCode", "D",
                "basis", "registered");
        when(mapper.selectDatedStages(schema, startOnly, allowed, false)).thenReturn(List.of(
                Map.of("CB", "20191231"), Map.of("CB", "20200101")));
        when(mapper.selectFilteredStages(schema, endOnly, allowed, false, StageFlowFilter.from(ending))).thenReturn(List.of(
                Map.of("CB", "20191231"), Map.of("CB", "20200201")));

        var from = service.period(grant, ProgramAction.READ, starting);
        var to = service.period(grant, ProgramAction.READ, ending);
        assertThat(from.from()).isEqualTo("2020-01-01");
        assertThat(from.to()).isEqualTo(today);
        assertThat(from.inventory().getFirst().entered()).isOne();
        assertThat(to.from()).isNull();
        assertThat(to.to()).isEqualTo("2020-01-31");
        assertThat(to.inventory().getFirst().entered()).isOne();
        verify(mapper).selectDatedStages(schema, startOnly, allowed, false);
        verify(mapper).selectFilteredStages(schema, endOnly, allowed, false, StageFlowFilter.from(ending));
        verifyNoMoreInteractions(mapper);
    }

    @Test
    void countsLaterAttainmentAndKeepsTheLastConfirmedStageAtPeriodEnd() {
        List<Map<String, Object>> data = List.of(
                Map.of("CB", "20261101", "MP", "20261101", "CA", "20261108"),
                Map.of("CB", "20261027", "failDate", "20261103", "failReason", "실제 탈락"),
                Map.of("CA", "20261018", "HB", "20261105", "failDate", "20261105", "failReason", "상신"),
                Map.of("CB", "20261025"),
                Map.of("CB", "20261104", "MP", "20261102"),
                Map.of("CB", "20261131", "statusCode", "CB"),
                Map.of("statusCode", "NEW"));
        var summary = StageFlowService.summarize(LocalDate.parse("2026-11-01"), LocalDate.parse("2026-11-05"),
                LocalDate.parse("2026-11-15"), data, Map.of("CB", 2L, "MP", 0L));
        assertThat(summary.inventory()).contains(
                new StageFlowService.Inventory("찾B", 2, 2L, 1.0, 1, 2),
                new StageFlowService.Inventory("만픽", 2, 0L, null, 0, 1),
                new StageFlowService.Inventory("찾A", 0, null, null, 0, 0),
                new StageFlowService.Inventory("합B", 1, null, null, 0, 1));
        assertThat(summary.progression()).contains(
                new StageFlowService.Progress("찾B", "만픽", 2, 1, 0.5),
                new StageFlowService.Progress("찾B", "찾A", 2, 1, 0.5),
                new StageFlowService.Progress("만픽", "찾A", 2, 1, 0.5),
                new StageFlowService.Progress("찾A", "합B", 0, 0, null));
        assertThat(summary.undated()).isEqualTo(1);
    }
}
