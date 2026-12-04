package com.smoa.calling;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.io.ByteArrayInputStream;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.account.memory.MemoryUnitOfWork;
import com.smoa.common.ApiException;
import com.smoa.permission.*;
import com.smoa.records.RecordRepository;
import com.smoa.reference.*;
import com.smoa.scope.ScopeEnforcer;

class CallingAgeOutcomesTest {
    private static final DistrictKey FIRST=new DistrictKey("R1","D1"), SECOND=new DistrictKey("R2","D1");
    private final MemoryCallingRepository calls=new MemoryCallingRepository();
    private final ReferenceRepository reference=mock(ReferenceRepository.class);
    private final CallingService service=new CallingService(calls,mock(RecordRepository.class),reference,
            new ScopeEnforcer(reference),new MemoryUnitOfWork());
    private final AccessGrant reader=grant(DataScope.org(List.of(FIRST)),true);
    private long nextPerson=1;
    CallingAgeOutcomesTest() {
        when(reference.activeDistricts()).thenReturn(Set.of(FIRST,SECOND));
        when(reference.districts()).thenReturn(List.of(new District(FIRST,"1구역",true),new District(SECOND,"2구역",true)));
    }
    @Test void sampleCountsUseUniqueCallingManagementTargetsAndTwoDifferentDenominators() {
        for(var item:Map.of("거절",13,"기타",18,"부재",64,"만픽",16,"",3).entrySet())
            for(int i=0;i<item.getValue();i++) add(i%2==0?"19":"20세",item.getKey(),FIRST,"2026-12-04");
        for(int i=0;i<194;i++) add("21","부재",FIRST,"2026-12-04");
        var r=report(Map.of("ageFrom","19","ageTo","20"));
        assertThat(r.totalTargets()).isEqualTo(308);assertThat(r.selectedTargets()).isEqualTo(114);
        assertThat(r.share()).isCloseTo(100.0*114/308,within(.00001));assertThat(r.ageLabel()).isEqualTo("19~20세");
        assertThat(r.results().stream().mapToInt(CallingAgeOutcomes.Result::count).sum()).isEqualTo(114);
        assertThat(r.results()).anySatisfy(row->{assertThat(row.result()).isEqualTo("미입력");assertThat(row.count()).isEqualTo(3);assertThat(row.rate()).isCloseTo(100.0*3/114,within(.00001));});
    }
    @Test void repeatedCallsCountOnceAndTheLatestCallSuppliesBothAgeAndOutcome() {
        record("1","19","부재",FIRST,"2026-12-03",9,0,1,"차재경");
        record("1","20","만픽",FIRST,"2026-12-04",10,0,2,"차재경");
        record("2","19","",FIRST,"2026-12-04",10,0,1,"차재경");
        var summary=service.summary(reader,CallingService.STATS,Map.of(),false);
        assertThat(summary.totals().count()).isEqualTo(3);assertThat(summary.ageOutcomes().totalTargets()).isEqualTo(2);
        assertThat(report(Map.of("ageFrom","19","ageTo","19")).selectedTargets()).isEqualTo(1);
        assertThat(report(Map.of()).results()).filteredOn(r->r.result().equals("만픽")).singleElement().extracting(CallingAgeOutcomes.Result::count).isEqualTo(1);
    }
    @Test void resultSelectionNeverResurrectsAnOlderOutcome() {
        record("1","19","만픽",FIRST,"2026-12-03",9,0,1,"차재경");
        record("1","19","거절",FIRST,"2026-12-04",10,0,2,"차재경");
        assertThat(report(Map.of("result","만픽")).totalTargets()).isZero();
        assertThat(report(Map.of("result","거절")).totalTargets()).isEqualTo(1);
        assertThat(report(Map.of("round","1","result","만픽")).selectedTargets()).isEqualTo(1);
    }
    @Test void dateCallerRoundSearchAndDistrictFiltersUseTheSameCallingRecordsAsManagement() {
        record("1","19","거절",FIRST,"2026-12-03",9,0,1,"다른 담당");
        record("1","19","부재",FIRST,"2026-12-04",10,0,2,"차재경");
        record("2","19","거절",SECOND,"2026-12-04",10,0,1,"차재경");
        assertThat(report(Map.of("from","2026-12-04","to","2026-12-04","caller","차재경","round","2")).selectedTargets()).isEqualTo(1);
        assertThat(report(Map.of("caller","차재경","round","1")).totalTargets()).isZero();
        assertThat(report(Map.of("regionCode","R2")).totalTargets()).isZero();
        assertThat(report(Map.of("search","없는 대상자")).totalTargets()).isZero();
        assertThat(report(Map.of("regionCode","R1")).totalTargets()).isEqualTo(1);
        assertThat(service.summary(grant(DataScope.all(),true),CallingService.STATS,Map.of(),false).ageOutcomes().totalTargets()).isEqualTo(2);
    }
    @Test void equalDateAndTimeUseTheLargestRecordIdAndMissingTimeComesLast() {
        for(int i=1;i<=10;i++) record("1","19",i==10?"만픽":"부재",FIRST,"2026-12-04",10,0,1,"차재경");
        var missing=new CallingRecord(null,1,new CallingRecord.Subject("1","테스트1(차재경)","1","차재경",FIRST,null,null,false,null,null,"19"),LocalDate.parse("2026-12-04"),null,"차재경",new CallingRecord.Round(1,null),new CallingRecord.Outcome("거절",null,null),"");calls.insert(missing);
        assertThat(report(Map.of()).results()).anyMatch(r->r.result().equals("만픽")&&r.count()==1);
    }
    @Test void unlinkedTargetsUseNameIntroducerAndCompositeDistrictWithoutMergingLinkedIds() {
        record(null,"19","부재",FIRST,"2026-12-03",9,0,1,"차재경");
        record(null,"19","만픽",FIRST,"2026-12-04",9,0,1,"차재경");
        record("1","19","거절",FIRST,"2026-12-04",9,0,1,"차재경");
        assertThat(report(Map.of()).totalTargets()).isEqualTo(2);
    }
    @Test void freeTextAndMissingOutcomesKeepTheirOwnRowsAndMultiResultConditions() {
        add("19","",FIRST,"2026-12-04");add("20","부재, 문자 %_",FIRST,"2026-12-04");add("21","거절",FIRST,"2026-12-04");
        var r=report(Map.of("results","[\"미입력\",\"부재, 문자 %_\"]","ageFrom","19","ageTo","20"));
        assertThat(r.totalTargets()).isEqualTo(2);assertThat(r.selectedTargets()).isEqualTo(2);
        assertThat(r.results()).anyMatch(row->row.result().equals("부재, 문자 %_")&&row.count()==1);
        assertThat(service.options(reader,CallingService.STATS).recordedResults()).contains("미입력","부재, 문자 %_");
        assertThat(report(Map.of("result","기타")).selectedTargets()).isZero();
    }
    @Test void missingSqlOutcomesRemainMissingInsteadOfBecomingOther() {
        var input=new HashMap<String,Object>();input.put("id","1");input.put("rowVersion",1L);input.put("callDate","20261204");input.put("roundCode","1");input.put("personId","1");input.put("targetAge","19");
        var row=MyBatisCallingRepository.row(input);assertThat(row.outcome().display()).isEmpty();
        var r=CallingAgeOutcomes.summarize(List.of(row),CallingAgeOutcomes.Selection.parse(Map.of()),Set.of());
        assertThat(r.results()).anyMatch(value->value.result().equals("미입력")&&value.count()==1);
        input.put("result","만픽");input.put("resultRaw","");
        assertThat(MyBatisCallingRepository.row(input).outcome().display()).isEqualTo("만픽");
    }
    @Test void unknownAndEmptyCohortsHaveNoInventedPercentages() {
        for(String age:List.of("","20대","20060230","20300101")) add(age,"",FIRST,"2026-12-04");add("19","부재",FIRST,"2026-12-04");
        var r=report(Map.of("ageUnknown","true"));assertThat(r.unknownAge()).isEqualTo(4);assertThat(r.selectedTargets()).isEqualTo(4);
        var empty=report(Map.of("ageFrom","99","ageTo","100"));assertThat(empty.totalTargets()).isEqualTo(5);assertThat(empty.selectedTargets()).isZero();assertThat(empty.share()).isZero();assertThat(empty.results()).allMatch(row->row.count()==0&&row.rate()==null);
        assertThat(report(Map.of("result","없는 결과")).share()).isNull();
    }
    @Test void rangesAreInclusiveAndBirthdaysUseTheLatestMatchedCallingDay() {
        add("20061204","만픽",FIRST,"2026-12-04");add("20061205","부재",FIRST,"2026-12-04");add("21","거절",FIRST,"2026-12-04");
        assertThat(report(Map.of("ageFrom","19","ageTo","20")).selectedTargets()).isEqualTo(2);
        assertThat(report(Map.of("ageFrom","20","ageTo","20")).selectedTargets()).isEqualTo(1);
        assertThat(report(Map.of("ageFrom","20")).selectedTargets()).isEqualTo(2);assertThat(report(Map.of("ageTo","19")).selectedTargets()).isEqualTo(1);
    }
    @Test void invalidAgeRangesAreRejected() {
        for(var q:List.of(Map.of("ageFrom","21","ageTo","19"),Map.of("ageFrom","121"),Map.of("ageTo","-1"),Map.of("ageFrom","19.5"),Map.of("ageTo","1e2"),Map.of("ageUnknown","x"),Map.of("ageUnknown","true","ageFrom","19")))assertThatThrownBy(()->report(q)).isInstanceOf(ApiException.class);
    }
    @Test void exportUsesTheSameTargetResultsAndChecksExportPermission() throws Exception {
        add("19","부재",FIRST,"2026-12-04");add("20","",FIRST,"2026-12-04");add("21","만픽",FIRST,"2026-12-04");
        var q=Map.of("ageFrom","19","ageTo","20");var summary=service.summary(reader,CallingService.STATS,q,true);
        try(var workbook=new XSSFWorkbook(new ByteArrayInputStream(new CallingXlsx().stats(summary)))) {
            assertThat(workbook.getSheet("나이별 연결률")).isNull();var sheet=workbook.getSheet("선택 나이별 결과");
            assertThat(sheet.getRow(3).getCell(1).getNumericCellValue()).isEqualTo(1);assertThat(sheet.getRow(5).getCell(1).getNumericCellValue()).isEqualTo(1);assertThat(sheet.getRow(8).getCell(1).getNumericCellValue()).isEqualTo(2);
            assertThat(new org.apache.poi.ss.usermodel.DataFormatter().formatCellValue(sheet.getRow(3).getCell(2))).isEqualTo("50.0");
        }
        assertThatThrownBy(()->service.summary(grant(DataScope.org(List.of(FIRST)),false),CallingService.STATS,q,true)).isInstanceOf(ApiException.class);
    }
    private CallingAgeOutcomes.Report report(Map<String,String> q){return service.summary(reader,CallingService.STATS,q,false).ageOutcomes();}
    private void add(String age,String result,DistrictKey district,String day){record(Long.toString(nextPerson++),age,result,district,day,10,0,1,"차재경");}
    private void record(String id,String age,String result,DistrictKey district,String date,int hour,int minute,int round,String caller){
        var subject=new CallingRecord.Subject(id,"테스트1(차재경)",id,"차재경",district,null,null,false,null,null,age);
        calls.insert(new CallingRecord(null,1,subject,LocalDate.parse(date),LocalTime.of(hour,minute),caller,new CallingRecord.Round(round,null),new CallingRecord.Outcome(result,null,null),""));
    }
    private static AccessGrant grant(DataScope scope,boolean export){var account=new Account("TEST","test","가상 계정","TEST","x",true,0);return new AccessGrant(account,"TEST","가상",true,false,Map.of(CallingService.MANAGE,new ActionPermission(true,true,false,export),CallingService.STATS,new ActionPermission(true,true,false,export)),Map.of(),scope);}
}
