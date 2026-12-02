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

    @Test void inspectsRenamedSubsetAndPreservesRawDateForDesktopDistrictIdentity() throws Exception {
        byte[] source=DailySheets.write(new DailySheets.Data(day,List.of(new DailySheets.Entry("업데이트",2,"3지역","1구역",
                Map.of("대상자","가상대상","인도자","가상활동","단계","만픽","찾B","2026-01-02","만픽","2026-11-03")))),false);
        assertThat(DailySheets.inspect(source,"이름변경.xlsx").date()).isEqualTo(day.toString());
        byte[] subset;
        try(var wb=new XSSFWorkbook(new ByteArrayInputStream(source));var out=new ByteArrayOutputStream()) {
            wb.removeSheetAt(wb.getSheetIndex("활동자"));wb.removeSheetAt(wb.getSheetIndex("찾기"));
            var updates=wb.getSheet("업데이트").getRow(1);
            updates.getCell(DailySheets.UPDATES.indexOf("찾B")).setCellValue("2026/1/2");
            updates.getCell(DailySheets.UPDATES.indexOf("만픽")).setCellValue("2026.11.3");
            var meta=Map.of("format",DailySheets.FORMAT,"updateDistricts",Map.of(DailySheets.identity("가상대상","가상활동","2026/1/2"),"1구역"));
            wb.getProperties().getCoreProperties().setDescription(new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(meta));
            wb.write(out);subset=out.toByteArray();
        }
        var info=DailySheets.inspect(subset,"수정본.xlsx");
        assertThat(info.date()).isEmpty();assertThat(info.monthDay()).isEqualTo("11-29");
        assertThat(info.sheets()).containsExactly("업데이트");
        assertThat(DailySheets.inspect(subset,"일보분석-2026-11-29 (2).xlsx").date()).isEqualTo(day.toString());
        var loaded=DailySheets.read(subset,day,Set.of("업데이트"),"","수정본.xlsx").rows().getFirst();
        assertThat(loaded.district()).isEqualTo("1구역");assertThat(loaded.get("찾B")).isEqualTo("2026-01-02");
        assertThat(loaded.get("만픽")).isEqualTo("2026-11-03");
        assertThatThrownBy(()->DailySheets.read(subset,day.minusDays(1),Set.of("업데이트"),"")).hasMessageContaining("날짜");
        assertThatThrownBy(()->DailySheets.read(subset,day,Set.of("업데이트"),"","일보분석-2025-11-29.xlsx")).hasMessageContaining("날짜");
    }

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

    @Test void roundTripsUnreportedRosterAndDropReasonWithDesktopCellTypes() throws Exception {
        var unreported=new DailySheets.Entry("활동자",2,"3지역","2구역",Map.of("부","3지역","구역","2구역","반","3","이름","가상미보고","활동여부","4"));
        var update=new DailySheets.Entry("업데이트",2,"3지역","1구역",Map.of("단계","찾A","대상자","가상대상","인도자","가상인도",
                "찾기시간","18:30","나이","25","연락처","끝 네 자리 3456","탈락사유","이사 / 연락 중단","탈락",day.toString()));
        var data=new DailySheets.Data(day,List.of(unreported,update),List.of(),Set.of("1구역"));
        byte[] bytes=DailySheets.write(data,false);
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(bytes))){
            assertThat(book.getSheet("활동자").getRow(1).getCell(2).getNumericCellValue()).isEqualTo(3);
            var cells=book.getSheet("업데이트").getRow(1);
            assertThat(cells.getCell(6).getNumericCellValue()).isEqualTo(25);
            assertThat(cells.getCell(10).getNumericCellValue()).isEqualTo(18.5);
        }
        var read=DailySheets.read(bytes,day,Set.of("활동자","업데이트"),"");
        assertThat(read.rows()).hasSize(2);
        assertThat(read.activityDistricts()).containsExactly("1구역");
        assertThat(DailySheets.reportedData(read).rows()).extracting(DailySheets.Entry::sheet).containsExactly("업데이트");
        var values=read.rows().getLast().values();
        assertThat(values).containsEntry("탈락사유","이사 / 연락 중단").containsEntry("연락처","끝 네 자리 3456").containsEntry("찾기시간","18:30");
        assertThat(DailySheets.phone(values.get("연락처"))).isEmpty();
    }
    @Test void findingPhoneIsBlankForDesktopWithOnlyLastFourInNote() throws Exception {
        var finding=new DailySheets.Entry("찾기",2,"3지역","1구역",Map.of("대상자","가상신규","인도자","가상인도",
                "찾B","2026-11-29","  구역","1구역","연락처","010-0000-7890","단계","찾B"));
        byte[] bytes=DailySheets.write(new DailySheets.Data(day,List.of(finding)),false);
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(bytes))){
            var phone=book.getSheet("찾기").getRow(1).getCell(7);
            assertThat(phone.getCellType()).isEqualTo(org.apache.poi.ss.usermodel.CellType.BLANK);
            assertThat(phone.getCellComment().getString().getString()).isEqualTo("끝 네 자리 7890");
        }
        var parsed=DailySheets.read(bytes,day,Set.of("찾기"),"").rows().getFirst();
        assertThat(parsed.get("연락처")).isEqualTo("끝 네 자리 7890");
        assertThat(parsed.explicitPhone()).isNull();
        assertThat(DailySheets.phone(parsed.get("연락처"))).isEmpty();
    }
}
