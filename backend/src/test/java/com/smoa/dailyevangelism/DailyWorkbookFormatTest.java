package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import com.smoa.dailyevangelism.DailyEvangelismData.*;

class DailyWorkbookFormatTest {
    private static final LocalDate DAY=LocalDate.of(2026,12,14);
    private static final DistrictOption DISTRICT=new DistrictOption("R1","D1","가상구역","가상지역");
    private static Change event(String id,String stage,String className) {
        return new Change(DAY,id,"가상대상"+id,"NEW",null,stage,null,"가상인도자",className,DAY,"개척","노방");
    }
    private static Cell cell(Sheet sheet,int row,String label) {
        for(Cell header:sheet.getRow(0))if(label.equals(header.toString()))
            return sheet.getRow(row).getCell(header.getColumnIndex(),Row.MissingCellPolicy.CREATE_NULL_AS_BLANK);
        throw new AssertionError(label);
    }
    private static XSSFWorkbook open(byte[] bytes)throws Exception {return new XSSFWorkbook(new ByteArrayInputStream(bytes));}

    @Test void dailyExportWritesHyphenatedTextPhonesWholeHoursAndNumericClassesAcrossSheets()throws Exception {
        var finding=event("1","CA","1반");var teacher=event("2","HB","2반");
        var input=new DailyEvangelismWorkbook.Input(DISTRICT,List.of(new RecordedActivity(DAY,101,"가상활동자","3반",1)),
                List.of(finding,teacher),Map.of(finding,Map.of("연락처","01012341234","찾기시간","13:41"),
                        teacher,Map.of("연락처","+82 10-1234-5678","찾기시간","0905","상담사","가상교사","교사반","3반")));
        try(var book=open(DailyEvangelismWorkbook.create(List.of(input)))) {
            var sheet=book.getSheet("찾기DB");
            assertThat(cell(sheet,1,"연락처").getCellType()).isEqualTo(CellType.STRING);
            assertThat(cell(sheet,1,"연락처").getStringCellValue()).isEqualTo("010-1234-1234");
            assertThat(cell(sheet,1,"찾기시간").getCellType()).isEqualTo(CellType.NUMERIC);
            assertThat(cell(sheet,1,"찾기시간").getNumericCellValue()).isEqualTo(13);
            assertThat(cell(sheet,1,"반").getCellType()).isEqualTo(CellType.NUMERIC);
            assertThat(cell(sheet,1,"반").getNumericCellValue()).isEqualTo(1);
            var teachers=book.getSheet("교사DB");
            assertThat(cell(teachers,1,"연락처").getStringCellValue()).isEqualTo("010-1234-5678");
            assertThat(cell(teachers,1,"찾기시간").getCellType()).isEqualTo(CellType.NUMERIC);
            assertThat(cell(teachers,1,"찾기시간").getNumericCellValue()).isEqualTo(9);
            assertThat(cell(teachers,1,"인도자반").getNumericCellValue()).isEqualTo(2);
            assertThat(cell(teachers,1,"교사반").getNumericCellValue()).isEqualTo(3);
            assertThat(cell(book.getSheet("활동수"),1,"반").getNumericCellValue()).isEqualTo(3);
        }
    }

    @Test void repeatedApplyFillsMissingPhoneAndPreservesExistingManualValuesAndFormulas()throws Exception {
        var event=event("1","CA","1반");
        var input=new DailyEvangelismWorkbook.Input(DISTRICT,List.of(),List.of(event),Map.of(event,Map.of("연락처","01012341234","찾기시간","13:41")));
        byte[] base=DailyEvangelismWorkbook.create(List.of(input));
        try(var book=open(base);var out=new ByteArrayOutputStream()) {
            var sheet=book.getSheet("찾기DB");
            cell(sheet,1,"연락처").setBlank();cell(sheet,1,"찾기시간").setCellValue("수기 시간");
            cell(sheet,1,"반").setCellFormula("1+1");book.write(out);base=out.toByteArray();
        }
        byte[] result=DailyEvangelismWorkbook.apply(new ByteArrayInputStream(base),"",List.of(input));
        result=DailyEvangelismWorkbook.apply(new ByteArrayInputStream(result),"",List.of(input));
        try(var book=open(result)) {
            var sheet=book.getSheet("찾기DB");assertThat(sheet.getLastRowNum()).isOne();
            assertThat(cell(sheet,1,"연락처").getStringCellValue()).isEqualTo("010-1234-1234");
            assertThat(cell(sheet,1,"찾기시간").getStringCellValue()).isEqualTo("수기 시간");
            assertThat(cell(sheet,1,"반").getCellFormula()).isEqualTo("1+1");
        }
        try(var book=open(result);var out=new ByteArrayOutputStream()) {
            cell(book.getSheet("찾기DB"),1,"연락처").setCellValue("010-9999-9999");book.write(out);result=out.toByteArray();
        }
        try(var book=open(DailyEvangelismWorkbook.apply(new ByteArrayInputStream(result),"",List.of(input)))) {
            assertThat(cell(book.getSheet("찾기DB"),1,"연락처").getStringCellValue()).isEqualTo("010-9999-9999");
        }
    }

    @Test void wholeHourConversionHandlesMidnightAndLeavesMissingTimeBlank()throws Exception {
        for(String time:List.of("00:01","23:59","13시","13:41:08","0905","13","00","0","13시 41분","")) {
            var event=event("1","CB","1");
            var input=new DailyEvangelismWorkbook.Input(DISTRICT,List.of(),List.of(event),Map.of(event,Map.of("찾기시간",time)));
            try(var book=open(DailyEvangelismWorkbook.create(List.of(input)))) {
                Cell exported=cell(book.getSheet("찾기DB"),1,"찾기시간");
                if(time.isEmpty())assertThat(exported.getCellType()).isEqualTo(CellType.BLANK);
                else {
                    int expected=switch(time){case "00:01","00","0"->0;case "23:59"->23;case "0905"->9;default->13;};
                    assertThat(exported.getCellType()).isEqualTo(CellType.NUMERIC);
                    assertThat(exported.getNumericCellValue()).isEqualTo(expected);
                    assertThat(new DataFormatter().formatCellValue(exported)).isEqualTo(Integer.toString(expected));
                }
            }
        }
    }

    @Test void numericMidnightSurvivesReapplyAndIsPreservedAsAnExistingTime()throws Exception {
        var event=event("1","CB","1");
        var midnight=new DailyEvangelismWorkbook.Input(DISTRICT,List.of(),List.of(event),Map.of(event,Map.of("찾기시간","00:01")));
        byte[] result=DailyEvangelismWorkbook.create(List.of(midnight));
        result=DailyEvangelismWorkbook.apply(new ByteArrayInputStream(result),"",List.of(midnight));
        var later=new DailyEvangelismWorkbook.Input(DISTRICT,List.of(),List.of(event),Map.of(event,Map.of("찾기시간","13:41")));
        result=DailyEvangelismWorkbook.apply(new ByteArrayInputStream(result),"",List.of(later));
        try(var book=open(result)) {
            var sheet=book.getSheet("찾기DB");
            assertThat(sheet.getLastRowNum()).isOne();
            assertThat(cell(sheet,1,"찾기시간").getCellType()).isEqualTo(CellType.NUMERIC);
            assertThat(cell(sheet,1,"찾기시간").getNumericCellValue()).isZero();
        }
    }

    @Test void returnedTargetCarriesItsContactAndTimeInANewDailyExport()throws Exception {
        var returned=new Change(DAY,"3","가상복귀","RETURN","CB","CB",null,"가상인도자","2반",DAY.minusDays(2),"개척","노방");
        var input=new DailyEvangelismWorkbook.Input(DISTRICT,List.of(),List.of(returned),Map.of(returned,
                Map.of("연락처","01012341234","찾기시간","13:41")));
        try(var book=open(DailyEvangelismWorkbook.create(List.of(input)))) {
            assertThat(cell(book.getSheet("찾기DB"),1,"연락처").getStringCellValue()).isEqualTo("010-1234-1234");
            assertThat(cell(book.getSheet("찾기DB"),1,"찾기시간").getNumericCellValue()).isEqualTo(13);
        }
    }

    @Test void promotionFillsTheSameContactInFindingAndTeacherRows()throws Exception {
        var promoted=new Change(DAY,"4","가상상신","STAGE","CA","HB",null,"가상인도자","2반",DAY.minusDays(2),"개척","노방");
        var input=new DailyEvangelismWorkbook.Input(DISTRICT,List.of(),List.of(promoted),Map.of(promoted,Map.of("연락처","01012341234")));
        try(var book=open(DailyEvangelismWorkbook.create(List.of(input)))) {
            for(String sheet:List.of("찾기DB","교사DB"))
                assertThat(cell(book.getSheet(sheet),1,"연락처").getStringCellValue()).isEqualTo("010-1234-1234");
        }
    }
}
