package com.smoa.calling;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class CallingPatternsTest {
    @Test
    void callingSheetAgeFormatsIncludeCompactBirthdaysAndYearsWithoutInventingAmbiguousDates() {
        var day=LocalDate.parse("2026-12-04");
        for (var item:java.util.Map.of("2006.12.4","20","06.12.04","20","061204","20","2006/12/05","19",
                "2006.1205","19","만 19세","19","약 19세","19","2007","19","07년생","19","2007.","19").entrySet())
            assertThat(CallingPatterns.exactAge(item.getKey(),day)).as(item.getKey()).isEqualTo(item.getValue());
        for (var text:List.of("2006 12","19.12","2006.02.30","20060230","20대","20대 초반 예상"))
            assertThat(CallingPatterns.exactAge(text,day)).as(text).isNull();
    }
    @Test
    void ratesUseAllMatchedAttemptsAndKeepUnknownAgesAndTimesVisible() {
        var report = CallingPatterns.from(List.of(row("20060105", "2026-01-04", "2026-01-04", 9, "만픽"),
                row("2006-01-05", "2026-01-05", "2026-01-04", 9, "부재중"),
                row("19세", "2026-01-04", "2026-01-04", 9, "부재중"),
                row(null, "2026-01-05", null, null, "만픽")));
        assertThat(report.ageHours()).anySatisfy(b -> {
            assertThat(b.age()).isEqualTo("19"); assertThat(b.period()).isEqualTo(9);
            assertThat(b.count()).isEqualTo(2); assertThat(b.rate()).isEqualTo(50.0);
        });
        assertThat(report.ageWeekdays()).anyMatch(b -> b.age().equals("20") && b.period() == 1 && b.rate() == 0.0);
        assertThat(report.ageHours()).anyMatch(b -> b.age().equals("나이 미상") && b.period() == -1 && b.count() == 1);
        assertThat(report.sinceFinding().get(0).count()).isEqualTo(2);
        assertThat(report.sinceFinding().get(1).count()).isEqualTo(3);
        assertThat(report.sinceFinding().get(1).successes()).isEqualTo(1);
        assertThat(report.missingFindingDate()).isEqualTo(1);
        assertThat(report.missingAge()).isEqualTo(1);
        assertThat(report.weekdays()).hasSize(7).anyMatch(b -> b.count() == 0 && b.rate() == null);
    }

    @Test
    void exactAgesStaySeparateAndSortNumericallyWithAmbiguousBandsKeptUnknown() {
        var report = CallingPatterns.from(List.of(
                row("21살", "2026-12-03", null, 10, "만픽"),
                row("20", "2026-12-03", null, 10, "부재중"),
                row("19세", "2026-12-03", null, 10, "만픽"),
                row("9", "2026-12-03", null, 10, "부재중"),
                row("100", "2026-12-03", null, 10, "부재중"),
                row("20대", "2026-12-03", null, 10, "부재중"),
                row("20060230", "2026-12-03", null, 10, "부재중")));
        assertThat(report.ageHours()).extracting(CallingPatterns.Bucket::age)
                .containsExactly("9", "19", "20", "21", "100", "나이 미상");
        assertThat(report.ageWeekdays()).extracting(CallingPatterns.Bucket::age)
                .containsExactly("9", "19", "20", "21", "100", "나이 미상");
        assertThat(report.ageHours()).filteredOn(b -> b.age().equals("20"))
                .singleElement().satisfies(b -> { assertThat(b.count()).isEqualTo(1); assertThat(b.rate()).isZero(); });
        assertThat(report.missingAge()).isEqualTo(2);
    }

    private static CallingRecord row(String age, String date, String found, Integer hour, String result) {
        return new CallingRecord("1", 1, new CallingRecord.Subject("1", "가상", "1", null, null, null,
                found == null ? null : LocalDate.parse(found), false, null, null, age), LocalDate.parse(date),
                hour == null ? null : LocalTime.of(hour, 0), "테스트", new CallingRecord.Round(1,null),
                new CallingRecord.Outcome(result,null,null), "");
    }
}
