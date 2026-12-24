package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.*;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import com.smoa.dailyevangelism.DailyEvangelismData.*;

class DailyTargetHistoryCorrectionTest {
    private static final LocalDate FIND=LocalDate.of(2026,11,30),HB=LocalDate.of(2026,12,3),DAY=LocalDate.of(2026,12,13);
    private static Person person() {return new Person(1,101L,"가상대상","가상인도자","1반","HB",FIND,null,null,"MANUAL","1","GC","LB");}
    private static Change stage(LocalDate day,String from,String to) {
        return new Change(day,"1","가상대상","STAGE",from,to,null,"가상인도자","1반",FIND,"GC","LB");
    }
    private static Map<String,Object> fields() {
        var fields=new HashMap<String,Object>();fields.put("habBDate","20261203");fields.put("habADate",null);fields.put("authoritativeStageDates",1);return fields;
    }
    @Test void canceledHigherStageAndBackwardAuditDoNotBecomeANewLowerStageOnTheCorrectionDay() {
        var journal=List.of(stage(HB,"CA","HB"),stage(DAY,"HB","HA"),stage(DAY,"HA","HB"));
        for(var day:List.of(DAY.minusDays(1),DAY,DAY.plusDays(1))) {
            var target=DailyTargetHistory.at(person(),fields(),journal,day);
            assertThat(target.person().stageCode()).isEqualTo("HB");assertThat(target.group()).isEqualTo("KEEP");
        }
        var changes=DailyTargetHistory.effectiveChanges(journal,event->fields());
        assertThat(changes).extracting(Change::action).containsExactly("STAGE","DETAIL");
        assertThat(changes.getLast()).extracting(Change::fromStage,Change::toStage).containsExactly("HA","HB");
        assertThat(journal).extracting(Change::action).containsExactly("STAGE","STAGE","STAGE");
    }
    @Test void missingLegacyMetadataDiffersFromAnExplicitlyClearedOrRescheduledMilestone() {
        var change=stage(DAY,"HB","HA");
        assertThat(DailyTargetHistory.effectiveChange(change,Map.of())).isSameAs(change);
        var cleared=new HashMap<String,Object>();cleared.put("habADate",null);
        assertThat(DailyTargetHistory.effectiveChange(change,cleared)).isNull();
        assertThat(DailyTargetHistory.effectiveChange(change,Map.of("authoritativeStageDates",1))).isNull();
        assertThat(DailyTargetHistory.effectiveChange(change,Map.of("habADate","20261214"))).isNull();
        assertThat(DailyTargetHistory.effectiveChange(change,Map.of("habADate","20261213"))).isSameAs(change);
    }
    @Test void correctionsStayKeepEvenWhenLegacyMilestoneDatesAreUnavailableAndOnlyTheLastDailyCorrectionIsExported() {
        var first=stage(DAY,"HA","HB");var last=stage(DAY,"HB","CA");
        var projected=DailyTargetHistory.at(person(),Map.of(),List.of(stage(HB,"CA","HB"),first),DAY);
        assertThat(projected.person().stageCode()).isEqualTo("HB");assertThat(projected.group()).isEqualTo("KEEP");
        var changes=DailyTargetHistory.effectiveChanges(List.of(first,last),event->Map.of());
        assertThat(changes).singleElement().satisfies(change->{assertThat(change.action()).isEqualTo("DETAIL");assertThat(change.toStage()).isEqualTo("CA");});
    }
    @Test void gospelStepsAreDistinctEvenWithOneSharedDateAndACorrectionBackToC() {
        var bc=stage(DAY,"YD","BC");
        var bb=stage(DAY.plusDays(1),"BC","BB");
        var ba=stage(DAY.plusDays(2),"BB","BA");
        var fields=Map.<String,Object>of("bokshinDate","20261213","canonicalStage","BA");
        assertThat(DailyTargetHistory.effectiveChanges(List.of(bc,bb,ba),change->fields)).containsExactly(bc,bb,ba);
        var master=new Person(1,101L,"가상대상","가상인도자","1반","BA",FIND,null,null,"MANUAL","1","GC","LB");
        for(var event:List.of(bc,bb,ba)) {
            var result=DailyTargetHistory.at(master,fields,List.of(bc,bb,ba),event.date());
            assertThat(result.person().stageCode()).isEqualTo(event.toStage());
            assertThat(result.group()).isEqualTo("NEW");
        }
        assertThat(DailyTargetHistory.effectiveChange(bb,Map.of("bokshinDate","20261213","canonicalStage","BC"))).isNull();
        assertThat(DailyTargetHistory.effectiveChange(stage(bb.date(),"YD","BB"),fields)).isNull();
        assertThat(StageRollback.backward("복B","복C")).isTrue();
        assertThat(StageRollback.cleared("BA","BC",fields,ba.date(),date->fail("복음방 최초일은 보존해야 합니다."))).isEmpty();
        assertThat(StageRollback.cleared("BC","YD",fields,ba.date(),date->assertThat(date).isEqualTo(DAY)))
                .containsOnlyKeys("bokshinDate");
        assertThat(StageRollback.cleared("SD","BA",Map.of("cardReceivedDate","20261214","centerRegisteredDate","20261215"),ba.date(),date->{}))
                .containsOnlyKeys("cardReceivedDate","centerRegisteredDate");
    }

    @Test void configuredAliasesUseTheSameMilestoneAndRegistrationOrLifecycleEventsKeepTheirMeaning() {
        assertThat(DailyTargetHistory.milestoneField("복A")).isEqualTo("bokshinDate");
        assertThat(DailyTargetHistory.milestoneField("센터등록")).isEqualTo("centerRegisteredDate");
        assertThat(DailyTargetHistory.backward(stage(DAY,"BA","BB"))).isTrue();
        assertThat(DailyTargetHistory.stageRank("SC")).isEqualTo(StageRollback.rank("SC"));
        var found=new Change(FIND,"1","가상대상","NEW",null,"CB",null,"가상인도자","1반",FIND,"GC","LB");
        var dropped=new Change(DAY,"1","가상대상","DROP","HB",null,"가상사유","가상인도자","1반",FIND,"GC","LB");
        assertThat(DailyTargetHistory.effectiveChanges(List.of(found,dropped),event->fields())).containsExactly(found,dropped);
    }
    @Test void advancingAgainAfterASameDayRollbackCountsTheFinalArrivalOnlyOnceAndKeepsDifferentStages() {
        var first=stage(DAY,"HB","HA");var backward=stage(DAY,"HA","HB");var last=stage(DAY,"HB","HA");
        var current=new HashMap<String,Object>(fields());current.put("habADate","20261213");
        var journal=List.of(stage(HB,"CA","HB"),first,backward,last,stage(DAY,"HA","YD"));
        current.put("youngTtaDate","20261213");
        var changes=DailyTargetHistory.effectiveChanges(journal,event->current);
        assertThat(changes.stream().filter(event->event.action().equals("STAGE") && event.date().equals(DAY)).map(Change::toStage))
                .containsExactly("HA","YD");
        assertThat(changes.stream().filter(event->event.toStage()!=null && event.toStage().equals("HA"))).containsExactly(last);
        assertThat(changes.stream().filter(event->event.action().equals("DETAIL"))).hasSize(1);
        assertThat(journal).hasSize(5);
    }
    @Test void aLaterBokATransitionUsesItsJournalDateWhileTheSharedBokshinDateKeepsBokBsFirstArrival() {
        var next=DAY.plusDays(1);var bb=stage(DAY,"YD","BB");var ba=stage(next,"BB","BA");
        for(String current:List.of("BA","SC","SD")) {
            assertThat(DailyTargetHistory.effectiveChange(ba,Map.of("bokshinDate","20261213","canonicalStage",current,"authoritativeStageDates",1))).isSameAs(ba);
        }
        assertThat(DailyTargetHistory.effectiveChange(ba,Map.of("bokshinDate","20261213","canonicalStage","BB","authoritativeStageDates",1))).isNull();
        var fields=Map.<String,Object>of("bokshinDate","20261213","authoritativeStageDates",1);
        var master=new Person(1,101L,"가상대상","가상인도자","1반","BA",FIND,null,null,"MANUAL","1","GC","LB");
        var projected=DailyTargetHistory.at(master,fields,List.of(bb,ba),next);
        assertThat(projected.person().stageCode()).isEqualTo("BA");assertThat(projected.group()).isEqualTo("NEW");
        var restored=new Person(1,101L,"가상대상","가상인도자","1반","BB",FIND,null,null,"MANUAL","2","GC","LB");
        var corrected=DailyTargetHistory.at(restored,fields,List.of(bb,ba,stage(next,"BA","BB")),next);
        assertThat(corrected.person().stageCode()).isEqualTo("BB");assertThat(corrected.group()).isEqualTo("KEEP");
    }
}
