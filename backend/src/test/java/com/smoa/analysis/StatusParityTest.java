package com.smoa.analysis;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

import com.smoa.analysis.AnalysisData.*;
import com.smoa.permission.DistrictKey;
import com.smoa.records.RecordRepository.CodeItem;

class StatusParityTest {
    private static final LocalDate DAY = LocalDate.of(2026, 11, 2);
    private static final Filter FILTER = new Filter(DAY, DAY, "R", "D", true);
    private static final Map<String,List<CodeItem>> CODES = Map.of(
            "PS03", List.of(new CodeItem("FT", "전일자", 1, true)),
            "PS02", List.of(new CodeItem("C", "1반", 1, true)));
    private static final List<Member> MEMBERS = List.of(
            new Member("a", "시험주관", "R", "D", "FT", "C"), new Member("b", "시험활동", "R", "D", null, "C"),
            new Member("c", "다른지역", "R2", "D", "FT", "C"));
    private static Activity activity(String id, String name, String region, String start, String end, boolean manager, String session) {
        return new Activity(DAY, LocalTime.parse(start), LocalTime.parse(end), region, "D", id, null, name,
                null, "기록장소", "", "노방", manager, "C", session);
    }
    private static Finding finding(String id, String name, String time, String region) {
        return new Finding(DAY, LocalTime.parse(time), region, "D", "기록장소", "노방", DAY.plusDays(7), null, id, name, "C",
                null, 23, "FM", "서울시 성동구 가상 상세주소");
    }

    @Test void venueCreditRequiresFinderAttendanceAndCountsOnlyOneSession() {
        var rows = new Rows(List.of(finding(null,"시험활동","11:15","R"), finding("b","시험활동","11:35","R"),
                finding("c","다른지역","11:35","R2"), finding("b","시험활동","12:15","R")), List.of(
                activity("a","시험주관","R","11:00","12:30",true,"one"),
                activity("b","시험활동","R","11:00","12:00",false,"one"),
                activity("a","시험주관","R","11:30","12:00",true,"two"),
                activity("b","시험활동","R","11:30","12:00",false,"two"),
                activity("c","다른지역","R2","11:00","12:00",true,"other")));
        var report = FindingAnalysis.summarize(FILTER, rows, Map.of(), "FT", MEMBERS, CODES);
        var scores = report.venueScores();
        assertThat(report.total()).isEqualTo(3);
        assertThat(scores.assigned()).isOne();
        assertThat(scores.ambiguous()).isOne();
        assertThat(scores.unmatched()).isOne();
        assertThat(scores.rows()).singleElement().satisfies(s -> {
            assertThat(s.sessions()).isEqualTo(2);
            assertThat(s.perSession()).isEqualTo(.5);
            assertThat(s.name()).isEqualTo("시험주관");
        });
        assertThat(report.hours().get(11).workers()).isEqualTo(2);
        assertThat(report.hours().get(11).minutes()).isEqualTo(120);
        assertThat(report.jobLabels()).containsEntry("FT", "전일자");
    }

    @Test void groupCountsUseScopedRosterAndKeepWeekdayLocalToVenueTab() {
        var rows = new Rows(List.of(finding("b","시험활동","11:20","R"), finding("c","다른지역","11:20","R2")),
                List.of(activity("b","시험활동","R","11:00","12:00",false,"s")));
        var districts = new LinkedHashMap<DistrictKey,String>();
        districts.put(new DistrictKey("R","D"), "가상 1구역");
        districts.put(new DistrictKey("R2","D"), "다른 1구역");
        var result = DiagnosticsAnalysis.summarize(DiagnosticsAnalysis.periods(DAY, DAY.plusMonths(1), false),
                rows, FILTER, DAY.plusMonths(1), districts, 0, CODES, MEMBERS);
        assertThat(result.activity().totals().findings()).isZero();
        assertThat(result.staffing().classes()).singleElement().satisfies(c -> {
            assertThat(c.label()).isEqualTo("1반");
            assertThat(c.roster()).isEqualTo(2);
            assertThat(c.participants()).isOne();
            assertThat(c.minutes()).isEqualTo(60);
            assertThat(c.reached()).isOne();
        });
        var demo = result.demographics();
        assertThat(demo.total()).isOne();
        assertThat(demo.residence().rows().getFirst().label()).isEqualTo("서울 성동구");
        assertThat(demo.age().rows().getFirst().label()).isEqualTo("20대");
        assertThat(demo.gender().rows().getFirst().label()).isEqualTo("여");
        assertThat(result.groupCohorts().getFirst().district()).isEqualTo("가상 1구역");
        assertThat(DiagnosticDemographics.area("중구 상세주소")).isEqualTo("확인 필요");
        assertThat(DiagnosticStaffing.correlation(List.of(1L, 1L, 3L, 4L), List.of(4L,4L,2L,1L))).isEqualTo(-1);
        assertThat(DiagnosticStaffing.correlation(List.of(1L,1L), List.of(1L,2L))).isNull();
    }

    @Test void configuredOrganizerJobsRemainSelectableAndHistoricalLabelsMatchCodes() {
        var jobs = Map.of("PS03", List.of(new CodeItem("FT", "전일자", 1, true),
                new CodeItem("PT", "반일자", 2, true)));
        var manager = new Activity(DAY, LocalTime.of(11, 0), LocalTime.of(12, 0), "R", "D", "a", null,
                "시험주관", "전일자", "기록장소", "", "노방", true, "C", "one");
        var rows = new Rows(List.of(finding("b", "시험활동", "11:15", "R")),
                List.of(manager, activity("b", "시험활동", "R", "11:00", "12:00", false, "one")));
        var filtered = FindingAnalysis.summarize(FILTER, rows, Map.of(), "FT", MEMBERS, jobs);
        assertThat(filtered.jobCodes()).containsExactly("FT", "PT");
        assertThat(filtered.jobLabels()).containsEntry("PT", "반일자");
        assertThat(filtered.selectedLinked()).isOne();
        assertThat(filtered.venueScores().rows()).singleElement()
                .satisfies(score -> assertThat(score.jobCode()).isEqualTo("FT"));
        var noMatches = FindingAnalysis.summarize(FILTER, rows, Map.of(), "PT", MEMBERS, jobs);
        assertThat(noMatches.selectedLinked()).isZero();
        assertThat(noMatches.venueScores().rows()).isEmpty();
    }
}
