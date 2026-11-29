package com.smoa.regiontrend;

import static org.assertj.core.api.Assertions.assertThat;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import java.time.LocalDate;
import java.util.*;
import com.smoa.access.AccessGrant;
import com.smoa.common.ApiException;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.*;
import com.smoa.reference.*;
import com.smoa.scope.ScopeEnforcer;
import com.smoa.settings.SystemSettingsService;

import org.junit.jupiter.api.Test;

class RegionTrendServiceTest {
    @Test
    void restrictedPrimaryTotalsExcludeTheExternalComparison() {
        var own = new DistrictKey("R1", "D1"); var other = new DistrictKey("R2", "D1"); var inactive = new DistrictKey("R2", "D2");
        var scope = DataScope.org(Set.of(own));
        var grant = new AccessGrant(null, "test", "test", true, false, Map.of(), Map.of(), scope);
        var mapper = mock(RegionTrendMapper.class); var analytics = mock(AnalyticsMapper.class);
        var reference = mock(ReferenceRepository.class); var settings = mock(SystemSettingsService.class);
        when(reference.activeDistricts()).thenReturn(Set.of(own, other));
        when(reference.regions()).thenReturn(List.of(new Region("R1", "첫 지역", true), new Region("R2", "둘째 지역", true)));
        when(reference.districts()).thenReturn(List.of(new District(own, "내 구역", true), new District(other, "비교 구역", true), new District(inactive, "종료", false)));
        when(settings.read(grant)).thenReturn(new SystemSettingsService.View(0, "default", false));
        when(mapper.selectFacts(any())).thenReturn(List.of(
                Map.of("periodIndex", 0, "kind", "arrivals", "stageIndex", 0, "regionCode", "R1", "districtCode", "D1", "amount", 3),
                Map.of("periodIndex", 0, "kind", "arrivals", "stageIndex", 0, "regionCode", "R2", "districtCode", "D1", "amount", 7)));
        var service = new RegionTrendService(mapper, analytics, reference, new ScopeEnforcer(reference), settings);
        var report = service.trend(grant, "2026-11-15", false, null, null, "R2", "D1");
        assertThat(report.districts()).extracting(RegionTrendService.DistrictOption::key).containsExactly(own);
        assertThat(report.compareDistricts()).extracting(RegionTrendService.DistrictOption::key).containsExactly(own, other);
        assertThat(report.weeks().getFirst().total().get("findings").count()).isEqualTo(3L);
        assertThat(report.weeks().getFirst().districts().getLast().stages().get("findings").count()).isEqualTo(7L);
        assertThatThrownBy(() -> service.trend(grant, null, false, "R2", "D1", null, null)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> service.trend(grant, null, false, null, null, "R2", "D2")).isInstanceOf(ApiException.class);
        var blank = new AccessGrant(null, "test", "test", true, false, Map.of(), Map.of(), DataScope.none());
        when(settings.read(blank)).thenReturn(new SystemSettingsService.View(0, "default", false));
        assertThatThrownBy(() -> service.trend(blank, null, false, null, null, "R2", "D1")).isInstanceOf(ApiException.class);
        var noSelection = service.trend(blank, null, false, null, null, null, null);
        assertThat(noSelection.compareDistricts()).isEmpty();
        assertThat(noSelection.weeks().getFirst().total().get("findings").count()).isNull();
    }

    @Test
    void lastDayOfTodayWeekIsStillInProgressButHistoricalLastDayIsComplete() {
        LocalDate saturday = LocalDate.parse("2026-11-28");
        var today = RegionTrendService.plan(saturday, saturday, 0, false);
        assertThat(today.weeks()).hasSize(8);
        assertThat(today.weeks().getLast().to()).isEqualTo(saturday.minusWeeks(1));
        assertThat(today.weeks()).allMatch(week -> !week.partial());
        assertThat(today.comparison()).isNull();

        var historical = RegionTrendService.plan(saturday, saturday.plusDays(1), 0, false);
        assertThat(historical.weeks().getLast().to()).isEqualTo(saturday);
        assertThat(historical.weeks().getLast().partial()).isFalse();
    }

    @Test
    void partialWeekAndComparisonUseTheSameNumberOfDaysFromConfiguredStart() {
        LocalDate wednesday = LocalDate.parse("2026-11-18");
        var plan = RegionTrendService.plan(wednesday, wednesday, 1, true);

        assertThat(plan.weeks()).hasSize(8);
        assertThat(plan.weeks().getLast().partial()).isTrue();
        assertThat(plan.weeks().getLast().from()).isEqualTo("2026-11-16");
        assertThat(plan.weeks().getLast().to()).isEqualTo(wednesday);
        assertThat(plan.weeks().getLast().end()).isEqualTo("2026-11-22");
        assertThat(plan.comparison().from()).isEqualTo("2026-11-09");
        assertThat(plan.comparison().to()).isEqualTo("2026-11-11");
        assertThat(plan.comparison().index()).isEqualTo(8);
    }
}
