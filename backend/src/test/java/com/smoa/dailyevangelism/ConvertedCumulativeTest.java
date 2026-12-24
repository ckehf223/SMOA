package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import com.smoa.dailyevangelism.DailyEvangelismData.Change;
import com.smoa.dailyevangelism.DailyEvangelismData.DistrictOption;
import com.smoa.imports.DailySheets;
import com.smoa.imports.DailySheets.Entry;

class ConvertedCumulativeTest {
    private static final LocalDate DAY=LocalDate.of(2026,12,2);
    private static final DistrictOption DISTRICT=new DistrictOption("R","D","1구역","가상지역");
    private static final String REASON="학업 / 일정 변경";

    private Entry entry(String sheet, String name, String stage, Map<String,String> extra) {
        var fields=new java.util.HashMap<>(extra);
        fields.put("단계",stage);fields.put("대상자",name);fields.put("인도자","가상활동자");
        fields.put("지역",DISTRICT.regionName());fields.put("  구역",DISTRICT.name());
        return new Entry(sheet,2,DISTRICT.regionName(),DISTRICT.name(),Map.copyOf(fields));
    }
    private Entry drop(String name,String stage,String reason) {
        return entry("업데이트",name,stage,Map.of("탈락",DAY.toString(),"탈락사유",reason));
    }
    private List<DailyEvangelismWorkbook.Input> input(Entry... entries) {
        return List.of(new DailyEvangelismWorkbook.Input(DISTRICT,List.of(),new DailySheets.Data(DAY,List.of(entries)),false));
    }
    private Cell cell(Sheet sheet,int row,String heading) {
        for(Cell title:sheet.getRow(0)) if(title.getStringCellValue().equals(heading))
            return sheet.getRow(row).getCell(title.getColumnIndex(),Row.MissingCellPolicy.CREATE_NULL_AS_BLANK);
        throw new AssertionError(heading);
    }
    private byte[] write(XSSFWorkbook book) throws Exception {
        try(var out=new ByteArrayOutputStream()) {book.write(out);return out.toByteArray();}
    }
    private XSSFWorkbook open(byte[] bytes) throws Exception {return new XSSFWorkbook(new ByteArrayInputStream(bytes));}
    private byte[] merge(byte[] base,List<DailyEvangelismWorkbook.Input> inputs) throws Exception {
        return DailyEvangelismWorkbook.apply(new ByteArrayInputStream(base),"",inputs);
    }

    @Test void createsFromCleanedWorkbookAndRepairsLegacyDatesInBothTargetSheets() throws Exception {
        var report=new DailySheets.Data(DAY,List.of(drop("가상찾기","찾B",REASON),drop("가상교사","합A","근무 시간")));
        var clean=DailySheets.write(report,false);
        var loaded=DailySheets.read(clean,DAY,Set.of("업데이트"),"");
        var groups=List.of(new DailyEvangelismWorkbook.Input(DISTRICT,List.of(),loaded,true));
        byte[] legacy;
        try(var book=open(DailyEvangelismWorkbook.create(groups))) {
            assertThat(book.getNumberOfSheets()).isEqualTo(3);
            var finding=book.getSheet("찾기DB");var teacher=book.getSheet("교사DB");
            assertThat(cell(teacher,1,"인도자지역").getStringCellValue()).isEqualTo(DISTRICT.regionName());
            assertThat(cell(teacher,1,"인도자구역").getStringCellValue()).isEqualTo(DISTRICT.name());
            assertThat(cell(teacher,1,"인도자반").toString()).isEmpty();
            assertThat(cell(finding,1,"탈락사유").getStringCellValue()).isEqualTo(REASON);
            assertThat(cell(teacher,1,"탈락사유").getStringCellValue()).isEqualTo("근무 시간");
            assertThat(cell(finding,1,"탈락일").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(DAY);
            cell(finding,1,"탈락사유").setBlank();cell(teacher,1,"탈락사유").setBlank();
            book.createSheet("비고").createRow(0).createCell(0).setCellFormula("1+2");
            legacy=write(book);
        }
        try(var book=open(merge(merge(legacy,groups),groups))) {
            assertThat(book.getSheet("SMOA 반영 확인")).isNull();
            assertThat(cell(book.getSheet("찾기DB"),1,"탈락사유").getStringCellValue()).isEqualTo(REASON);
            assertThat(cell(book.getSheet("교사DB"),1,"탈락사유").getStringCellValue()).isEqualTo("근무 시간");
            assertThat(book.getSheet("찾기DB").getLastRowNum()).isOne();
            assertThat(book.getSheet("교사DB").getLastRowNum()).isOne();
            assertThat(book.getSheet("비고").getRow(0).getCell(0).getCellFormula()).isEqualTo("1+2");
        }
    }

    @Test void gospelCThenBThenAKeepsTheFirstSharedMilestoneInCumulativeWorkbook() throws Exception {
        var found=DAY.minusDays(4);
        var first=DAY.minusDays(2);
        var changes=List.of(new Change(first,"123","가상 복음방","NEW",null,"BC",null,"가상활동자","",found,"",""),
                new Change(first.plusDays(1),"123","가상 복음방","STAGE","BC","BB",null,"가상활동자","",found,"",""),
                new Change(DAY,"123","가상 복음방","STAGE","BB","BA",null,"가상활동자","",found,"",""));
        var groups=List.of(new DailyEvangelismWorkbook.Input(DISTRICT,List.of(),changes,Map.of()));
        try(var book=open(DailyEvangelismWorkbook.create(groups))) {
            var teacher=book.getSheet("교사DB");
            assertThat(cell(teacher,1,"현재단계").getStringCellValue()).isEqualTo("복A");
            assertThat(cell(teacher,1,"복음방").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(first);
            assertThat(teacher.getLastRowNum()).isOne();
        }
    }

    @Test void conflictingReasonsAndFormulaCellsArePreservedWithoutPartialDrop() throws Exception {
        var fresh=entry("찾기","가상보호","찾B",Map.of("찾B",DAY.toString()));
        var closing=input(drop("가상보호","찾B",REASON));
        byte[] base;
        try(var book=open(DailyEvangelismWorkbook.create(input(fresh)))) {
            cell(book.getSheet("찾기DB"),1,"탈락사유").setCellFormula("1+2");base=write(book);
        }
        try(var book=open(merge(base,closing))) {
            assertThat(cell(book.getSheet("찾기DB"),1,"탈락사유").getCellFormula()).isEqualTo("1+2");
            assertThat(cell(book.getSheet("찾기DB"),1,"탈락일").toString()).isBlank();
            assertThat(book.getSheet("SMOA 반영 확인").getLastRowNum()).isOne();
        }
        try(var book=open(DailyEvangelismWorkbook.create(closing))) {
            cell(book.getSheet("찾기DB"),1,"탈락사유").setCellValue("수기로 확정");base=write(book);
        }
        try(var book=open(merge(merge(base,closing),closing))) {
            assertThat(cell(book.getSheet("찾기DB"),1,"탈락사유").getStringCellValue()).isEqualTo("수기로 확정");
            assertThat(book.getSheet("SMOA 반영 확인").getLastRowNum()).isOne();
        }
        try(var book=open(merge(base,input(drop("가상보호","찾B",""))))) {
            assertThat(cell(book.getSheet("찾기DB"),1,"탈락사유").getStringCellValue()).isEqualTo("수기로 확정");
            assertThat(book.getSheet("SMOA 반영 확인")).isNull();
        }
    }

    @Test void appliesMilestonesBeforeDropAndKeepsThePromotionReasonInFindingOnly() throws Exception {
        var groups=input(drop("가상상신","합B",REASON),
                entry("업데이트","가상상신","합B",Map.of("합B",DAY.toString())),
                entry("찾기","가상상신","찾B",Map.of("찾B",DAY.minusDays(1).toString())));
        var initial=DailyEvangelismWorkbook.create(groups);
        try(var book=open(merge(initial,groups))) {
            assertThat(book.getSheet("SMOA 반영 확인")).isNull();
            assertThat(cell(book.getSheet("찾기DB"),1,"탈락사유").getStringCellValue()).isEqualTo("상신");
            assertThat(cell(book.getSheet("교사DB"),1,"탈락사유").getStringCellValue()).isEqualTo(REASON);
            assertThat(cell(book.getSheet("교사DB"),1,"찾B").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(DAY.minusDays(1));
        }
    }

    @Test void confirmedReportRepairsTargetAndHistoryWithoutDuplicatingTheEvent() throws Exception {
        Change drop=new Change(DAY,"123","가상확정","DROP","MP",null,REASON,"가상활동자","",null,"","");
        var groups=List.of(new DailyEvangelismWorkbook.Input(DISTRICT,List.of(),List.of(drop),Map.of()));
        byte[] legacy;
        try(var book=open(DailyEvangelismWorkbook.create(groups))) {
            cell(book.getSheet("찾기DB"),1,"탈락사유").setBlank();
            cell(book.getSheet("변경내역"),1,"탈락사유").setBlank();legacy=write(book);
        }
        try(var book=open(merge(merge(legacy,groups),groups))) {
            assertThat(cell(book.getSheet("찾기DB"),1,"탈락사유").getStringCellValue()).isEqualTo(REASON);
            assertThat(cell(book.getSheet("변경내역"),1,"탈락사유").getStringCellValue()).isEqualTo(REASON);
            assertThat(book.getSheet("변경내역").getLastRowNum()).isOne();
        }
    }

    @Test void uploadedPromotionUsesItsMilestoneAndDoesNotCloseTeacherAsDropped() throws Exception {
        var fresh=entry("찾기","가상교사","찾B",Map.of("찾B",DAY.minusDays(3).toString()));
        var marker=entry("업데이트","가상교사","합B",Map.of("탈락",DAY.toString(),"탈락사유","상신","합B",DAY.minusDays(1).toString()));
        var incomplete=drop("검토교사","합B","상신");
        var converted=new DailyEvangelismWorkbook.Input(DISTRICT,List.of(),new DailySheets.Data(DAY,List.of(fresh,marker,incomplete)),true);
        try(var book=open(DailyEvangelismWorkbook.create(List.of(converted)))) {
            assertThat(cell(book.getSheet("교사DB"),1,"합B").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(DAY.minusDays(1));
            assertThat(cell(book.getSheet("찾기DB"),1,"탈락일").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(DAY.minusDays(1));
            assertThat(cell(book.getSheet("찾기DB"),1,"탈락사유").getStringCellValue()).isEqualTo("상신");
            assertThat(cell(book.getSheet("교사DB"),1,"탈락일").toString()).isBlank();
            assertThat(book.getSheet("교사DB").getLastRowNum()).isOne();
            assertThat(book.getSheet("SMOA 반영 확인").getRow(1).getCell(0).getStringCellValue()).contains("상신할 단계");
        }
    }
}
