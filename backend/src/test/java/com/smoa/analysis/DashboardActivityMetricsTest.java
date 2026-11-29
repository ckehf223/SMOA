package com.smoa.analysis;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.smoa.analysis.AnalysisData.Activity;
import com.smoa.analysis.AnalysisData.Filter;
import com.smoa.analysis.AnalysisData.Member;

class DashboardActivityMetricsTest {
    @Test
    void mergesRoadTimeByIdentityAndCountsScopedParticipantsAcrossChannelsOnce() {
        var filter = new Filter(date("2026-12-01"), date("2026-12-02"), null, null, false);
        var members = List.of(new Member("1", "테스트", "R1", "D1"), new Member("2", "동명이", "R1", "D1"),
                new Member("3", "동명이", "R2", "D1"));
        var retired = List.of(new Member("4", "이전 직원", "R1", "D1"));
        var rows = List.of(
                activity("2026-11-30", "23:45", "00:15", "1", "테스트", "노방"),
                activity("2026-12-01", "00:05", "00:45", "1", "테스트", "노방"),
                activity("2026-12-01", "00:30", "01:00", null, "테스 트", "노방"),
                activity("2026-12-01", "10:00", "11:00", "1", "테스트", "소셜링"),
                activity("2026-12-02", "10:00", "11:00", null, "동명이", "노방"),
                activity("2026-12-02", "10:00", "10:15", "3", "동명이", "소셜링"),
                activity("2026-12-02", "10:00", "10:20", "4", "이전 직원", "노방"),
                activity("2026-12-02", "10:00", "10:30", "other", "외부", "노방"),
                activity("2026-12-02", null, null, "1", "테스트", "노방"),
                activity("2026-12-02", "11:00", "11:30", null, null, "노방"),
                activity("2026-11-30", "22:00", "23:00", "2", "동명이", "노방"));

        var totals = DashboardActivityMetrics.summarize(filter, members, retired, rows);
        assertThat(totals).isEqualTo(new DashboardActivityMetrics.Totals(3, 2, 3, 170, 1, 1, 1, 1, 1, 10,
                Map.of("노방", 2L, "소셜링", 2L)));
    }

    private static LocalDate date(String value) {
        return LocalDate.parse(value);
    }

    private static Activity activity(String day, String start, String end, String id, String name, String channel) {
        return new Activity(date(day), start == null ? null : LocalTime.parse(start), end == null ? null : LocalTime.parse(end),
                "R1", "D1", id, null, name, null, null, null, channel, false);
    }
}
