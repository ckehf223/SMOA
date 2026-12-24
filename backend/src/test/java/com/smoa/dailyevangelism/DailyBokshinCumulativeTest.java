package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import com.smoa.dailyevangelism.DailyEvangelismData.*;

class DailyBokshinCumulativeTest {
    private static final LocalDate FIRST=LocalDate.of(2026,12,1),DAY=FIRST.plusDays(10);
    private static final DistrictOption DISTRICT=new DistrictOption("R1","D1","가상구역","가상지역");
    private static Change event(LocalDate day,String action,String from,String to) {
        return new Change(day,"1","가상 대상",action,from,to,null,"가상 인도자","1반",FIRST.minusDays(3),"개척","노방");
    }
    private static DailyEvangelismWorkbook.Input group(Change event,Map<String,String> detail) {
        return new DailyEvangelismWorkbook.Input(DISTRICT,List.of(),List.of(event),detail.isEmpty()?Map.of():Map.of(event,detail));
    }
    private static Cell dateCell(XSSFWorkbook book) {
        var sheet=book.getSheet("교사DB");
        for(var cell:sheet.getRow(0)) if(List.of("복음방","복신").contains(cell.toString()))
            return sheet.getRow(1).getCell(cell.getColumnIndex(),Row.MissingCellPolicy.CREATE_NULL_AS_BLANK);
        throw new AssertionError("복신 날짜 열 없음");
    }
    private static byte[] base(String stage)throws Exception {
        return DailyEvangelismWorkbook.create(List.of(group(event(FIRST,"NEW",null,stage),Map.of())));
    }
    private static byte[] apply(byte[] base,Change event,Map<String,String> detail)throws Exception {
        return DailyEvangelismWorkbook.apply(new ByteArrayInputStream(base),"",List.of(group(event,detail)));
    }
    @Test void movementsInBothDirectionsKeepTheFirstDateIncludingAuthoritativeDetailsAndReplays()throws Exception {
        for(String from:List.of("BB","BA")) for(String action:List.of("STAGE","DETAIL")) {
            var movement=event(DAY,action,from,from.equals("BB")?"BA":"BB");
            var details=Map.of("_stageDates","v1","_stageRollback","true","복음방",DAY.toString());
            byte[] updated=apply(base(from),movement,details);
            for(byte[] bytes:List.of(updated,apply(updated,movement,details))) {
                try(var book=new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
                    assertThat(dateCell(book).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(FIRST);
                    assertThat(book.getSheet("교사DB").getLastRowNum()).isOne();
                }
            }
        }
    }
    @Test void outOfOrderWorkbookUsesCForTheFirstDateAndAForTheLatestStage()throws Exception {
        var rows=List.of("복A","복B","복C").stream().map(stage ->
                new com.smoa.imports.DailySheets.Entry("업데이트",2,"가상지역","가상구역",
                        Map.of("대상자","가상 대상","인도자","가상 인도자","단계",stage,
                            "복신",("복C".equals(stage)?FIRST:DAY).toString(),"찾B",FIRST.minusDays(3).toString()))).toList();
        var input=new DailyEvangelismWorkbook.Input(DISTRICT,List.of(),new com.smoa.imports.DailySheets.Data(DAY,rows),true);
        var result=DailyEvangelismWorkbook.create(List.of(input));
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(result))) {
            assertThat(dateCell(book).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(FIRST);
            var sheet=book.getSheet("교사DB");
            assertThat(sheet.getLastRowNum()).isOne();
            assertThat(currentStage(sheet)).isEqualTo("복A");
        }
    }
    private static String currentStage(org.apache.poi.ss.usermodel.Sheet sheet) {
        for(var cell:sheet.getRow(0)) if("현재단계".equals(cell.toString()))
            return sheet.getRow(1).getCell(cell.getColumnIndex()).toString();
        throw new AssertionError("현재단계 열 없음");
    }
    @Test void convertedCThenBRetainsFirstDateAndReplayingCOmitsRegression()throws Exception {
        for(boolean clean:List.of(false,true)) {
            byte[] result=base("BC");
            for(String next:List.of("복B","복C","복음방")) {
                var entry=new com.smoa.imports.DailySheets.Entry("업데이트",2,"가상지역","가상구역",
                        Map.of("대상자","가상 대상","인도자","가상 인도자","단계",next,"복신",DAY.toString(),
                            "찾B",FIRST.minusDays(3).toString()));
                var input=new DailyEvangelismWorkbook.Input(DISTRICT,List.of(),new com.smoa.imports.DailySheets.Data(DAY,List.of(entry)),clean);
                result=DailyEvangelismWorkbook.apply(new ByteArrayInputStream(result),"",List.of(input));
                try(var book=new XSSFWorkbook(new ByteArrayInputStream(result))) {
                    assertThat(dateCell(book).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(FIRST);
                    var sheet=book.getSheet("교사DB");
                    assertThat(currentStage(sheet)).isEqualTo("복B");
                    assertThat(sheet.getLastRowNum()).isOne();
                    assertThat(book.getSheet("SMOA 반영 확인")).isNull();
                }
            }
        }
    }
    @Test void internalMovementNeverInventsAnArrivalDateForABlankCell()throws Exception {
        byte[] empty;
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(base("BB")));var out=new ByteArrayOutputStream()) {
            dateCell(book).setBlank();book.write(out);empty=out.toByteArray();
        }
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(apply(empty,event(DAY,"STAGE","BB","BA"),Map.of())))) {
            assertThat(dateCell(book).getCellType()).isEqualTo(CellType.BLANK);
        }
    }
    @Test void internalMovementKeepsAnExistingFormulaAndCanFillAKnownFirstDate()throws Exception {
        for(boolean formula:List.of(true,false)) {
            byte[] existing;
            try(var book=new XSSFWorkbook(new ByteArrayInputStream(base("BB")));var out=new ByteArrayOutputStream()) {
                if(formula)dateCell(book).setCellFormula("DATE(2026,12,1)");else dateCell(book).setBlank();
                book.write(out);existing=out.toByteArray();
            }
            var fields=Map.of("_stageDates","v1","복음방",FIRST.toString());
            try(var book=new XSSFWorkbook(new ByteArrayInputStream(apply(existing,event(DAY,"STAGE","BB","BA"),fields)))) {
                if(formula)assertThat(dateCell(book).getCellFormula()).isEqualTo("DATE(2026,12,1)");
                else assertThat(dateCell(book).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(FIRST);
            }
        }
    }
    @Test void theFirstArrivalFromAnotherGroupStillWritesTheBokshinDate()throws Exception {
        var firstArrival=event(DAY,"STAGE","YD","BB");
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(apply(base("YD"),firstArrival,Map.of())))) {
            assertThat(dateCell(book).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(DAY);
        }
    }

    @Test void textAndCleanWorkbookUploadsAlsoKeepTheFirstBokshinDate()throws Exception {
        for(boolean clean:List.of(false,true)) for(String next:List.of("복A","복B")) {
            var entry=new com.smoa.imports.DailySheets.Entry("업데이트",2,"가상지역","가상구역",
                    Map.of("대상자","가상 대상","인도자","가상 인도자","단계",next,"복신",DAY.toString(),
                            "찾B",FIRST.minusDays(3).toString()));
            var input=new DailyEvangelismWorkbook.Input(DISTRICT,List.of(),new com.smoa.imports.DailySheets.Data(DAY,List.of(entry)),clean);
            byte[] result=DailyEvangelismWorkbook.apply(new ByteArrayInputStream(base(next.equals("복A")?"BB":"BA")),"",List.of(input));
            try(var book=new XSSFWorkbook(new ByteArrayInputStream(result))) {
                assertThat(dateCell(book).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(FIRST);
                assertThat(book.getSheet("SMOA 반영 확인")).isNull();
            }
        }
    }
}
