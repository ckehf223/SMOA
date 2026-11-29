package com.smoa.imports;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayInputStream;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;

class ActivityNoticeWorkbookTest {
    @Test
    void 공지_변환_양식은_회차를_숨기고_야간_시간과_공란을_재독한다() throws Exception {
        var day = LocalDate.of(2026, 11, 29);
        var session = "AP-" + "ab".repeat(16);
        var events = List.of(
                Map.of("날짜", day.toString(), "활동자", "가상활동자 · 1구역", "활동장소", "광장",
                        "시작시간", "23:30", "종료시간", "01:00", "활동종류", "적극적 활동", "활동메모", "주관자", "회차ID", session),
                Map.of("날짜", day.toString(), "활동자", "가상추가", "활동장소", "역", "활동종류", "개별"));
        var source = new DailySheets.Data(day, events.stream().map(values ->
                new DailySheets.Entry("활동기록", 2, "검증 지역", "1구역", values)).toList());
        var bytes = DailySheets.write(source, true);
        try (var book = new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
            assertThat(book.getNumberOfSheets()).isEqualTo(1);
            var sheet = book.getSheet("활동기록");
            assertThat(sheet.isColumnHidden(7)).isTrue();
            assertThat(sheet.getCTWorksheet().getAutoFilter().getRef()).isEqualTo("A1:H3");
            assertThat(sheet.getPaneInformation().isFreezePane()).isTrue();
            assertThat(sheet.getRow(1).getCell(7).getStringCellValue()).isEqualTo(session);
            assertThat(sheet.getRow(1).getCell(0).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(day);
        }
        var back = DailySheets.read(bytes, day, Set.of("활동기록"), "");
        assertThat(back.rows()).hasSize(2);
        assertThat(back.rows().get(0).values()).containsAllEntriesOf(events.get(0));
        assertThat(back.rows().get(1).get("시작시간")).isEmpty();
        assertThat(back.rows().get(1).get("종료시간")).isEmpty();
    }
}
