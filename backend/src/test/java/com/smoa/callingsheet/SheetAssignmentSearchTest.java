package com.smoa.callingsheet;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.Test;
import com.smoa.access.AccessGrant;
import com.smoa.account.*;
import com.smoa.crypto.ContactVault;
import com.smoa.permission.*;
import com.smoa.reference.memory.MemoryReferenceRepository;

class SheetAssignmentSearchTest {
    private final ScopeSpec scope=new ScopeSpec(true,Set.of());
    private static final LocalDate DAY=LocalDate.of(2026,12,8);
    private static SheetQuery query(){return new SheetQuery(null,null,null,null,null,null,null,null,null,null,null,null,null,null,false,"id",true,0,25);}
    private static RoundEntry round(String employee,String at){return new RoundEntry("0","신규",null,"가상 담당",employee,at);}
    private static SheetRow row(String name,String introducer,String notes,List<RoundEntry> rounds){return new SheetRow(1,null,"NEW","2020-01-01","",name,null,introducer,null,null,"","","","",notes,"",null,"",null,"",null,rounds,1,false,null,null,null,null);}
    @Test void namesAreIndependentAndDoNotMatchNotesOrCaller(){
        var row=row("가상 대상","가상 인도","대상 밖 단어",List.of(round("77","2026-12-08T00:00:00Z")));
        assertThat(SheetMatcher.matches(row,query().withNames("가상 대상","가상 인도"),scope)).isTrue();
        assertThat(SheetMatcher.matches(row,query().withNames("가상 인도",null),scope)).isFalse();
        assertThat(SheetMatcher.matches(row,query().withNames("대상 밖 단어",null),scope)).isFalse();
        assertThat(SheetMatcher.matches(row,query().withNames("가상 담당",null),scope)).isFalse();
    }
    @Test void assignmentUsesSameRoundAndKoreanDayEvenForOldTargets(){
        var q=query().withAssignment(new SheetAssignmentQuery("77",null,DAY,DAY));
        assertThat(SheetMatcher.matches(row("가상","","",List.of(round("77","2026-12-07T15:00:00Z"))),q,scope)).isTrue();
        assertThat(SheetMatcher.matches(row("가상","","",List.of(round("77","2026-12-08T14:59:59Z"))),q,scope)).isTrue();
        assertThat(SheetMatcher.matches(row("가상","","",List.of(round("77","2026-12-08T15:00:00Z"))),q,scope)).isFalse();
        assertThat(SheetMatcher.matches(row("가상","","",List.of(round("77","2026-12-07T14:59:59Z"),round("88","2026-12-08T00:00:00Z"))),q,scope)).isFalse();
        assertThat(q.withPage(50,25).withColumns(List.of()).assignment()).isEqualTo(q.assignment());
    }
    @Test void findingPeriodIncludesAnImportWithoutAssignmentTimeAndExcludesOtherFindingDays(){
        var day=LocalDate.of(2026,12,10);
        var q=new SheetQuery(null,null,null,null,null,day,day,null,null,null,null,null,null,null,false,"id",true,0,25)
                .withAssignment(new SheetAssignmentQuery("77",null,null,null));
        var imported=new SheetRow(1,null,"1차","2026-12-10","부재","가상 대상",null,"가상 인도",null,null,"","","","","","",null,"",null,"",null,
                List.of(new RoundEntry("1","1차",null,"가상 콜링자","77",null)),1,false,null,null,null,null);
        assertThat(SheetMatcher.matches(imported,q,scope)).isTrue();
        assertThat(SheetMatcher.matches(row("다른 찾기일","","",List.of(round("77","2026-12-10T00:00:00Z"))),q,scope)).isFalse();
        assertThat(q.assignment().from()).isNull();
        assertThat(q.assignment().to()).isNull();
        assertThat(q.withPage(25,25).foundFrom()).isEqualTo(day);
    }
    @Test void notesDoNotMakeAnOldAssignmentLookNew(){
        var repo=new com.smoa.callingsheet.memory.MemoryCallingSheetRepository(mock(com.smoa.records.RecordRepository.class));
        var first=new com.smoa.audit.AuditStamp("fixture","가상","127.0.0.1",java.time.LocalDateTime.parse("2026-12-07T15:00:00"));
        var later=new com.smoa.audit.AuditStamp("fixture","가상","127.0.0.1",java.time.LocalDateTime.parse("2026-12-08T15:00:00"));
        var created=repo.insert(new CallingSheetRepository.NewSheet(Map.of(SheetField.TARGET_NAME,"가상"),List.of(round("77",null))),id->CallingSheetRepository.Secrets.NONE,first);
        repo.update(created.id(),new CallingSheetRepository.Update(Map.of(SheetField.NOTES,"가상 메모"),List.of(),List.of(),false,null,false,null),1,scope,later);
        assertThat(repo.raw(created.id()).orElseThrow().rounds().getFirst().assignedAt()).isEqualTo("2026-12-07T15:00:00Z");
        repo.update(created.id(),new CallingSheetRepository.Update(Map.of(),List.of(round("88",null)),List.of(),false,null,false,null),2,scope,later);
        assertThat(repo.raw(created.id()).orElseThrow().rounds().getFirst().assignedAt()).isEqualTo("2026-12-08T15:00:00Z");
    }

    @Test void ambiguousRosterNamesAreNeverAutomaticallyChosen(){
        var repo=mock(CallingSheetRepository.class);
        when(repo.selfMember(anyString(),anyString(),any())).thenCallRealMethod();
        when(repo.members(eq("가상"),any(),eq(200))).thenReturn(List.of(new CallingSheetRepository.Lookup("77","가상","1",null,null),new CallingSheetRepository.Lookup("88","가상","2",null,null)));
        assertThat(repo.selfMember("account","가상",scope)).isEmpty();
    }
    @Test void mineIdentityComesFromSessionAndReadOnlyCanChooseScopedMember(){
        var repo=mock(CallingSheetRepository.class);
        when(repo.selfMember(anyString(),anyString(),any())).thenReturn(Optional.empty());
        var grant=new AccessGrant(new Account("session-id","login","가상","pkg","unused",true,1),"pkg","가상",true,false,Map.of("callingSheet",new ActionPermission(true,true,false,true)),Map.of(),DataScope.all());
        var unit=new UnitOfWork(){public <T>T execute(java.util.function.Supplier<T> work){return work.get();}};
        var service=new CallingSheetService(repo,new MemoryReferenceRepository(),mock(AccountRepository.class),mock(ContactVault.class),unit);
        var parsed=service.parseQuery(grant,Map.of("mine","true","mineUserId","spoofed","assignedFrom","2026-12-08","assignedTo","2026-12-08"),true);
        assertThat(parsed.assignment().userId()).isEqualTo("session-id");
        service.members(grant,"가상",20);verify(repo).members(eq("가상"),any(),eq(20));
        service.members(grant,"가상",9999);verify(repo).members(eq("가상"),any(),eq(500));
        assertThatThrownBy(()->service.parseQuery(grant,Map.of("callerEmployeeId","outside"),true)).isInstanceOf(com.smoa.common.ApiException.class);
        assertThatThrownBy(()->service.parseQuery(grant,Map.of("assignedFrom","2026-12-09","assignedTo","2026-12-08"),true)).isInstanceOf(com.smoa.common.ApiException.class);
    }

    @Test void regularProgressUsesOnlyPopulatedRoundsOneThroughFiveWithoutChangingTheStoredSheet() {
        var base = row("대상", "인도", "", List.of(
                new RoundEntry("2", "2차", null, "담당"),
                new RoundEntry("5", "5차", null, " "),
                new RoundEntry("001", "당일", null, "담당"),
                new RoundEntry("4", "4차", null, "담당")));
        var projected = base.withNotionStatus();
        assertThat(projected.callStatus()).isEqualTo("4차");
        assertThat(base.callStatus()).isEqualTo("NEW");
        assertThat(row("가상", "", "", List.of()).withNotionStatus().callStatus()).isEqualTo("0차");
        var filter = query().withNotion(true).withAssignment(SheetAssignmentQuery.NONE)
                .withNames(null, null).withPage(0, 25)
                .withColumns(List.of(new SheetColumnFilter("callStatus", null, List.of("4차"), false)));
        assertThat(filter.notion()).isTrue();
        assertThat(SheetMatcher.matches(projected, filter, scope)).isTrue();
        assertThat(SheetMatcher.matches(base, filter, scope)).isFalse();
    }

    @Test void projectedStatusCombinesHistoricalAndAssignedRoundsWhileKeepingTheMostRecentResult() {
        var base = row("가상", "", "", List.of(new RoundEntry("1", "1차", null, "가상 담당")));
        String migrated = """
                {"f":{"_notionRounds":{"v":1,"r":{"1":"부재","4":"재콜","5":"  ","001":"당일","EXTRA":"기타"}}}}
                """;
        var imported = base.with(Map.of(SheetField.CALL_RESULT, "최신 결과"), null,
                false, null, true, migrated, 1, null, "3");
        assertThat(imported.latestCompletedRound()).isEqualTo("4");
        assertThat(imported.withProgressStatus(false).callStatus()).isEqualTo("4차");
        assertThat(imported.withNotionStatus().callStatus()).isEqualTo("4차");
        assertThat(imported.withNotionStatus().callResult()).isEqualTo("최신 결과");
        assertThat(RoundEntry.pending(imported)).isFalse();
        var fifth = imported.with(Map.of(), List.of(new RoundEntry("5","5차", null, "", "12")),
                false, null, false, null, 2, null);
        assertThat(fifth.withNotionStatus().callStatus()).isEqualTo("5차");
        assertThat(fifth.linkedRound()).isEqualTo("3");
        assertThat(RoundEntry.pending(fifth)).isTrue();
        var callOnly = imported.with(Map.of(), List.of(), false, null, true, null, 2, null);
        assertThat(callOnly.withNotionStatus().callStatus()).isEqualTo("3차");
        assertThat(callOnly.withProgressStatus(false).callStatus()).isEqualTo("3차");
        assertThat(callOnly.rounds()).isEmpty();
    }

    @Test void notionSearchIncludesDatesAndTopicButHonorsScope() {
        var row = row("가상", "", "", List.of()).with(Map.of(SheetField.CONSULT_TOPIC, "주제"), null, false, null, false, null, 1, null);
        var q = new SheetQuery("2020-01",null,null,null,null,null,null,null,null,null,null,null,null,null,false,"id",true,0,25)
                .withNotion(true).withColumns(List.of(new SheetColumnFilter("consultTopic", null, List.of("주제"), false)));
        assertThat(SheetMatcher.matches(row, q, scope)).isTrue();
        assertThat(SheetMatcher.matches(row, q.withNotion(false), scope)).isFalse();
        assertThat(SheetMatcher.matches(row, q, new ScopeSpec(false, Set.of()))).isFalse();
    }
}
