package com.smoa.calling;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.io.ByteArrayInputStream;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.account.memory.MemoryUnitOfWork;
import com.smoa.common.ApiException;
import com.smoa.permission.*;
import com.smoa.records.RecordRepository;
import com.smoa.reference.*;
import com.smoa.scope.ScopeEnforcer;

class CallingResultFilterTest {
    private static final DistrictKey FIRST=new DistrictKey("R1","D1"), OTHER=new DistrictKey("R2","D1");
    private static final String CUSTOM="부재,재통화 %_ [확인]";
    private final MemoryCallingRepository repository=new MemoryCallingRepository();
    private final ReferenceRepository reference=mock(ReferenceRepository.class);
    private final CallingService service=new CallingService(repository,mock(RecordRepository.class),reference,
            new ScopeEnforcer(reference),new MemoryUnitOfWork());
    private final AccessGrant reader=grant(DataScope.org(List.of(FIRST)));

    CallingResultFilterTest() {
        when(reference.activeDistricts()).thenReturn(Set.of(FIRST,OTHER));
        when(reference.districts()).thenReturn(List.of(new District(FIRST,"1구역",true),new District(OTHER,"2구역",true)));
        row(FIRST,"19","만픽",null);
        row(FIRST,"19세","부재",null);
        row(FIRST,"20","기타",CUSTOM);
        row(FIRST,"20대","거절",null);
        row(FIRST,"9","재통화","재콜요청");
        row(FIRST,"100","기타","한 건");
        row(OTHER,"19","기타","다른 구역 비공개 결과");
    }

    @Test
    void recordedChoicesKeepExactFreeTextAndOnlyIncludePermittedDistricts() {
        var options=service.options(reader,CallingService.STATS);
        assertThat(options.recordedResults()).containsExactlyInAnyOrder("만픽","부재",CUSTOM,"거절","재콜요청","한 건");
        assertThat(options.recordedResults()).doesNotContain("다른 구역 비공개 결과","기타","재통화");
        assertThat(options.results()).contains("만픽","기타");
    }

    @Test
    void singleResultFiltersRowsAndTheWholeReportBeforePagination() {
        var query=Map.of("result","부재","includeSummary","true","limit","1");
        var page=service.page(reader,query);
        assertThat(page.total()).isEqualTo(1);
        assertThat(page.items()).singleElement().extracting(CallingService.View::resultText).isEqualTo("부재");
        assertThat(page.summary().totals().count()).isEqualTo(1);
        assertThat(page.summary().totals().successes()).isZero();
        assertThat(service.exportRows(reader,query)).hasSize(1);
        assertThat(service.page(reader,Map.of("result","기타")).total()).isZero();
    }

    @Test
    void multipleResultsUseOrAndRecomputeAgeDenominatorsAndAllBreakdowns() throws Exception {
        var query=Map.of("results","[\"만픽\",\"부재\"]");
        var report=service.summary(reader,CallingService.STATS,query,false);
        assertThat(report.totals().count()).isEqualTo(2);
        assertThat(report.totals().successes()).isEqualTo(1);
        assertThat(report.byCaller()).singleElement().satisfies(group->assertThat(group.count()).isEqualTo(2));
        assertThat(report.byRound().stream().mapToInt(CallingStatistics.Group::count).sum()).isEqualTo(2);
        assertThat(report.patterns().byAge()).singleElement().satisfies(age->{
            assertThat(age.age()).isEqualTo("19");assertThat(age.count()).isEqualTo(2);
            assertThat(age.successes()).isEqualTo(1);assertThat(age.failures()).isEqualTo(1);
            assertThat(age.rate()).isEqualTo(50.0);assertThat(age.failureRate()).isEqualTo(50.0);
        });
        var exported=service.summary(reader,CallingService.STATS,query,true);
        try(var workbook=new XSSFWorkbook(new ByteArrayInputStream(new CallingXlsx().stats(exported)))) {
            var sheet=workbook.getSheet("나이별 연결률");
            assertThat(sheet.getLastRowNum()).isEqualTo(1);
            assertThat(sheet.getRow(1).getCell(0).getStringCellValue()).isEqualTo("19");
            assertThat(sheet.getRow(1).getCell(1).getNumericCellValue()).isEqualTo(2);
            assertThat(sheet.getRow(1).getCell(3).getNumericCellValue()).isEqualTo(1);
            assertThat(sheet.getRow(1).getCell(5).getNumericCellValue()).isEqualTo(50);
        }
    }

    @Test
    void punctuationAndCanonicalAliasesAreMatchedAsTheDisplayedResult() throws Exception {
        String json=new ObjectMapper().writeValueAsString(List.of(CUSTOM,"재콜요청",CUSTOM));
        var page=service.page(reader,Map.of("results",json));
        assertThat(page.total()).isEqualTo(2);
        assertThat(page.items()).extracting(CallingService.View::resultText).containsExactlyInAnyOrder(CUSTOM,"재콜요청");
        assertThat(service.page(reader,Map.of("result","부재%_")).total()).isZero();
    }

    @Test
    void noSelectionMeansAllAndUnknownAgeRemainsVisibleWithNumericAgeOrder() {
        var report=service.summary(reader,CallingService.STATS,Map.of("results","[]"),false);
        assertThat(report.totals().count()).isEqualTo(6);
        assertThat(report.patterns().byAge()).extracting(CallingPatterns.Age::age).containsExactly("9","19","20","100","나이 미상");
        assertThat(report.patterns().byAge()).allSatisfy(age->{
            assertThat(age.successes()+age.failures()).isEqualTo(age.count());
            assertThat(age.rate()+age.failureRate()).isCloseTo(100.0,within(0.000001));
        });
        var empty=service.summary(reader,CallingService.STATS,Map.of("result","없는 결과"),false);
        assertThat(empty.totals().count()).isZero();assertThat(empty.totals().rate()).isNull();assertThat(empty.patterns().byAge()).isEmpty();
    }

    @Test
    void resultFilterCombinesWithOtherConditionsAndDoesNotBroadenDistrictScope() {
        assertThat(service.page(reader,Map.of("result","다른 구역 비공개 결과")).total()).isZero();
        assertThat(service.page(reader,Map.of("results","[\"만픽\",\"부재\"]","caller","다른 콜링자")).total()).isZero();
        assertThat(service.page(reader,Map.of("result","만픽","from","2026-12-05")).total()).isZero();
        assertThat(service.page(reader,Map.of("result","만픽","round","2차")).total()).isZero();
    }

    @Test
    void invalidResultArraysAreRejectedRatherThanSilentlyReturningUnfilteredData() throws Exception {
        var tooMany=new ObjectMapper().writeValueAsString(java.util.Collections.nCopies(101,"만픽"));
        for(String value:List.of("{}","[null]","[10]","[true]","[[\"만픽\"]]","[\" \" ]","not-json","[] {}",tooMany,
                "[\""+"x".repeat(101)+"\"]")) {
            assertThatThrownBy(()->service.page(reader,Map.of("results",value))).isInstanceOf(ApiException.class);
        }
    }

    private void row(DistrictKey district,String age,String result,String raw) {
        var person=new CallingRecord.Subject("1","테스트1(차재경)","1","차재경",district,null,LocalDate.parse("2026-12-01"),false,null,null,age);
        repository.insert(new CallingRecord(null,1,person,LocalDate.parse("2026-12-04"),LocalTime.of(10,0),"가상 콜링자",
                new CallingRecord.Round(1,null),new CallingRecord.Outcome(result,"기타".equals(result)?raw:null,"기타".equals(result)?null:raw),""));
    }

    private static AccessGrant grant(DataScope scope) {
        var account=new Account("TEST","test","가상 계정","TEST","x",true,0);
        return new AccessGrant(account,"TEST","가상",true,false,Map.of(CallingService.MANAGE,new ActionPermission(true,true,false,true),
                CallingService.STATS,new ActionPermission(true,true,false,true)),Map.of(),scope);
    }
}
