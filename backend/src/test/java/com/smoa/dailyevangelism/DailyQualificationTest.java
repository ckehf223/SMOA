package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.smoa.access.AccessGrant;
import com.smoa.config.LibraryContext;
import com.smoa.dailyevangelism.DailyEvangelismData.Context;
import com.smoa.dailyevangelism.DailyEvangelismData.Target;
import com.smoa.permission.DistrictKey;

class DailyQualificationTest {
    private static final DistrictKey KEY = new DistrictKey("R1","D1");
    private static final LocalDate DAY = LocalDate.of(2026,12,20);

    private static Target row(String id,String stage,String group,String status) {
        return new Target(id,"가상 동명이인",stage,stage,status,null,"YEOBEAK",DAY,"1",null,group);
    }

    @Test void onlyNewFindingsOnTheVisibleReportReceiveDecisionsEvenWhenReadOnly() {
        var daily = mock(DailyEvangelismService.class);
        var records = mock(DailyEvangelismRepository.class);
        var drafts = new DailyReportDraftService(daily,records,null,null);
        var grant = mock(AccessGrant.class);
        var rows = List.of(row("1","CB","NEW","ACTIVE"),row("2","MP","NEW","ACTIVE"),
                row("3","CB","KEEP","ACTIVE"),row("4","CB","DROP","DROPPED"),
                row("5","CB","NEW","DROPPED"),row("-1","CB","NEW","ACTIVE"),row("6","CB","NEW","ACTIVE"));
        var context = new Context(DAY,List.of(),List.of(),rows,List.of(),List.of(),List.of(),List.of(),
                true,List.of(),false,List.of(),DAY.plusDays(1));
        when(daily.context(grant,DAY.toString(),"R1","D1")).thenReturn(context);
        when(records.qualificationDecisions(KEY,List.of(1L,6L))).thenReturn(Map.of("1","REVIEW"));
        var report = drafts.context(grant,DAY.toString(),"R1","D1");
        verify(records).qualificationDecisions(KEY,List.of(1L,6L));
        assertThat(report.qualificationDecisions()).containsExactlyEntriesOf(Map.of("1","REVIEW"));
        assertThat(report.targets()).isEqualTo(rows);
        assertThat(report.changedTargets()).isEmpty();
        assertThat(context.qualificationDecisions()).isEmpty();
    }

    @Test void queryIsBatchedAndOnlyKnownDecisionCodesLeaveTheRepository() {
        var mapper = mock(DailyEvangelismMapper.class);
        var library = mock(LibraryContext.class);
        when(library.id()).thenReturn("TEST");
        var repo = new MyBatisDailyEvangelismRepository(mapper,library,null,null,null,null,e -> {});
        assertThat(repo.qualificationDecisions(KEY,List.of())).isEmpty();
        verifyNoInteractions(mapper);
        var ids = List.of(1L,2L,3L,4L,5L);
        assertThat(repo.qualificationDecisions(KEY,ids)).isEmpty();
        verify(mapper,never()).qualificationDecisions(anyMap());
        when(mapper.intakeAvailable()).thenReturn(true);
        when(mapper.qualificationDecisions(Map.of("personIds",ids,"regionCode","R1","districtCode","D1","storageKey","TEST")))
                .thenReturn(List.of(Map.of("personId",1L,"decision","O"),Map.of("personId",2L,"decision","X"),
                        Map.of("personId",3L,"decision","REVIEW"),Map.of("personId",4L,"decision","unrecognized"),
                        Map.of("personId",5L)));
        assertThat(repo.qualificationDecisions(KEY,ids)).containsExactlyInAnyOrderEntriesOf(Map.of("1","O","2","X","3","REVIEW"));
        verify(mapper).qualificationDecisions(anyMap());
    }
}
