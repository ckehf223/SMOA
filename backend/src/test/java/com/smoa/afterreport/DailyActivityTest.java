package com.smoa.afterreport;

import static org.assertj.core.api.Assertions.assertThat;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.Test;
import com.smoa.afterreport.AfterReportData.*;
import com.smoa.permission.DistrictKey;

class DailyActivityTest {
    private final LocalDate day = LocalDate.of(2026, 12, 21);

    private Row row(String name, String id, String slot, String comment, Integer... scores) {
        boolean host = scores.length == 0;
        var key = new ReportKey(day, slot, new DistrictKey("R1", "D1"), host ? Role.ORGANIZER : Role.PARTICIPANT);
        var payload = new Payload("장소", name,
                List.of(new TimeRange("09:00", "09:15"), new TimeRange("11:00", "11:10")),
                host ? 100 : 2, null, host ? 1L : null, null, null, host ? comment : null,
                host ? null : Arrays.asList(scores), host ? null : comment);
        return new Row(name, key, payload, "", id);
    }

    @Test void usesPersonalCountsDistinctPeopleOrderedHostsAndParticipantResponses() {
        var rows = List.of(row("셋", "33", "3타임", "없음"), row("둘", "22", "2타임", null),
                row("하나", "11", "1타임", "오늘 좋았어요"), row("기타", "44", "그 외", " - "),
                row("하나", null, "4타임", "다른 의견", 2, 3, 1, 2),
                row("둘", "22", "1타임", "", 3, 3, 2, null),
                row("셋", "55", "1타임", "좋아요", 3, 2, 1, 3));
        var result = DailyActivity.summarize(day, rows, DailyActivity.DEFAULT_COMMENT_LIMIT);
        assertThat(result.people()).isEqualTo(5);
        assertThat(result.text()).startsWith("[ 26.12.21(월) 활동자 종합 현황]")
                .contains("참여 인원: 5명", "주관자: 하나, 둘, 셋\n", "총 활동 시간: 2시간 55분", "총 찾기 건수: 10건",
                        "뛰었는가? 2.67점", "활동했는가? 2.67점", "독려했는가? 1.33점", "도달했는가? 2.5점",
                        "[셋] 좋아요").containsOnlyOnce("[하나]").doesNotContain("[기타]", "[둘]", "없음");
    }

    @Test void limitControlsSampleWithOneLinePerPerson() {
        var rows = new ArrayList<Row>();
        for (int i = 0; i < 12; i++) rows.add(row("가상" + i, "" + i, "1타임", "의견" + i, 1, 1, 1, 1));
        for (int limit : List.of(1, 3, 7, 20)) {
            String text = DailyActivity.summarize(day, rows, limit).text();
            assertThat(text).contains("랜덤 사후\n[가상").doesNotContain("랜덤 사후\n\n");
            String sample = text.substring(text.indexOf("랜덤 사후\n") + "랜덤 사후\n".length());
            assertThat(sample.split("\n", -1)).hasSize(Math.min(limit, 12))
                    .allSatisfy(line -> assertThat(line).startsWith("[가상"));
        }
        assertThat(DailyActivity.summarize(day, rows, 0).text()).doesNotContain("랜덤 사후").contains("참여 인원: 12명");
        for (int i = 12; i < 600; i++) rows.add(row("가상" + i, "" + i, "2타임", "😀".repeat(40)));
        assertThat(DailyActivity.summarize(day, rows, 600).text()).hasSizeLessThanOrEqualTo(4096);
    }

    @Test void dailySampleIsStableUniqueFitsTelegramAndSkipsOtherDates() {
        var rows = new ArrayList<Row>();
        for (int i = 0; i < 10; i++) {
            rows.add(row("가상" + i, "" + i, "1타임", "😀".repeat(740), 2, 2, 2, 2));
            rows.add(row("가상" + i, "" + i, "2타임", "두 번째\n의견"));
        }
        var result = DailyActivity.summarize(day, rows, DailyActivity.DEFAULT_COMMENT_LIMIT);
        assertThat(result.text()).hasSizeLessThanOrEqualTo(4096);
        assertThat(result.text().lines().filter(line -> line.startsWith("[가상")).map(line -> line.substring(0, 5)).toList())
                .hasSize(5).doesNotHaveDuplicates();
        assertThat(result).isEqualTo(DailyActivity.summarize(day, rows, DailyActivity.DEFAULT_COMMENT_LIMIT));
        var empty = DailyActivity.summarize(day.plusDays(1), rows, DailyActivity.DEFAULT_COMMENT_LIMIT);
        assertThat(empty.people()).isZero();
        assertThat(empty.text()).contains("응답 없음", "랜덤 사후\n없음").doesNotContain("[가상");
    }
}
