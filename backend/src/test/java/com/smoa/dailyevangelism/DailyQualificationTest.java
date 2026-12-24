package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.smoa.access.AccessGrant;
import com.smoa.config.LibraryContext;
import com.smoa.common.ApiException;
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

        when(records.qualificationApplicationId(KEY,1L)).thenReturn("test-application");
        assertThat(drafts.qualificationApplicationId(grant,DAY.toString(),"R1","D1","1")).isEqualTo("test-application");
        for (String id : List.of("2","3","4","5","6","7","-1")) {
            assertThatThrownBy(()->drafts.qualificationApplicationId(grant,DAY.toString(),"R1","D1",id))
                    .isInstanceOf(ApiException.class);
        }
        // Only a visible new finding can reach the application lookup, including one without a matching record.
        verify(records,times(2)).qualificationApplicationId(any(),anyLong());
        verify(records,never()).draft(any(),any());
    }

    @Test void changedStageAndOtherDistrictCannotOpenAStaleTag() {
        var daily = mock(DailyEvangelismService.class);
        var records = mock(DailyEvangelismRepository.class);
        var drafts = new DailyReportDraftService(daily,records,null,null);
        var grant = mock(AccessGrant.class);
        var context = new Context(DAY,List.of(),List.of(),List.of(row("1","CB","NEW","ACTIVE")),
                List.of(),List.of(),List.of(),List.of(),false,List.of(),true);
        when(daily.context(grant,DAY.toString(),"R1","D1")).thenReturn(context);
        when(daily.context(grant,DAY.toString(),"R2","D1")).thenThrow(ApiException.forbidden("OUT_OF_SCOPE","다른 구역"));
        var edit = new DailyEvangelismData.DraftEdit(1L,DailyEvangelismData.DraftAction.STAGE,Map.of(),"1",
                row("1","MP","NEW","ACTIVE"));
        when(records.draft(KEY,DAY)).thenReturn(List.of(edit));
        for (String region : List.of("R1","R2")) {
            assertThatThrownBy(()->drafts.qualificationApplicationId(grant,DAY.toString(),region,"D1","1"))
                    .isInstanceOf(ApiException.class);
        }
        verify(records,never()).qualificationApplicationId(any(),anyLong());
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
        var query = Map.<String,Object>of("personIds",List.of(1L),"regionCode","R1","districtCode","D1","storageKey","TEST");
        when(mapper.qualificationDecisions(query)).thenReturn(List.of(Map.of("personId",1L,"decision","X","applicationId","a")));
        assertThat(repo.qualificationApplicationId(KEY,1L)).isEqualTo("a");
        when(mapper.qualificationDecisions(query)).thenReturn(List.of(Map.of("personId",2L,"decision","X","applicationId","b")));
        assertThat(repo.qualificationApplicationId(KEY,1L)).isNull();
    }
}
