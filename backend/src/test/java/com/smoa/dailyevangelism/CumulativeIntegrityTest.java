package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.*;
import java.io.*;import java.time.*;import java.util.*;
import org.junit.jupiter.api.Test;import org.apache.poi.xssf.usermodel.XSSFWorkbook;import org.apache.poi.ss.usermodel.*;
import com.smoa.dailyevangelism.DailyEvangelismData.*;
import com.smoa.imports.DailySheets;

class CumulativeIntegrityTest {
    static final LocalDate DAY=LocalDate.of(2026,12,12);
    static final DistrictOption D=new DistrictOption("R","D","1구역","가상지역");
    static Change change(String id,String action,String from,String to,int day){return new Change(DAY.plusDays(day),id,"가상동명이인",action,from,to,null,"가상인도자","1",DAY.minusDays(10),"개척","노방");}
    static Cell cell(Sheet s,int row,String label){for(Cell c:s.getRow(0))if(c.toString().replaceAll("\\s|\\(육따\\)","").equals(label.replaceAll("\\s|\\(육따\\)","")))return s.getRow(row).getCell(c.getColumnIndex(),Row.MissingCellPolicy.CREATE_NULL_AS_BLANK);throw new AssertionError(label);}
    static byte[] apply(byte[] bytes,List<Change> changes,Map<Change,Map<String,String>> details)throws Exception{return DailyEvangelismWorkbook.apply(new ByteArrayInputStream(bytes),"",List.of(new DailyEvangelismWorkbook.Input(D,List.of(),changes,details)));}
    @Test void promotionCopiesActualDatesAndDetailsAndReplayDoesNotDuplicateEitherDatabase()throws Exception{
        var cb=change("101","NEW",null,"CB",-10);var mp=change("101","STAGE","CB","MP",-8);var ca=change("101","STAGE","MP","CA",-5);
        var other=change("102","NEW",null,"CB",-10);
        byte[] base=DailyEvangelismWorkbook.create(D,List.of(),List.of(cb,mp,ca,other),Map.of(ca,Map.of("거주지","가상동","상담사","이전교사")));
        var hb=change("101","STAGE","CA","HB",0);
        byte[] promoted=apply(base,List.of(hb),Map.of(hb,Map.of("상담사","변경교사")));
        try(var b=new XSSFWorkbook(new ByteArrayInputStream(promoted));var bytes=new ByteArrayOutputStream()){
            cell(b.getSheet("교사DB"),1,"만픽").setBlank();cell(b.getSheet("교사DB"),1,"찾A").setBlank();b.write(bytes);promoted=bytes.toByteArray();
        }
        byte[] result=apply(promoted,List.of(hb),Map.of(hb,Map.of("상담사","변경교사")));
        try(var b=new XSSFWorkbook(new ByteArrayInputStream(result))){var f=b.getSheet("찾기DB");var t=b.getSheet("교사DB");
            assertThat(f.getLastRowNum()).isEqualTo(2);assertThat(t.getLastRowNum()).isOne();
            assertThat(cell(t,1,"찾B").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(DAY.minusDays(10));
            assertThat(cell(t,1,"만픽").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(DAY.minusDays(8));
            assertThat(cell(t,1,"찾A").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(DAY.minusDays(5));
            assertThat(cell(t,1,"거주지").toString()).isEqualTo("가상동");
            assertThat(cell(t,1,"상담사").toString()).isEqualTo("변경교사");
            assertThat(cell(f,2,"탈락일").getCellType()).isEqualTo(CellType.BLANK);
        }
    }
    @Test void convertedLaterStageDoesNotInventEarlierTeacherDatesAndUpdatesTeacherName()throws Exception{
        var row=new DailySheets.Entry("업데이트",2,"가상지역","1구역",Map.of("대상자","가상대상","인도자","가상인도자","단계","영따","찾B",DAY.minusDays(10).toString(),"찾A",DAY.minusDays(5).toString(),"상담사","변경교사"));
        byte[] result=DailyEvangelismWorkbook.create(List.of(new DailyEvangelismWorkbook.Input(D,List.of(),new DailySheets.Data(DAY,List.of(row)),false)));
        try(var b=new XSSFWorkbook(new ByteArrayInputStream(result))){var t=b.getSheet("교사DB");
            assertThat(cell(t,1,"합B").getCellType()).isEqualTo(CellType.BLANK);assertThat(cell(t,1,"합A").getCellType()).isEqualTo(CellType.BLANK);
            assertThat(cell(t,1,"찾A").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(DAY.minusDays(5));
            assertThat(cell(t,1,"상담사").toString()).isEqualTo("변경교사");}
    }
    @Test void convertedSameNameAndIntroducerCannotOverwriteADifferentContactOrFindingDate()throws Exception{
        var initial=new DailySheets.Entry("찾기",2,"가상지역","1구역",Map.of("대상자","가상대상","인도자","가상인도자","단계","찾B","찾B",DAY.minusDays(10).toString(),"연락처","01000001111"),null,"01000001111");
        byte[] base=DailyEvangelismWorkbook.create(List.of(new DailyEvangelismWorkbook.Input(D,List.of(),new DailySheets.Data(DAY,List.of(initial)),false)));
        // An existing user cumulative can contain its original full contact; generated public
        // reports intentionally mask contact text. Exercise preservation of that original cell.
        try(var b=new XSSFWorkbook(new ByteArrayInputStream(base));var bytes=new ByteArrayOutputStream()){
            cell(b.getSheet("찾기DB"),1,"연락처").setCellValue("01000001111");b.write(bytes);base=bytes.toByteArray();
        }
        var wrong=new DailySheets.Entry("업데이트",2,"가상지역","1구역",Map.of("대상자","가상대상","인도자","가상인도자","단계","찾A","찾B",DAY.minusDays(10).toString(),"상담사","다른교사"),null,"01000002222");
        byte[] result=DailyEvangelismWorkbook.apply(new ByteArrayInputStream(base),"",List.of(new DailyEvangelismWorkbook.Input(D,List.of(),new DailySheets.Data(DAY,List.of(wrong)),false)));
        try(var b=new XSSFWorkbook(new ByteArrayInputStream(result))){var f=b.getSheet("찾기DB");assertThat(f.getLastRowNum()).isOne();assertThat(cell(f,1,"찾A").getCellType()).isEqualTo(CellType.BLANK);assertThat(cell(f,1,"연락처").toString()).isEqualTo("01000001111");assertThat(b.getSheet("SMOA 반영 확인").getLastRowNum()).isOne();}
    }
    @Test void olderPromotionReplayDoesNotOverwriteANewerTeacherName()throws Exception{
        var ca=change("101","NEW",null,"CA",-5);var hb=change("101","STAGE","CA","HB",-2);var ha=change("101","STAGE","HB","HA",0);
        byte[] base=DailyEvangelismWorkbook.create(D,List.of(),List.of(ca,hb,ha),Map.of(ha,Map.of("상담사","최근교사")));
        try(var b=new XSSFWorkbook(new ByteArrayInputStream(apply(base,List.of(hb),Map.of(hb,Map.of("상담사","이전교사")))))){
            var t=b.getSheet("교사DB");assertThat(cell(t,1,"상담사").toString()).isEqualTo("최근교사");assertThat(cell(t,1,"현재단계").toString()).isEqualTo("합A");}
    }
    @Test void olderConvertedStageReplayPreservesNewerTeacherMetadata()throws Exception{
        var newer=new DailySheets.Entry("업데이트",2,"가상지역","1구역",Map.of("대상자","가상대상","인도자","가상인도자","단계","영따","찾B",DAY.minusDays(10).toString(),"상담사","최근교사"));
        byte[] base=DailyEvangelismWorkbook.create(List.of(new DailyEvangelismWorkbook.Input(D,List.of(),new DailySheets.Data(DAY,List.of(newer)),false)));
        var older=new DailySheets.Entry("업데이트",2,"가상지역","1구역",Map.of("대상자","가상대상","인도자","가상인도자","단계","합A","찾B",DAY.minusDays(10).toString(),"상담사","이전교사"));
        byte[] result=DailyEvangelismWorkbook.apply(new ByteArrayInputStream(base),"",List.of(new DailyEvangelismWorkbook.Input(D,List.of(),new DailySheets.Data(DAY.minusDays(1),List.of(older)),false)));
        try(var b=new XSSFWorkbook(new ByteArrayInputStream(result))){var t=b.getSheet("교사DB");assertThat(cell(t,1,"상담사").toString()).isEqualTo("최근교사");assertThat(cell(t,1,"현재단계").toString()).isEqualTo("영따");}
    }
}
