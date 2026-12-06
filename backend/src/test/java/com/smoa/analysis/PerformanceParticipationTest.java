package com.smoa.analysis;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import com.smoa.access.AccessGrant;
import com.smoa.analytics.PerformanceService.Filter;
import com.smoa.analytics.ReportFilterOptions;
import com.smoa.organization.BusinessService;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.ReferenceRepository;

class PerformanceParticipationTest {
    @Test
    void mergesOverlapsAndSeparatesSameNamesAcrossRegionsAndFilteredJobs() {
        var db = mock(DatabaseAnalysis.class);
        var reference = mock(ReferenceRepository.class);
        when(reference.displayCodes("PS03")).thenReturn(Map.of("J1", "전일자"));
        when(reference.displayCodes("PS02")).thenReturn(Map.of("C1", "1반"));
        when(reference.displayCodes("AT02")).thenReturn(Map.of("LB", "노방"));
        var district = new DistrictKey("R1", "D1");
        var scope = DataScope.org(Set.of(district));
        var grant = mock(AccessGrant.class);
        var day = LocalDate.parse("2026-11-15");
        var events = List.of(
                activity(day.minusDays(1), "23:30", "00:30", "R1", "J1"),
                activity(day, "00:15", "01:45", "R1", "J1"),
                activity(day, "00:00", "02:00", "R2", "J2"));
        var found = new AnalysisData.Finding(day, LocalTime.of(1, 30), "R1", "D1", "장소", "노방", null,
                null, "1", "가상", "C1", "전일자", null, null, null);
        when(db.read(eq(scope), any(), eq(day), eq(true))).thenReturn(new AnalysisData.Rows(List.of(found), events));
        var service = new PerformanceParticipation(db, mock(BusinessService.class), reference);
        var result = service.read(grant, scope, new Filter(day.toString(), day.toString(), "R1", "D1", "C1",
                "LB", "MEMBER", "J1"), ReportFilterOptions.memberKey("R1", "D1", "id:1"), Map.of(district, "가상 구역"));
        assertThat(result.counts()).singleElement().satisfies(r -> assertThat(r).containsEntry("minutes", 105L)
                .containsEntry("matched", 1L).containsEntry("activities", 2L));
        assertThat(result.intervalCount()).isEqualTo(2);
    }

    @Test
    void classReadIncludesPeerRosterStatusesGoalsAndIntervalsWithoutOtherClasses() {
        var db=mock(DatabaseAnalysis.class);
        var business=mock(BusinessService.class);
        var reference=mock(ReferenceRepository.class);
        when(reference.displayCodes("PS02")).thenReturn(Map.of("1B","1반","2B","2반"));
        var first=new DistrictKey("R1","D1");var peer=new DistrictKey("R1","D3");
        var expanded=DataScope.org(Set.of(first,peer));
        var grant=new AccessGrant(null,"fixture","가상",true,false,Map.of(),Map.of(),DataScope.org(Set.of(first)));
        var day=LocalDate.parse("2026-11-15");
        var records=List.of(classActivity(day,"R1","D1","1","1반"),classActivity(day,"R1","D3","2","1반"),
                classActivity(day,"R1","D3","3","2반"),classActivity(day,"R2","D1","4","1반"));
        when(db.read(eq(expanded),any(),eq(day),eq(true))).thenReturn(new AnalysisData.Rows(List.of(),records));
        when(db.districtMembers(eq(expanded),any(),any())).thenReturn(List.of(
                new AnalysisData.Member("1","가상1","R1","D1",null,"1반"),new AnalysisData.Member("2","가상2","R1","D3",null,"1반"),
                new AnalysisData.Member("3","가상3","R1","D3",null,"2반"),new AnalysisData.Member("4","가상4","R2","D1",null,"1반")));
        when(business.regionalActivity(any(),any())).thenReturn(Map.of("items",List.of(
                Map.of("memberId","1","status",1),Map.of("memberId","2","status",2),Map.of("memberId","3","status",1))));
        var wholeGoal=new java.util.HashMap<String,Object>(goal(day,"R1","1B",10));
        wholeGoal.remove("regionCode");wholeGoal.remove("districtCode");
        var otherWholeGoal=new java.util.HashMap<String,Object>(goal(day,"R1","2B",999));
        otherWholeGoal.remove("regionCode");otherWholeGoal.remove("districtCode");
        when(business.classReportGoals(any(),any(),anyList())).thenReturn(Map.of("items",List.of(
                wholeGoal,goal(day,"R1","1B",5),otherWholeGoal,goal(day,"R2","1B",999))));
        var classes=List.of(new com.smoa.analytics.ClassReportScope.ClassKey("R1","1B","1반","1"));
        var result=new PerformanceParticipation(db,business,reference).read(grant,expanded,
                new Filter(day.toString(),day.toString(),null,null,null,null,"CLASS",null,classes),null,Map.of(first,"1구역",peer,"3구역"));
        assertThat(result.intervalCount()).isEqualTo(2);
        assertThat(result.counts()).hasSize(2).allSatisfy(row->assertThat(row.get("groupKey")).isEqualTo("1B"));
        assertThat(result.engagement()).singleElement().satisfies(row->{
            assertThat(row.roster()).isEqualTo(2);assertThat(row.active()).isEqualTo(2);assertThat(row.proactive()).isEqualTo(1);
        });
        assertThat(result.goals()).singleElement().satisfies(row->assertThat(row.target()).isEqualTo(10));
        verify(business).regionalActivity(argThat(g->g.scope().equals(expanded)),any());
        verify(business).classReportGoals(argThat(g->g.scope().equals(expanded)),any(),eq(classes));
        assertThat(grant.scope().districts()).containsExactly(first);
    }

    @Test
    void ageSelectionFiltersMatchedFindingsAndKeepsActivityTime() {
        var db=mock(DatabaseAnalysis.class);var ref=mock(ReferenceRepository.class);
        var key=new DistrictKey("R1","D1");var scope=DataScope.org(Set.of(key));var day=LocalDate.parse("2026-12-06");
        var findings=new java.util.ArrayList<AnalysisData.Finding>();
        for(Integer age:new Integer[]{20,29,30,null}) findings.add(new AnalysisData.Finding(day,LocalTime.of(9,30),
                "R1","D1","장소","노방",null,null,"1","가상","1반",null,age,null,null));
        when(db.read(eq(scope),any(),eq(day),eq(true))).thenReturn(new AnalysisData.Rows(findings,
                List.of(activity(day,"09:00","10:00","R1",null))));
        var service=new PerformanceParticipation(db,mock(BusinessService.class),ref);
        for(boolean unknown:List.of(false,true)) {
            var result=service.read(mock(AccessGrant.class),scope,new Filter(day.toString(),day.toString(),null,null,null,null,
                    "MEMBER",null,null,unknown?null:20,unknown?null:29,unknown),null,Map.of(key,"가상 구역"));
            assertThat(result.counts()).singleElement().satisfies(row->assertThat(row).containsEntry("minutes",60L)
                    .containsEntry("activities",1L).containsEntry("matched",unknown?1L:2L));
            assertThat(result.intervalCount()).isEqualTo(1);
        }
    }
    private static Map<String,Object> goal(LocalDate day,String region,String cls,long target) {
        return Map.of("goalType","BAN","from",day.toString(),"to",day.toString(),"className",cls,"regionCode",region,
                "districtCode","D1","stageName","찾B","actual",2L,"target",target);
    }
    private static AnalysisData.Activity classActivity(LocalDate day,String region,String district,String id,String cls) {
        return new AnalysisData.Activity(day,LocalTime.of(9,0),LocalTime.of(10,0),region,district,id,null,"가상"+id,
                null,null,null,"노방",false,cls,null);
    }

    private static AnalysisData.Activity activity(LocalDate day, String start, String end, String region, String job) {
        return new AnalysisData.Activity(day, LocalTime.parse(start), LocalTime.parse(end), region, "D1", "1", null,
                "가상", job, "장소", null, "노방", false, "1반", null);
    }
}
