package com.smoa.regiontrend;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;

import org.junit.jupiter.api.Test;

class RegionTrendServiceTest {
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
