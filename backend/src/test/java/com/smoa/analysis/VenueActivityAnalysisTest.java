package com.smoa.analysis;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.analysis.AnalysisData.Activity;
import com.smoa.analysis.AnalysisData.Filter;
import com.smoa.analysis.AnalysisData.Finding;
import com.smoa.analysis.AnalysisData.Member;
import com.smoa.analysis.AnalysisData.Rows;
import com.smoa.permission.DistrictKey;
import com.smoa.records.RecordRepository.CodeItem;

class VenueActivityAnalysisTest {
    private static final LocalDate DAY = LocalDate.of(2026, 10, 1);
    private static final DistrictKey FIRST = new DistrictKey("R1", "D1");
    private static final DistrictKey SECOND = new DistrictKey("R2", "D1");
    private static final Map<String, List<CodeItem>> CODES = Map.of(
            "ACTIVITY_PLACE", List.of(new CodeItem("STATION", "가상역", 1, true), new CodeItem("PARK", "가상공원", 2, true)),
            "PS02", List.of(new CodeItem("1B", "1반", 1, true), new CodeItem("2B", "2반", 2, true)));

    @Test
    void findsOwnSessionWithDesktopOverlapDeduplicationAndQualityGaps() {
        var activities = List.of(
                activity(FIRST, "11", "가상활동자", "13:00", "14:30", "STATION", "1B", "internal-1"),
                activity(FIRST, "11", "가상활동자", "13:30", "14:00", "가상역", "1반", "internal-2"),
                activity(FIRST, "11", "가상활동자", "14:00", "15:00", "가상공원", "1", null),
                activity(FIRST, "12", "다른활동자", "13:00", "14:00", "STATION", "1B", null),
                activity(FIRST, null, "", "13:00", "14:00", "STATION", "1B", null),
                activity(FIRST, null, "", null, null, "", "1B", null));
        var findings = List.of(
                finding(FIRST, null, "가상활동자", "13:30", "가상역", "1", DAY.plusDays(7)),
                finding(FIRST, "11", "가상활동자", "13:00", "가상역", "1반", null),
                finding(FIRST, "13", "미연결", "13:40", "가상역", "1B", null),
                finding(SECOND, "11", "가상활동자", "13:45", "가상역", "1반", null),
                finding(FIRST, "11", "가상활동자", "14:10", "가상공원", "1", null),
                finding(FIRST, "11", "가상활동자", "14:50", "가상공원", "1", null),
                finding(FIRST, "11", "가상활동자", null, "", "1", null));
        var report = report(new Rows(findings, activities), new Filter(DAY, DAY, null, null, false), null, List.of());
        assertThat(report.totals().minutes()).isEqualTo(150);
        assertThat(report.totals().matched()).isEqualTo(3);
        assertThat(report.totals().unmatched()).isEqualTo(4);
        assertThat(report.quality()).isEqualTo(new VenueActivityAnalysis.Quality(1, 1, 1, 0, 1, 30));
        var station = report.cells().getFirst();
        assertThat(station.place()).isEqualTo("가상역");
        assertThat(station.metrics().minutes()).isEqualTo(120);
        assertThat(station.metrics().workers()).isEqualTo(2);
        assertThat(station.metrics().perHour()).isEqualTo(1);
        assertThat(station.metrics().perTenHours7()).isEqualTo(5);
        assertThat(report.details()).extracting(VenueActivityAnalysis.Detail::session).doesNotContain("internal-1", "internal-2");
        assertThat(report.details().stream().mapToLong(row -> row.metrics().findings()).sum()).isEqualTo(7);
        assertThat(report.details().stream().mapToLong(row -> row.metrics().minutes()).sum()).isEqualTo(150);
    }

    @Test
    void splitsOvernightMinsAndUsesHourBucketButKeepsPreciseMinutes() {
        var activities = List.of(activity(FIRST, "11", "가상활동자", "23:40", "01:10", "가상역", "1B", null));
        var findings = List.of(
                new Finding(DAY.plusDays(1), LocalTime.of(1, 0), "R1", "D1", "가상역", "노방", null, null, "11", "가상활동자", "1"),
                new Finding(DAY.plusDays(1), LocalTime.of(1, 10), "R1", "D1", "가상역", "노방", null, null, "11", "가상활동자", "1"),
                new Finding(DAY, LocalTime.of(23, 0), "R1", "D1", "가상역", "노방", null, null, "11", "가상활동자", "1"));
        var friday = report(new Rows(findings, activities), new Filter(DAY.plusDays(1), DAY.plusDays(2), null, null, false), 5,
                List.of());
        assertThat(friday.totals().minutes()).isEqualTo(70);
        assertThat(friday.totals().matched()).isEqualTo(1);
        assertThat(friday.totals().unmatched()).isEqualTo(1);
        assertThat(friday.cells()).extracting(VenueActivityAnalysis.Cell::hour).containsExactly(0, 1);
        var thursday = report(new Rows(findings, activities), new Filter(DAY, DAY, null, null, false), 4, List.of());
        assertThat(thursday.totals().matched()).isEqualTo(1);
    }

    @Test
    void selectedDistrictDoesNotHideKnownWorkerConflictsAndDuplicateNamesStayUnlinked() {
        var activities = List.of(
                activity(FIRST, "11", "두명", "13:00", "14:00", "가상역", "1B", null),
                activity(SECOND, "11", "두명", "13:30", "14:00", "가상역", "1B", null));
        var findings = List.of(finding(FIRST, null, "두명", "13:10", "가상역", "1B", null),
                finding(FIRST, "11", "두명", "13:40", "가상역", "1B", null),
                finding(FIRST, "11", "두명", "13:15", "가상역", "2B", null));
        var selection = new Filter(DAY, DAY, FIRST.regionCode(), FIRST.districtCode(), false);
        var result = report(new Rows(findings, activities), selection, null, List.of(new Member("12", "두명", "R1", "D1")));
        assertThat(result.totals().matched()).isZero();
        assertThat(result.totals().minutes()).isEqualTo(30);
        assertThat(result.quality().conflictMinutes()).isEqualTo(30);
        assertThat(result.details()).extracting(VenueActivityAnalysis.Detail::district).containsOnly("가상지역 / 가상구역 1");
    }

    @Test
    void serializesFlatMetricFieldsWithoutIdentityValues() {
        var rows = new Rows(List.of(), List.of(activity(FIRST, "11", "가상활동자", "13:00", "14:00", "가상역", "1B", null)));
        var cell = report(rows, new Filter(DAY, DAY, null, null, false), null, List.of()).cells().getFirst();
        var json = new ObjectMapper().valueToTree(cell);
        assertThat(json.get("minutes").longValue()).isEqualTo(60);
        assertThat(json.get("perHour").doubleValue()).isZero();
        assertThat(json.has("metrics")).isFalse();
        assertThat(json.toString()).doesNotContain("가상활동자", "workerId", "sessionKey");
    }

    private static VenueActivityAnalysis.Result report(Rows rows, Filter filter, Integer weekday, List<Member> members) {
        var districts = new LinkedHashMap<DistrictKey, String>();
        districts.put(SECOND, "별도지역 / 가상구역 1");
        districts.put(FIRST, "가상지역 / 가상구역 1");
        return VenueActivityAnalysis.summarize(rows, filter, DAY.plusDays(15), weekday, districts, CODES, members);
    }

    private static Activity activity(DistrictKey district, String id, String name, String start, String end, String place,
            String className, String session) {
        return new Activity(DAY, time(start), time(end), district.regionCode(), district.districtCode(), id, null, name, null,
                place, null, "노방", false, className, session);
    }

    private static Finding finding(DistrictKey district, String id, String name, String clock, String place, String className,
            LocalDate manpik) {
        return new Finding(DAY, time(clock), district.regionCode(), district.districtCode(), place, "노방", manpik, null,
                id, name, className);
    }

    private static LocalTime time(String value) {
        return value == null ? null : LocalTime.parse(value);
    }
}
