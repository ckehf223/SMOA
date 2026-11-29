package com.smoa.imports;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;

class DailySheetsTest {
    final LocalDate day=LocalDate.of(2026,11,29);

    @Test void fourSheetsMaskPhonesRecoverDistrictAndPreserveEventDate() throws Exception {
        var entries=List.of(new DailySheets.Entry("활동자",2,"3지역","1구역",
                        Map.of("부","3지역","구역","1구역","이름","예시활동","활동여부","1")),
                new DailySheets.Entry("업데이트",2,"3지역","1구역",Map.of("대상자","예시대상","인도자","예시활동","연락처","010-0000-1234",
                        "찾B","2026-11-22","단계","만픽","만픽","2026-11-29")));
        byte[] bytes=DailySheets.write(new DailySheets.Data(day,entries),false);
        try(var wb=new XSSFWorkbook(new ByteArrayInputStream(bytes))){
            assertThat(wb.getNumberOfSheets()).isEqualTo(4);
            assertThat(wb.getSheetName(3)).isEqualTo("활동자보고");
            assertThat(wb.getSheetAt(2).getRow(1).getCell(7).getStringCellValue()).endsWith("1234").doesNotContain("010-0000");
            assertThat(wb.getSheetAt(2).getRow(1).getCell(14).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(day);
        }
        var rows=DailySheets.read(bytes,day,Set.of("활동자","찾기","업데이트"),"").rows();
        assertThat(rows).hasSize(2);assertThat(rows.getLast().district()).isEqualTo("1구역");
        assertThat(rows.getLast().get("찾B")).isEqualTo("2026-11-22");
        assertThatThrownBy(()->DailySheets.read(bytes,day.minusDays(1),Set.of("활동자"),"")).hasMessageContaining("날짜");
    }
    @Test void rejectsFormulaCellsAndKeepsOvernightIntervalsAndSession() throws Exception {
        var data=new DailySheets.Data(day,List.of(new DailySheets.Entry("활동기록",2,"3지역","1구역",Map.of(
                "날짜",day.toString(),"활동자","가상활동자","시작시간","23:30","종료시간","01:00","활동메모","주관자","회차ID","AP-example"))));
        var bytes=DailySheets.write(data,true);
        var entry=DailySheets.read(bytes,day,Set.of("활동기록"),"1구역").rows().getFirst();
        assertThat(entry.get("회차ID")).isEqualTo("AP-example");assertThat(entry.get("종료시간")).isEqualTo("01:00");
        try(var wb=new XSSFWorkbook(new ByteArrayInputStream(bytes));var out=new ByteArrayOutputStream()){
            wb.getSheetAt(0).getRow(1).getCell(1).setCellFormula("1+1");wb.write(out);
            assertThatThrownBy(()->DailySheets.read(out.toByteArray(),day,Set.of("활동기록"),"")).hasMessageContaining("수식");
        }
    }
}
