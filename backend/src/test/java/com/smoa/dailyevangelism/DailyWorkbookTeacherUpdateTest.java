package com.smoa.dailyevangelism;
import static org.assertj.core.api.Assertions.*;
import java.io.*;import java.time.*;import java.util.*;
import org.junit.jupiter.api.Test;import org.apache.poi.xssf.usermodel.XSSFWorkbook;import org.apache.poi.ss.usermodel.*;
import com.smoa.dailyevangelism.DailyEvangelismData.*;
class DailyWorkbookTeacherUpdateTest {
    static final LocalDate DAY=LocalDate.of(2026,12,5);static final DistrictOption D=new DistrictOption("R","D","1구역","가상지역");
    Change change(String action,String from,String to){return new Change(DAY,"1","가상대상",action,from,to,null,"가상인도자","1",DAY.minusDays(20),"개척","노방");}
    Cell cell(Sheet s,int row,String name){for(Cell c:s.getRow(0))if(c.getStringCellValue().equals(name))return s.getRow(row).getCell(c.getColumnIndex(),Row.MissingCellPolicy.CREATE_NULL_AS_BLANK);throw new AssertionError(name);}
    byte[] original()throws Exception{return DailyEvangelismWorkbook.create(D,List.of(),List.of(change("STAGE","HB","HA")),Map.of());}
    byte[] apply(byte[] bytes,Change c,Map<String,String> details)throws Exception{return DailyEvangelismWorkbook.apply(new ByteArrayInputStream(bytes),"",List.of(new DailyEvangelismWorkbook.Input(D,List.of(),List.of(c),Map.of(c,details))));}
    @Test void sameStageDateCorrectionUpdatesExistingTeacherRowAndIsIdempotent()throws Exception{
        byte[] base;try(var b=new XSSFWorkbook(new ByteArrayInputStream(original()));var out=new ByteArrayOutputStream()){cell(b.getSheet("교사DB"),1,"합A").setCellValue(DAY.minusDays(1));b.write(out);base=out.toByteArray();}
        var c=change("STAGE","HB","HA");byte[] result=apply(apply(base,c,Map.of()),c,Map.of());try(var b=new XSSFWorkbook(new ByteArrayInputStream(result))){var s=b.getSheet("교사DB");assertThat(s.getLastRowNum()).isEqualTo(1);assertThat(cell(s,1,"합A").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(DAY);assertThat(cell(s,1,"현재단계").getStringCellValue()).isEqualTo("합A");}
    }
    @Test void authoritativeDetailSnapshotRepairsDatesAndClearsRemovedValues()throws Exception{
        var c=change("DETAIL",null,"HA");var meta=Map.of("_stageDates","v1","합A",DAY.minusDays(1).toString(),"합B",DAY.minusDays(2).toString(),"영따","","상담사","");
        try(var b=new XSSFWorkbook(new ByteArrayInputStream(apply(original(),c,meta)))){var s=b.getSheet("교사DB");assertThat(s.getLastRowNum()).isEqualTo(1);assertThat(cell(s,1,"합A").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(DAY.minusDays(1));assertThat(cell(s,1,"합B").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(DAY.minusDays(2));assertThat(cell(s,1,"영따").getCellType()).isEqualTo(CellType.BLANK);}
    }
    @Test void teacherAliasIsRecognizedInsteadOfBeingDiscarded()throws Exception{
        var c=change("STAGE","HB","합A(육따)");try(var b=new XSSFWorkbook(new ByteArrayInputStream(apply(original(),c,Map.of())))){assertThat(b.getSheet("SMOA 반영 확인")).isNull();assertThat(b.getSheet("교사DB").getLastRowNum()).isOne();}
    }
}
