package com.smoa.dailyevangelism;

import java.io.ByteArrayInputStream;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpEntity;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.core.context.SecurityContextHolder;
import com.smoa.access.AccessGrant;
import com.smoa.imports.DailySheets;
import com.smoa.imports.DailyImportMapper;
import com.smoa.imports.DailyWorkbookController;
import com.smoa.organization.RegionalActivityStore;
import com.smoa.permission.DataScope;
import com.smoa.reference.ReferenceRepository;
import com.smoa.security.AccountAuthentication;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class DailyWorkbookPairTest {
    private static final String XLSX="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    private static final LocalDate DAY=LocalDate.of(2026,12,2);
    private static final Set<String> SHEETS=Set.of("활동자","찾기","업데이트");
    private DailyWorkbookController controller;

    @BeforeEach void setUp(){
        var grant=new AccessGrant(null,"","",true,false,Map.of(),Map.of(),DataScope.all());
        SecurityContextHolder.getContext().setAuthentication(new AccountAuthentication(grant));
        var daily=mock(DailyEvangelismService.class);
        when(daily.districts(grant)).thenReturn(List.of(new DailyEvangelismData.DistrictOption("R","D","1구역","가상지역")));
        var repo=mock(DailyEvangelismRepository.class);
        when(repo.codes("JD01")).thenReturn(DailyEvangelismRules.STAGES);
        var mapper=mock(DailyImportMapper.class);
        when(mapper.roster(anyMap())).thenReturn(List.of());
        var rules=mock(RegionalActivityStore.class);
        when(rules.readRules()).thenReturn(new RegionalActivityStore.Rules(Map.of(),Map.of()));
        controller=new DailyWorkbookController(new DailyWorkbookImport(daily,repo,mapper,null,null,null,null,
                mock(ReferenceRepository.class),rules));
    }
    @AfterEach void clearAccount(){SecurityContextHolder.clearContext();}

    private DailySheets.Data report(LocalDate day, boolean close){
        var entry=new DailySheets.Entry(close?"업데이트":"찾기",2,"가상지역","1구역",close?
                Map.of("대상자","가상대상","인도자","가상활동자","단계","찾B","탈락",day.toString(),"탈락사유","근무 / 일정"):
                Map.of("대상자","가상대상","인도자","가상활동자","단계","찾B","찾B",day.toString(),"  구역","1구역","지역","가상지역"));
        return new DailySheets.Data(day,List.of(entry),List.of("요약 "+day,"가상활동자"));
    }
    private byte[] part(ResponseEntity<?> pair,String field,String filename){
        assertThat(pair.getHeaders().getContentType()).isEqualTo(MediaType.MULTIPART_FORM_DATA);
        var files=(Map<?,?>)pair.getBody();
        assertThat(files.size()).isEqualTo(2);
        var part=(HttpEntity<?>)((List<?>)files.get(field)).getFirst();
        assertThat(part.getHeaders().getContentDisposition().getFilename()).isEqualTo(filename);
        assertThat(part.getHeaders().getContentType().toString()).isEqualTo(XLSX);
        return (byte[])part.getBody();
    }
    @Test void firstManpikAndFindingWithManpikDateSurviveCleanUploadAndCumulativeReplay() throws Exception {
        for(String sheet:List.of("찾기","업데이트")) for(String label:List.of("찾B","만픽")) {
            if(sheet.equals("업데이트") && label.equals("찾B")) continue;
            LocalDate milestone=DAY.minusDays(1);
            var entry=new DailySheets.Entry(sheet,2,"가상지역","1구역",Map.of("대상자","가상만픽","인도자","가상활동자",
                    "단계",label,"만픽",milestone.toString(),"지역","가상지역","  구역","1구역"));
            var data=new DailySheets.Data(DAY,List.of(entry));
            var pair=controller.cumulative(null,new DailyWorkbookController.Export("R",data,false),"",true);
            byte[] clean=part(pair,"clean","일보분석-"+DAY+".xlsx");
            byte[] cumulative=part(pair,"cumulative","누적-"+DAY+".xlsx");
            var replay=controller.cumulativeFromClean(new MockMultipartFile("clean","정리본.xlsx",XLSX,clean),
                    new MockMultipartFile("file","누적.xlsx",XLSX,cumulative),"",DAY,"R","",SHEETS,true);
            for(byte[] file:List.of(cumulative,part(replay,"cumulative","누적-"+DAY+".xlsx"))) {
                try(var book=new XSSFWorkbook(new ByteArrayInputStream(file))) {
                    var finding=book.getSheet("찾기DB");
                    assertThat(finding.getLastRowNum()).isOne();
                    for(String heading:List.of("찾B","만픽")) {
                        int index=-1;
                        for(var cell:finding.getRow(0)) if(cell.toString().equals(heading)) index=cell.getColumnIndex();
                        assertThat(index).isNotNegative();
                        assertThat(finding.getRow(1).getCell(index).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(milestone);
                    }
                }
            }
        }
    }
    @Test void textAndUploadReturnAFullDailyReportAlongsideAnUpdatedCumulative() throws Exception {
        var start=new DailyWorkbookController.Export("R",report(DAY.minusDays(1),false),false);
        var single=controller.cumulative(null,start,"",false);
        assertThat(single.getHeaders().getContentType().toString()).isEqualTo(XLSX);
        var base=new MockMultipartFile("file","기존누적.xlsx",XLSX,(byte[])single.getBody());
        var today=report(DAY,true);
        var text=controller.cumulative(base,new DailyWorkbookController.Export("R",today,false),"",true);
        var clean=part(text,"clean","일보분석-"+DAY+".xlsx");
        var file=new MockMultipartFile("clean","이름변경.xlsx",XLSX,clean);
        var uploaded=controller.cumulativeFromClean(file,base,"",DAY,"R","",SHEETS,true);
        for(var pair:List.of(text,uploaded)){
            try(var wb=new XSSFWorkbook(new ByteArrayInputStream(part(pair,"cumulative","누적-"+DAY+".xlsx")))){
                var finding=wb.getSheet("찾기DB");
                assertThat(finding.getLastRowNum()).isOne();
                assertThat(finding.getRow(1).getCell(8).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(DAY.minusDays(1));
                assertThat(finding.getRow(1).getCell(20).getStringCellValue()).isEqualTo("근무 / 일정");
            }
            var daily=part(pair,"clean","일보분석-"+DAY+".xlsx");
            try(var wb=new XSSFWorkbook(new ByteArrayInputStream(daily))){
                assertThat(wb.getNumberOfSheets()).isEqualTo(4);
                assertThat(wb.getSheet("찾기").getLastRowNum()).isZero();
                assertThat(wb.getSheet("업데이트").getLastRowNum()).isOne();
                assertThat(wb.getSheet("활동자보고").getRow(1).getCell(0).getStringCellValue()).isEqualTo("요약 "+DAY);
            }
            var loaded=DailySheets.read(daily,DAY,SHEETS,"");
            assertThat(loaded.rows()).hasSize(1);
            assertThat(loaded.rows().getFirst().get("탈락사유")).isEqualTo("근무 / 일정");
            assertThat(loaded.rows().getFirst().district()).isEqualTo("1구역");
        }
        var broken=new MockMultipartFile("file","기존누적.xlsx",XLSX,new byte[]{0,1,2,3});
        assertThatThrownBy(()->controller.cumulative(broken,start,"",true)).isInstanceOf(com.smoa.common.ApiException.class);
        assertThatThrownBy(()->controller.cumulativeFromClean(file,base,"",DAY.minusDays(1),"R","",SHEETS,true))
                .isInstanceOf(com.smoa.common.ApiException.class);
    }
}
