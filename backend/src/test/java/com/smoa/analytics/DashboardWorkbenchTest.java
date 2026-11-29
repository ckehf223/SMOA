package com.smoa.analytics;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import com.smoa.analysis.AnalysisData.Member;
import com.smoa.analysis.DashboardActivityMetrics;
import com.smoa.analytics.StageFlowService.Stage;
import com.smoa.organization.BusinessService.ActivityCoverage;
import com.smoa.organization.BusinessService.DashboardRegionalActivity;
import com.smoa.permission.DistrictKey;
import static org.assertj.core.api.Assertions.assertThat;

class DashboardWorkbenchTest {
    private static LocalDate at(String date) { return LocalDate.parse(date); }

    @Test
    void comparesExactScopedGoalsAndFollowsSourceCohortsBeyondTheSelectedPeriod() {
        var periods = DashboardWorkbench.periods(at("2026-11-01"), at("2026-11-07"), "week");
        var current = Map.<String, Object>of("regionCode", "F1", "districtCode", "D1", "CB", "20261102",
                "CA", "20261109", "HB", "20261110", "findingClass", "가반", "className", "B", "channel", "LB");
        var other = Map.<String, Object>of("regionCode", "F2", "districtCode", "D1", "CB", "20261103", "CA", "20261020");
        var prior = Map.<String, Object>of("CB", "20261031", "CA", "20261105", "className", "A");
        var goals = List.<Map<String, Object>>of(Map.of("regionCode", "F1", "districtCode", "D1", "CB", 3L, "CA", 0L));
        var members = List.of(new Member("1", "", "F1", "D1", "F", "A"), new Member("2", "", "F1", "D1"),
                new Member("3", "", "F1", "D1"));
        var regional = new DashboardRegionalActivity(members, List.of(), new ActivityCoverage(1, 1, 0), new ActivityCoverage(0, 1, 1));
        var participants = new DashboardActivityMetrics.Totals(1, 1, 1, 120, 0, 0, 1, 0, 0, 3, Map.of("노방", 1L));
        var data = DashboardWorkbench.calculate(periods, at("2026-11-28"), List.of(current, other, prior), goals, regional,
                participants, Map.of(new DistrictKey("F1", "D1"), "가 구역", new DistrictKey("F2", "D1"), "나 구역"),
                Map.of("A", "가반", "B", "나반"), Map.of(), Map.of("LB", "노방"), Map.of("F", "전일자"));
        assertThat(data.history()).hasSize(6);
        assertThat(data.history().get(4).counts().get(Stage.CB)).isEqualTo(1);
        assertThat(data.history().getLast().counts()).isEqualTo(Map.of(Stage.CB, 2, Stage.CA, 1, Stage.HB, 0));
        assertThat(data.conversions()).contains(new DashboardWorkbench.Conversion("찾B", "찾A", 2, 1));
        assertThat(data.classes()).anySatisfy(row -> {
            assertThat(row.code()).isEqualTo("A");
            assertThat(row.counts().get(Stage.CB)).isEqualTo(1);
            assertThat(row.conversions()).contains(new DashboardWorkbench.Conversion("찾B", "찾A", 1, 1));
        });
        assertThat(data.goals()).contains(new DashboardWorkbench.Goal("찾B", 2L, 1, 3L, 1L, 2L),
            new DashboardWorkbench.Goal("찾A", 1L, 1, 0L, 0L, 0L), new DashboardWorkbench.Goal("만픽", 0L, 0, null, 0L, 0L));
        assertThat(data.gaps()).containsExactly(new DashboardWorkbench.Gap("가 구역", "찾B", 1L, 3L, 2L, "F1", "D1"));
        assertThat(data.activity().members()).isEqualTo(3);
        assertThat(data.activity().coverageMembers()).isEqualTo(2);
        assertThat(data.activity().current()).isEqualTo(new DashboardWorkbench.Coverage(1, 1, 0));
        assertThat(data.activity().previous()).isEqualTo(new DashboardWorkbench.Coverage(0, 1, 1));
        assertThat(data.activity().previousFrom()).isEqualTo(at("2026-10-25"));
        assertThat(data.activity().previousTo()).isEqualTo(at("2026-10-31"));
        assertThat(data.activity().workers()).isEqualTo(1);
        assertThat(data.activity().streetMinutes()).isEqualTo(120);
        assertThat(data.activity().channels()).contains(new DashboardWorkbench.Channel("노방", 1, 1));
        assertThat(data.activity().employments()).containsEntry("전일자", 1L);
    }

    @Test
    void supportsCalendarMonthAndCustomSpanComparisons() {
        var months = DashboardWorkbench.periods(at("2024-03-01"), at("2024-03-31"), "month");
        assertThat(months.get(4).from()).isEqualTo(at("2024-02-01"));
        assertThat(months.get(4).to()).isEqualTo(at("2024-02-29"));
        var custom = DashboardWorkbench.periods(at("2024-01-01"), at("2024-01-03"), "custom");
        assertThat(custom.get(4).from()).isEqualTo(at("2023-12-29"));
        assertThat(custom.get(4).to()).isEqualTo(at("2023-12-31"));
    }
}
