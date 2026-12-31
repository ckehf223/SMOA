package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.common.ApiException;
import com.smoa.dailyevangelism.DailyEvangelismData.Employee;
import com.smoa.dailyevangelism.DailyEvangelismData.RecordedActivity;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.program.ProgramAction;
import com.smoa.reference.District;
import com.smoa.reference.ReferenceRepository;
import com.smoa.reference.Region;

class DailyReportTextServiceTest {
    private static final LocalDate DAY=LocalDate.of(2026,12,14);
    private static final DistrictKey TWO=new DistrictKey("R1","D2");
    private static final DistrictKey TEN=new DistrictKey("R1","D10");
    private final DailyEvangelismRepository records=mock(DailyEvangelismRepository.class);
    private final DailyReportTextMilestones milestones=mock(DailyReportTextMilestones.class);
    private final ReferenceRepository reference=mock(ReferenceRepository.class);
    private final DailyReportTextService service=new DailyReportTextService(records,milestones,reference);

    DailyReportTextServiceTest() {
        when(reference.regions()).thenReturn(List.of(new Region("R1","가상 지역",true)));
        when(reference.districts()).thenReturn(List.of(new District(TEN,"10구역",true),new District(TWO,"2구역",true)));
        when(reference.activeDistricts()).thenReturn(java.util.Set.of(TWO,TEN));
        when(records.roster(any(),any())).thenReturn(List.of());
        when(records.activity(any(),any(),any())).thenReturn(List.of());
        when(records.snapshots(any(),any(),any())).thenReturn(Map.of());
        when(milestones.read(any(),any(),any(),any())).thenReturn(new DailyReportTextMilestones.Data(List.of(),List.of()));
    }

    @Test
    void dailyAndWeeklyTextsUseTheRequestedFormatAndSaturdayFridayWindow() {
        when(records.roster(TWO,DAY)).thenReturn(List.of(new Employee(1,"가상 구역장","1","구역장"),new Employee(2,"가상 구성원","1")));
        when(records.roster(TEN,DAY)).thenReturn(List.of(new Employee(3,"가상 활동자","1")));
        when(records.activity(any(),any(),any())).thenAnswer(invocation->invocation.getArgument(0).equals(TWO)
                ? List.of(row(1,"가상 구역장",1,DAY,"구역장"),row(1,"가상 구역장",3,DAY.plusDays(1),"구역장"),
                        row(2,"가상 구성원",4,DAY,""),row(1,"가상 구역장",1,DAY.minusWeeks(1),"구역장"),row(2,"가상 구성원",1,DAY.minusWeeks(1),""))
                : List.of(row(3,"가상 활동자",3,DAY,""),row(3,"가상 활동자",4,DAY.minusWeeks(1),"")));
        when(milestones.read(any(),any(),any(),any())).thenReturn(new DailyReportTextMilestones.Data(
                List.of(new DailyReportTextMilestones.Event(TWO,DAY,"findB",16),new DailyReportTextMilestones.Event(TEN,DAY.plusDays(4),"hapB",2)),
                List.of(new DailyReportTextMilestones.Arrival(TEN,"99","가상 대상자","hapB"))));

        var report=service.report(grant(DataScope.all()),DAY.toString(),"R1");
        assertThat(report.weekFrom()).isEqualTo("2026-12-12");
        assertThat(report.weekTo()).isEqualTo("2026-12-18");
        assertThat(report.dailyText()).isEqualTo("""
                12/14 (월) 전도 일일 보고 현황
                - 활동자수 2명
                신규 합B 1명(가상 대상자)

                *12/12~12/18 찾B/만픽/찾A/합B 주간데이터(토~금)
                16/00/00/02

                활동자 2명
                2 가상 구역장
                10 가상 활동자""");
        assertThat(report.weeklyText()).contains("[12/12-12/18 활동자]", "(1) 적극적활동: 1명\n-2구역: 가상 구역장",
                "(2) 전도비후원: 0명", "(3) 소극적활동: 1명\n-10구역: 가상 활동자", "(4) 미활동: 1명\n-2구역: 가상 구성원",
                "●활동자 → 비활동자 (1명)\n-2구역: 가상 구성원", "●비활동자 → 활동자 (1명)\n-10구역: 가상 활동자",
                "전주 대비 활동자는 변동이 없습니다. (2명 → 2명)");
        verify(milestones).read(List.of(TWO,TEN),LocalDate.of(2026,12,12),LocalDate.of(2026,12,18),DAY);
    }

    @Test
    void exclusionsApplyToSavedAndFrozenRowsBeforeMissingAndTransitionCounts() {
        when(records.attendanceExclusions(TWO)).thenReturn(java.util.Set.of(1L,2L));
        when(records.roster(TWO,DAY)).thenReturn(List.of(new Employee(1,"가상 제외","1"),new Employee(2,"가상 미입력","1")));
        when(records.activity(TWO,LocalDate.of(2026,12,5),LocalDate.of(2026,12,18))).thenReturn(List.of(
                row(1,"가상 제외",1,DAY.minusWeeks(1),""),row(1,"가상 제외",2,DAY.plusDays(1),"")));
        when(records.snapshots(TWO,LocalDate.of(2026,12,5),LocalDate.of(2026,12,18))).thenReturn(Map.of(DAY,
                new DailyEvangelismData.Snapshot(List.of(),List.of(),List.of(row(1,"가상 제외",4,DAY,"")),List.of(),Map.of())));
        var report=service.report(grant(DataScope.all()),DAY.toString(),"R1");
        assertThat(report.dailyText()).contains("활동자수 0명").doesNotContain("가상 제외","미기록");
        assertThat(report.weeklyText()).contains("(4) 미활동: 0명","전주 활동 기록이 없어")
                .doesNotContain("가상 제외","미기록");
    }

    @Test
    void frozenSavedActivityWinsAndEmployeeIdsAreDeduplicatedAcrossDistricts() {
        when(records.activity(TWO,DAY.with(java.time.temporal.TemporalAdjusters.previousOrSame(java.time.DayOfWeek.SATURDAY)).minusWeeks(1),LocalDate.of(2026,12,18)))
                .thenReturn(List.of(row(1,"가상 원본",4,DAY,"")));
        when(records.activity(TEN,LocalDate.of(2026,12,5),LocalDate.of(2026,12,18))).thenReturn(List.of(row(1,"가상 중복",3,DAY,"")));
        when(records.snapshots(TWO,LocalDate.of(2026,12,5),LocalDate.of(2026,12,18))).thenReturn(Map.of(DAY,
                new DailyEvangelismData.Snapshot(List.of(),List.of(),List.of(row(1,"가상 확정",1,DAY,"구역장")),List.of(),Map.of())));

        var report=service.report(grant(DataScope.all()),DAY.toString(),"R1");
        assertThat(report.dailyText()).contains("- 활동자수 1명", "2 가상 확정", "\n10").doesNotContain("가상 원본","가상 중복");
        assertThat(report.weeklyText()).contains("(1) 적극적활동: 1명", "(3) 소극적활동: 0명");
    }

    @Test
    void unrecordedMembersAreNotInventedAsInactiveAndMissingPreviousWeekIsExplicit() {
        when(records.roster(TWO,DAY)).thenReturn(List.of(new Employee(1,"가상 미기록","1")));
        var report=service.report(grant(DataScope.all()),DAY.toString(),"R1");
        assertThat(report.dailyText()).contains("활동자수 0명\n\n*12/12~12/18", "00/00/00/00")
                .endsWith("활동자 0명\n2\n10").doesNotContain("신규 찾A","신규 합B","미기록","※");
        assertThat(report.weeklyText()).contains("(4) 미활동: 0명", "미기록 1명", "전주 활동 기록이 없어")
                .doesNotContain("-2구역: 가상 미기록");
    }

    @Test
    void arrivalsAreDeduplicatedWithinEachStageAndKeepNamesakesAndBothStages() {
        var found=new DailyReportTextMilestones.Arrival(TWO,"10","가상 하나","findA");
        when(milestones.read(any(),any(),any(),any())).thenReturn(new DailyReportTextMilestones.Data(
                List.of(new DailyReportTextMilestones.Event(TWO,DAY,"findA",3),new DailyReportTextMilestones.Event(TEN,DAY,"hapB",1)),
                List.of(found,found,new DailyReportTextMilestones.Arrival(TEN,"11","가상 가람","findA"),
                        new DailyReportTextMilestones.Arrival(TWO,"12","가상 하나","findA"),
                        new DailyReportTextMilestones.Arrival(TWO,"10","가상 하나","hapB"),
                        new DailyReportTextMilestones.Arrival(new DistrictKey("R2","D1"),"13","다른 지역","findA"))));
        var report=service.report(grant(DataScope.all()),DAY.toString(),"R1");
        assertThat(report.dailyText()).contains("- 활동자수 0명\n신규 찾A 3명(가상 가람 가상 하나 가상 하나)\n신규 합B 1명(가상 하나)\n\n*",
                "00/00/03/01").doesNotContain("다른 지역");
        assertThat(report.weeklyText()).doesNotContain("신규 찾A","신규 합B");
    }

    @Test
    void dailyNamesFollowTheSelectedDayWhileWeeklyTotalsSpanTheNewYear() {
        var day=LocalDate.of(2026,12,27);
        var person=new DailyEvangelismData.Person(10L,null,"가상 대상자","","","HB",day.minusWeeks(1),
                null,null,null,"1",null,null);
        when(records.targets(TWO,LocalDate.of(2027,1,1))).thenReturn(List.of(person));
        when(records.readTargetForm(TWO,10L)).thenReturn(Map.of("findADate","2026-12-27","habBDate","2026-12-28"));
        var reports=new DailyReportTextService(records,new MemoryDailyReportTextMilestones(records),reference);
        String totals="*12/26~1/1 찾B/만픽/찾A/합B 주간데이터(토~금)\n00/00/01/01";
        assertThat(reports.report(grant(DataScope.all()),day.toString(),"R1").dailyText())
                .startsWith("12/27 (일) 전도 일일 보고 현황\n- 활동자수 0명\n신규 찾A 1명(가상 대상자)\n\n"+totals)
                .doesNotContain("신규 합B");
        assertThat(reports.report(grant(DataScope.all()),"2026-12-28","R1").dailyText())
                .contains("신규 합B 1명(가상 대상자)\n\n"+totals).doesNotContain("신규 찾A");
        assertThat(reports.report(grant(DataScope.all()),"2026-12-29","R1").dailyText())
                .contains("활동자수 0명\n\n"+totals).doesNotContain("신규 찾A","신규 합B");
    }

    @Test
    void onlyPeopleRecordedInBothWeeksBecomeActivityTransitions() {
        when(records.activity(TWO,LocalDate.of(2026,12,5),LocalDate.of(2026,12,18))).thenReturn(List.of(
                row(1,"가상 전주만",1,DAY.minusWeeks(1),""),row(2,"가상 금주만",4,DAY,""),
                row(3,"가상 후원",2,DAY.minusWeeks(1),""),row(3,"가상 후원",4,DAY,"")));
        var report=service.report(grant(DataScope.all()),DAY.toString(),"R1");
        assertThat(report.weeklyText()).contains("●활동자 → 비활동자 (1명)\n-2구역: 가상 후원")
                .doesNotContain("●활동자 → 비활동자 (2명)");
    }

    @Test
    void frozenActivityMovesToTheEmployeesReportDistrictWhenTheOldKeyCloses() {
        when(reference.hasDistrictCalendar()).thenReturn(true);
        var start = LocalDate.of(2026,12,5);
        var end = LocalDate.of(2026,12,18);
        when(reference.activeDistrictsOn(DAY)).thenReturn(java.util.Set.of(TEN));
        when(reference.activeDistrictsOn(start)).thenReturn(java.util.Set.of(TWO,TEN));
        when(reference.districtsOn(DAY)).thenReturn(List.of(new District(TEN,"9구역",true)));
        when(reference.districtsOn(start)).thenReturn(List.of(new District(TWO,"2구역",true),new District(TEN,"10구역",true)));
        when(records.roster(TEN,DAY)).thenReturn(List.of(new Employee(11,"가상 이동","2","구역원")));
        when(records.snapshots(TWO,start,end)).thenReturn(Map.of(DAY.minusDays(1),
                new DailyEvangelismData.Snapshot(List.of(),List.of(),List.of(row(11,"가상 이동",1,DAY.minusDays(1),"구역장")),List.of(),Map.of())));
        var report=service.report(grant(DataScope.all()),DAY.toString(),"R1");
        assertThat(report.weeklyText()).contains("-9구역: 가상 이동").doesNotContain("-2구역: 가상 이동");
    }

    @Test
    void oldFrozenRowsRecoverOnlyMissingTitlesFromTheirOwnDaysRosterOnce() {
        var before=DAY.minusDays(1);
        when(records.roster(TWO,DAY)).thenReturn(List.of(new Employee(11,"가상 하늘","1","구역원"),
                new Employee(12,"가상 가람","1","구역원"),new Employee(13,"가상 나무","1","부구역장")));
        when(records.roster(TWO,before)).thenReturn(List.of(new Employee(11,"가상 하늘","1","구역장"),new Employee(12,"가상 가람","1","구역원")));
        when(records.snapshots(TWO,LocalDate.of(2026,12,5),LocalDate.of(2026,12,18))).thenReturn(Map.of(
                before,new DailyEvangelismData.Snapshot(List.of(),List.of(),List.of(row(11,"가상 하늘",1,before,null),row(12,"가상 가람",1,before,"")),List.of(),Map.of()),
                DAY,new DailyEvangelismData.Snapshot(List.of(),List.of(),List.of(row(13,"가상 나무",1,DAY,"서기")),List.of(),Map.of())));
        var report=service.report(grant(DataScope.all()),DAY.toString(),"R1");
        assertThat(report.weeklyText()).contains("-2구역: 가상 하늘 가상 나무 가상 가람");
        verify(records,times(1)).roster(TWO,before);
        verify(records,times(1)).roster(TWO,DAY);
    }

    @Test
    void regionalLeaderAppearsOnceAboveTheNumberedDistrictsInTheWeeklyList() {
        when(records.roster(TEN,DAY)).thenReturn(List.of(new Employee(10,"가상 리더","1","지역장"),new Employee(11,"가상 나무","1")));
        when(records.activity(TEN,LocalDate.of(2026,12,5),LocalDate.of(2026,12,18))).thenReturn(List.of(
                row(10,"가상 리더",1,DAY,"지역장"),row(11,"가상 나무",1,DAY,"구역장")));
        when(records.activity(TWO,LocalDate.of(2026,12,5),LocalDate.of(2026,12,18))).thenReturn(List.of(row(12,"가상 가람",1,DAY,"구역장")));
        var report=service.report(grant(DataScope.all()),DAY.toString(),"R1");
        assertThat(report.weeklyText()).contains("(1) 적극적활동: 3명\n-부장가편: 가상 리더\n-2구역: 가상 가람\n-10구역: 가상 나무")
                .containsOnlyOnce("가상 리더").doesNotContain("구역 미입력");
        assertThat(report.dailyText()).contains("활동자수 3명").endsWith("활동자 3명\n가상 리더\n2 가상 가람\n10 가상 나무")
                .containsOnlyOnce("가상 리더").doesNotContain("부장가편");
    }

    @Test
    void aRegularMemberWithTheLeadersNameKeepsTheirOwnIdentityAndMissingRecord() {
        when(reference.regions()).thenReturn(List.of(new Region("L3","3지역",true)));
        var district=new DistrictKey("L3","G1");
        when(reference.districts()).thenReturn(List.of(new District(district,"1구역",true)));
        when(reference.activeDistricts()).thenReturn(java.util.Set.of(district));
        when(records.roster(district,DAY)).thenReturn(List.of(new Employee(11,"김신영","1"),new Employee(12,"김신영","2")));
        when(records.activity(district,LocalDate.of(2026,12,5),LocalDate.of(2026,12,18))).thenReturn(List.of(row(11,"김신영",3,DAY,"")));
        var report=service.report(grant(DataScope.all()),DAY.toString(),"L3");
        assertThat(report.dailyText()).contains("활동자수 2명").endsWith("활동자 2명\n김신영\n1 김신영")
                .doesNotContain("미기록","※");
        assertThat(report.weeklyText()).contains("(1) 적극적활동: 1명\n-부장가편: 김신영", "(3) 소극적활동: 1명\n-1구역: 김신영", "미기록 1명")
                .doesNotContain("구역 미입력");
    }

    @Test
    void fridayAndYearBoundaryStillSelectTheContainingSaturdayWeek() {
        var report=service.report(grant(DataScope.all()),"2027-01-01","R1");
        assertThat(report.weekFrom()).isEqualTo("2026-12-26");
        assertThat(report.weekTo()).isEqualTo("2027-01-01");
    }

    @Test
    void partialOrUnrelatedProgramScopesCannotReadARegionalText() {
        assertThatThrownBy(()->service.report(grant(DataScope.org(List.of(TWO))),DAY.toString(),"R1"))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("REGIONAL_REPORT_SCOPE");
        assertThatThrownBy(()->service.report(grant(DataScope.allListed(List.of(TWO))),DAY.toString(),"R1"))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("REGIONAL_REPORT_SCOPE");
        var base=grant(DataScope.all());
        var restricted=new AccessGrant(base.account(),base.packageId(),base.packageName(),base.packageActive(),false,
                base.permissions(),base.programs(),DataScope.all(),Map.of("dailyEvangelism",Map.of(ProgramAction.READ,DataScope.org(List.of(TWO)))));
        assertThatThrownBy(()->service.report(restricted,DAY.toString(),"R1"))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("REGIONAL_REPORT_SCOPE");
        verifyNoInteractions(records,milestones);
    }

    private static RecordedActivity row(long id,String name,int status,LocalDate date,String title) {
        return new RecordedActivity(date,id,name,"1",status,title);
    }

    private static AccessGrant grant(DataScope scope) {
        return new AccessGrant(new Account("text-reader","TEXT","가상 조회자","pkg","unused",true,0),"pkg","가상 패키지",true,false,
                Map.of("dailyEvangelism",new ActionPermission(true,true,false,false)),Map.of(),scope);
    }
}
