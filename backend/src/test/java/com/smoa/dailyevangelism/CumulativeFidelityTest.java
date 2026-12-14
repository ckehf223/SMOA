package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.HorizontalAlignment;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.VerticalAlignment;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import com.smoa.dailyevangelism.DailyEvangelismData.*;
import com.smoa.imports.DailySheets;

class CumulativeFidelityTest {
    private static final LocalDate DAY=LocalDate.of(2026,12,14);
    private static final DistrictOption D=new DistrictOption("R","D","1구역","가상지역");
    private static Change change(String id,String name,String action,String from,String to) {
        return new Change(DAY,id,name,action,from,to,null,"가상인도자","1",DAY.minusDays(10),"개척","노방");
    }
    private static Cell cell(Sheet sheet,int row,String label) {
        String key=label.replaceAll("\\s","");
        for(Cell header:sheet.getRow(0)) if(header.toString().replaceAll("\\s","").equals(key))
            return sheet.getRow(row).getCell(header.getColumnIndex(),Row.MissingCellPolicy.CREATE_NULL_AS_BLANK);
        throw new AssertionError(label);
    }
    private static byte[] write(XSSFWorkbook book)throws Exception {
        try(var out=new ByteArrayOutputStream()){book.write(out);return out.toByteArray();}
    }
    private static XSSFWorkbook open(byte[] bytes)throws Exception {return new XSSFWorkbook(new ByteArrayInputStream(bytes));}
    private static byte[] apply(byte[] bytes,List<DailyEvangelismWorkbook.Input> groups)throws Exception {
        return DailyEvangelismWorkbook.apply(new ByteArrayInputStream(bytes),"",groups);
    }
    private static DailyEvangelismWorkbook.Input confirmed(Change event,Map<String,String> details) {
        return new DailyEvangelismWorkbook.Input(D,List.of(),List.of(event),Map.of(event,details));
    }
    private static DailyEvangelismWorkbook.Input converted(String name,String stage,Map<String,String> details) {
        var fields=new java.util.HashMap<>(details);
        fields.put("대상자",name);fields.put("인도자","가상인도자");fields.put("단계",stage);
        fields.put("찾B",DAY.minusDays(10).toString());
        return new DailyEvangelismWorkbook.Input(D,List.of(),new DailySheets.Data(DAY,List.of(
                new DailySheets.Entry("업데이트",2,D.regionName(),D.name(),fields))),false);
    }

    @Test void existingTargetKeepsDescriptiveCellsAndEachPopulatedTeacherField()throws Exception {
        var initial=change("1","가상대상","NEW",null,"CB");
        byte[] base=DailyEvangelismWorkbook.create(List.of(confirmed(initial,Map.of())));
        try(var book=open(base)) {
            var finding=book.getSheet("찾기DB");
            cell(finding,1,"분류1").setCellValue("수기 분류");cell(finding,1,"반").setCellValue("수기 반");
            cell(finding,1,"거주지").setCellValue("수기 거주지");cell(finding,1,"상담사").setCellValue("수기 교사");
            cell(finding,1,"교사지역").setCellValue("수기 지역");cell(finding,1,"교사구역").setCellValue("수기 구역");
            base=write(book);
        }
        var next=change("1","가상대상","STAGE","CB","CA");
        var details=Map.of("거주지","웹 거주지","상담사","수기 교사","교사지역","웹 지역","교사구역","웹 구역","교사반","2");
        try(var book=open(apply(base,List.of(confirmed(next,details))))) {
            var finding=book.getSheet("찾기DB");
            assertThat(cell(finding,1,"현재단계").toString()).isEqualTo("찾A");
            assertThat(cell(finding,1,"찾A").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(DAY);
            assertThat(cell(finding,1,"분류1").toString()).isEqualTo("수기 분류");
            assertThat(cell(finding,1,"반").toString()).isEqualTo("수기 반");
            assertThat(cell(finding,1,"거주지").toString()).isEqualTo("수기 거주지");
            assertThat(cell(finding,1,"상담사").toString()).isEqualTo("수기 교사");
            assertThat(cell(finding,1,"교사지역").toString()).isEqualTo("수기 지역");
            assertThat(cell(finding,1,"교사구역").toString()).isEqualTo("수기 구역");
            assertThat(cell(finding,1,"교사반").getNumericCellValue()).isEqualTo(2);
        }
    }

    @Test void convertedExistingTeacherAliasFillsOnlyMissingFieldsAndPreservesManualDetails()throws Exception {
        byte[] base=DailyEvangelismWorkbook.create(List.of(converted("가상교사","합A",Map.of("상담사","기존 교사"))));
        try(var book=open(base)) {
            var sheet=book.getSheet("교사DB");
            sheet.getRow(0).getCell(cell(sheet,1,"상담사").getColumnIndex()).setCellValue("교사명");
            cell(sheet,1,"교사지역").setCellValue("기존 지역");cell(sheet,1,"교사반").setCellValue("기존 반");
            cell(sheet,1,"거주지").setCellValue("수기 거주지");base=write(book);
        }
        var incoming=converted("가상교사","신카접수",Map.of("상담사","기존 교사","교사지역","새 지역","교사구역","새 구역","교사반","새 반","거주지","새 거주지"));
        byte[] result=apply(apply(base,List.of(incoming)),List.of(incoming));
        try(var book=open(result)) {
            var sheet=book.getSheet("교사DB");assertThat(sheet.getLastRowNum()).isOne();
            assertThat(cell(sheet,1,"교사명").toString()).isEqualTo("기존 교사");
            assertThat(cell(sheet,1,"교사지역").toString()).isEqualTo("기존 지역");
            assertThat(cell(sheet,1,"교사구역").toString()).isEqualTo("새 구역");
            assertThat(cell(sheet,1,"교사반").toString()).isEqualTo("기존 반");
            assertThat(cell(sheet,1,"거주지").toString()).isEqualTo("수기 거주지");
            assertThat(cell(sheet,1,"신카접수").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(DAY);
        }
    }

    @Test void appendReusesStyledBlankRowsAndKeepsEachColumnsExactFormatAndUnknownFormula()throws Exception {
        byte[] base=DailyEvangelismWorkbook.create(List.of(confirmed(change("1","가상기존","NEW",null,"CB"),Map.of())));
        short[] styles;
        try(var book=open(base)) {
            var sheet=book.getSheet("찾기DB");var row=sheet.createRow(2);int width=sheet.getRow(0).getLastCellNum();styles=new short[width];
            for(int index=0;index<width;index++) {
                var style=book.createCellStyle();style.setAlignment(HorizontalAlignment.CENTER);style.setVerticalAlignment(VerticalAlignment.CENTER);
                style.setDataFormat(book.createDataFormat().getFormat(index%2==0?"@":"0_);[Red](0)"));
                row.createCell(index).setCellStyle(style);styles[index]=style.getIndex();
            }
            var dateStyle=book.createCellStyle();dateStyle.cloneStyleFrom(cell(sheet,2,"찾B").getCellStyle());
            dateStyle.setDataFormat(book.createDataFormat().getFormat("m\"월\" d\"일\";@"));
            cell(sheet,2,"찾B").setCellStyle(dateStyle);styles[cell(sheet,2,"찾B").getColumnIndex()]=dateStyle.getIndex();
            cell(sheet,2,"나이").setCellValue(0);cell(sheet,2,"도구").setCellValue("-");
            sheet.getRow(0).createCell(width).setCellValue("수기 계산");row.createCell(width).setCellFormula("1+2");
            sheet.createRow(20).createCell(0).setCellStyle(dateStyle);sheet.setAutoFilter(new org.apache.poi.ss.util.CellRangeAddress(0,1,0,width));
            base=write(book);
        }
        var added=change("2","가상신규","NEW",null,"CB");
        var incoming=confirmed(added,Map.of("도구","-","성별","","나이","0","거주지","","찾기시간",""));
        byte[] result=apply(base,List.of(incoming));
        try(var book=open(result)) {
            var sheet=book.getSheet("찾기DB");assertThat(cell(sheet,2,"대상자").toString()).isEqualTo("가상신규");
            for(int index=0;index<styles.length;index++) {
                assertThat(sheet.getRow(2).getCell(index).getCellStyle().getIndex()).as("column %s",index).isEqualTo(styles[index]);
                assertThat(sheet.getRow(2).getCell(index).getCellStyle().getAlignment()).isEqualTo(HorizontalAlignment.CENTER);
            }
            assertThat(cell(sheet,2,"찾B").getCellType()).isEqualTo(CellType.NUMERIC);
            assertThat(cell(sheet,2,"찾B").getCellStyle().getDataFormatString()).isEqualTo("m\"월\" d\"일\";@");
            for(String label:List.of("도구","성별","나이","거주지","찾기시간","상담사","교사지역","교사구역","교사반"))
                assertThat(cell(sheet,2,label).getCellType()).isEqualTo(CellType.BLANK);
            assertThat(sheet.getRow(2).getCell(styles.length).getCellFormula()).isEqualTo("1+2");
            assertThat(((org.apache.poi.xssf.usermodel.XSSFSheet)sheet).getCTWorksheet().getAutoFilter().getRef()).endsWith("3");
        }
    }

    @Test void missingDateCellsInDifferentColumnsUseTheirOwnColumnsDateFormat()throws Exception {
        byte[] base=DailyEvangelismWorkbook.create(List.of(confirmed(change("1","가상교사","NEW",null,"HA"),Map.of())));
        try(var book=open(base)) {
            var sheet=book.getSheet("교사DB");
            for(String label:List.of("신카접수","센터등록")) {
                var style=book.createCellStyle();style.setAlignment(HorizontalAlignment.CENTER);
                style.setDataFormat(book.createDataFormat().getFormat(label.equals("신카접수")?"m\"월\" d\"일\";@":"yyyy/mm/dd"));
                cell(sheet,1,label).setCellStyle(style);
                // The second target's blank cells use the same base style, so a cache keyed only
                // by base style would incorrectly give both milestone columns the first format.
                var row=sheet.createRow(2);row.createCell(cell(sheet,1,label).getColumnIndex());
            }
            base=write(book);
        }
        var sc=change("2","가상신카","NEW",null,"SC");var sd=change("2","가상신카","STAGE","SC","SD");
        byte[] result=apply(base,List.of(new DailyEvangelismWorkbook.Input(D,List.of(),List.of(sc,sd),Map.of())));
        try(var book=open(result)) {
            var sheet=book.getSheet("교사DB");
            assertThat(cell(sheet,2,"신카접수").getCellStyle().getDataFormatString()).isEqualTo("m\"월\" d\"일\";@");
            assertThat(cell(sheet,2,"센터등록").getCellStyle().getDataFormatString()).isEqualTo("yyyy/mm/dd");
            assertThat(cell(sheet,2,"현재단계").toString()).isEqualTo("센터등록");
        }
    }

    @Test void attendanceSortsLeaderDistrictAndEqualRankRolesWithoutLosingAuxiliaryCells()throws Exception {
        var district=new DistrictOption("L3","G1","1구역","3지역");
        var people=List.of(new Employee(1,"가구역원","1","구역원"),new Employee(2,"나부구역장","1","부구역장"),
                new Employee(3,"다교관","1","교관"),new Employee(4,"라서기","1","서기"),new Employee(5,"마구역장","1","구역장"));
        var activity=people.stream().map(person->new RecordedActivity(DAY,person.id(),person.name(),person.className(),3,person.titleName())).toList();
        var group=new DailyEvangelismWorkbook.Input(district,activity,List.of(),Map.of()).withRoster(people);
        byte[] base=DailyEvangelismWorkbook.create(List.of(new DailyEvangelismWorkbook.Input(D,List.of(),List.of(),Map.of())));
        try(var book=open(base)) {
            var sheet=book.getSheet("활동수");sheet.getRow(0).createCell(7).setCellValue("수기 비고");sheet.getRow(0).createCell(8).setCellValue("계산");
            int index=1;
            for(var person:people) {
                var row=sheet.createRow(index);row.createCell(0).setCellValue("3지역");row.createCell(1).setCellValue("1구역");
                row.createCell(2).setCellValue("1");row.createCell(3).setCellValue(person.name());row.createCell(4).setCellValue(4);
                row.createCell(5).setCellValue(DAY);row.getCell(5).setCellStyle(book.createCellStyle());
                row.createCell(6).setCellValue(Long.toString(person.id()));row.createCell(7).setCellValue("비고-"+person.id());row.createCell(8).setCellFormula("E"+(index+1)+"*10");index++;
            }
            base=write(book);
        }
        byte[] result=apply(apply(base,List.of(group)),List.of(group));
        try(var book=open(result)) {
            var sheet=book.getSheet("활동수");assertThat(sheet.getLastRowNum()).isEqualTo(6);
            assertThat(cell(sheet,1,"이름").toString()).isEqualTo("김신영");assertThat(cell(sheet,1,"구역").toString()).isEqualTo("지역장가편");
            assertThat(cell(sheet,1,"활동여부").getNumericCellValue()).isEqualTo(1);
            var names=new ArrayList<String>();for(int row=2;row<=6;row++)names.add(cell(sheet,row,"이름").toString());
            assertThat(names).containsExactly("마구역장","다교관","라서기","나부구역장","가구역원");
            for(int row=2;row<=6;row++) {
                String id=cell(sheet,row,"구성원ID").toString();assertThat(sheet.getRow(row).getCell(7).toString()).isEqualTo("비고-"+id);
                assertThat(sheet.getRow(row).getCell(8).getCellFormula()).isEqualTo("E"+(row+1)+"*10");
            }
        }
    }

    @Test void validatedBackwardCorrectionRestoresThePriorStageAndDateWithoutANewTargetOrTeacherOverwrite()throws Exception {
        var initial=change("1","가상정정","NEW",null,"HA");
        byte[] base=DailyEvangelismWorkbook.create(List.of(confirmed(initial,Map.of("상담사","수기 교사"))));
        LocalDate oldHb=DAY.minusDays(5);
        try(var book=open(base)) {
            var teacher=book.getSheet("교사DB");cell(teacher,1,"합B").setCellValue(oldHb);
            cell(teacher,1,"합A").setCellValue(DAY.minusDays(1));cell(teacher,1,"교사지역").setCellValue("수기 지역");base=write(book);
        }
        var rollback=change("1","가상정정","DETAIL","HA","HB");
        var input=confirmed(rollback,Map.of("_stageRollback","true","_stageDates","v1","합B",oldHb.toString(),"합A","","상담사","웹 교사","교사지역","웹 지역"));
        byte[] result=apply(apply(base,List.of(input)),List.of(input));
        try(var book=open(result)) {
            var teacher=book.getSheet("교사DB");assertThat(teacher.getLastRowNum()).isOne();
            assertThat(cell(teacher,1,"현재단계").toString()).isEqualTo("합B");
            assertThat(cell(teacher,1,"합B").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(oldHb);
            assertThat(cell(teacher,1,"합A").getCellType()).isEqualTo(CellType.BLANK);
            assertThat(cell(teacher,1,"상담사").toString()).isEqualTo("수기 교사");
            assertThat(cell(teacher,1,"교사지역").toString()).isEqualTo("수기 지역");
            assertThat(book.getSheet("찾기DB").getLastRowNum()).isZero();
        }
    }

    @Test void differingTeacherNamesDoNotMixNewTeacherOrganizationIntoTheManualTeacher()throws Exception {
        var initial=change("1","가상교사보존","NEW",null,"CA");
        byte[] base=DailyEvangelismWorkbook.create(List.of(confirmed(initial,Map.of("상담사","수기 교사","교사지역","수기 지역"))));
        var next=change("1","가상교사보존","DETAIL",null,"CA");
        byte[] result=apply(base,List.of(confirmed(next,Map.of("상담사","다른 교사","교사지역","다른 지역","교사구역","다른 구역","교사반","다른 반"))));
        try(var book=open(result)) {
            var sheet=book.getSheet("찾기DB");
            assertThat(cell(sheet,1,"상담사").toString()).isEqualTo("수기 교사");
            assertThat(cell(sheet,1,"교사지역").toString()).isEqualTo("수기 지역");
            assertThat(cell(sheet,1,"교사구역").getCellType()).isEqualTo(CellType.BLANK);
            assertThat(cell(sheet,1,"교사반").getCellType()).isEqualTo(CellType.BLANK);
        }
    }

    @Test void duplicateRegionalLeaderUsesTheProperClassAndPreservesAllExtraCellsAndStyles()throws Exception {
        var district=new DistrictOption("L3","G1","1구역","3지역");
        var group=new DailyEvangelismWorkbook.Input(district,List.of(),List.of(),Map.of());
        byte[] base=DailyEvangelismWorkbook.create(List.of(group));short noteStyle;
        try(var book=open(base)) {
            var sheet=book.getSheet("활동수");sheet.copyRows(List.of(sheet.getRow(1)),2,new org.apache.poi.ss.usermodel.CellCopyPolicy());
            cell(sheet,2,"반").setCellValue("C-LEGACY");sheet.getRow(0).createCell(7).setCellValue("수기 비고");
            var note=sheet.getRow(2).createCell(7);note.setCellValue("기존 추가 정보");
            var style=book.createCellStyle();style.setAlignment(HorizontalAlignment.RIGHT);note.setCellStyle(style);noteStyle=style.getIndex();base=write(book);
        }
        byte[] result=apply(apply(base,List.of(group)),List.of(group));
        try(var book=open(result)) {
            var sheet=book.getSheet("활동수");int leaders=0;
            for(int row=1;row<=sheet.getLastRowNum();row++)if(cell(sheet,row,"이름").toString().equals("김신영"))leaders++;
            assertThat(leaders).isOne();assertThat(cell(sheet,1,"반").getNumericCellValue()).isEqualTo(1);
            assertThat(cell(sheet,1,"활동여부").getNumericCellValue()).isEqualTo(1);
            assertThat(sheet.getRow(1).getCell(7).toString()).isEqualTo("기존 추가 정보");
            assertThat(sheet.getRow(1).getCell(7).getCellStyle().getIndex()).isEqualTo(noteStyle);
            assertThat(sheet.getRow(2).getCell(7).toString()).isEqualTo("기존 추가 정보");
            assertThat(sheet.getRow(2).getCell(7).getCellStyle().getIndex()).isEqualTo(noteStyle);
            for(String label:List.of("지역","구역","반","이름","활동여부","일자","구성원ID"))
                assertThat(cell(sheet,2,label).getCellType()).isEqualTo(CellType.BLANK);
            assertThat(book.getSheet("SMOA 반영 확인")).isNull();
        }
    }

    @Test void conflictingOrFormulaExtraInformationInDuplicateLeaderRowsIsPreservedForReview()throws Exception {
        var district=new DistrictOption("L3","G1","1구역","3지역");
        var group=new DailyEvangelismWorkbook.Input(district,List.of(),List.of(),Map.of());
        for(boolean formula:List.of(false,true)) {
            byte[] base=DailyEvangelismWorkbook.create(List.of(group));
            try(var book=open(base)) {
                var sheet=book.getSheet("활동수");sheet.copyRows(List.of(sheet.getRow(1)),2,new org.apache.poi.ss.usermodel.CellCopyPolicy());
                cell(sheet,2,"반").setCellValue("C-LEGACY");sheet.getRow(0).createCell(7).setCellValue("수기 비고");
                sheet.getRow(1).createCell(7).setCellValue("기존 정보");var other=sheet.getRow(2).createCell(7);
                if(formula)other.setCellFormula("1+2");else other.setCellValue("다른 정보");base=write(book);
            }
            byte[] result=apply(base,List.of(group));
            try(var book=open(result)) {
                var sheet=book.getSheet("활동수");assertThat(cell(sheet,1,"이름").toString()).isEqualTo("김신영");
                assertThat(cell(sheet,2,"이름").toString()).isEqualTo("김신영");assertThat(cell(sheet,2,"반").toString()).isEqualTo("C-LEGACY");
                assertThat(sheet.getRow(1).getCell(7).toString()).isEqualTo("기존 정보");
                if(formula)assertThat(sheet.getRow(2).getCell(7).getCellFormula()).isEqualTo("1+2");
                else assertThat(sheet.getRow(2).getCell(7).toString()).isEqualTo("다른 정보");
                assertThat(book.getSheet("SMOA 반영 확인").getRow(1).getCell(0).toString()).contains("중복 지역장");
            }
        }
    }
}
