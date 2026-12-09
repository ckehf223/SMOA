package com.smoa.afterreport;

import static org.assertj.core.api.Assertions.assertThat;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.Test;
import com.smoa.afterreport.AfterReportData.*;
import com.smoa.permission.DistrictKey;

class AfterReportAnalysisTest {
    private final List<String> questions=List.of("가상 항목1","가상 항목2","가상 항목3","가상 항목4");
    private Row row(String id,Role role,String place,String slot,long findings,List<TimeRange> ranges,String opinion) {
        return new Row(id,new ReportKey(LocalDate.of(2026,12,8),slot,new DistrictKey("R1","D1"),role),
                new Payload(place,"가상 이름",ranges,findings,role==Role.ORGANIZER?3L:null,
                        role==Role.ORGANIZER?1L:null,null,role==Role.ORGANIZER?Arrays.asList(true,false,null,true):null,
                        role==Role.ORGANIZER?opinion:null,role==Role.PARTICIPANT?List.of(1,2,3,2):null,
                        role==Role.PARTICIPANT?opinion:null),"2026-12-08T00:00:00Z");
    }
    @Test void roleMetricsAndAllTimeSegmentsAreKeptSeparate() {
        var a=new AfterReportAnalysis(questions,questions);
        a.add(row("M1",Role.ORGANIZER,"가상 장소","1타임",5,List.of(new TimeRange("09:00","10:30")),"도구 준비와 역할 공유"));
        a.add(row("P1",Role.PARTICIPANT,"가상 장소","1타임",2,List.of(new TimeRange("09:00","09:30"),new TimeRange("10:00","10:20")),"콜링 후속 연락"));
        a.add(row("P2",Role.PARTICIPANT,"다른 장소","2타임",0,List.of(new TimeRange("11:00","11:30")),"독자 의견"));
        var r=a.result();
        assertThat(r.overview().organizerMinutes()).isEqualTo(90);
        assertThat(r.overview().participantMinutes()).isEqualTo(80);
        assertThat(r.overview().organizerPersonalFindings()).isEqualTo(1);
        assertThat(r.overview().personalFindingReports()).isEqualTo(1);
        assertThat(r.overview().zeroFindingParticipantReports()).isEqualTo(1);
        assertThat(r.locations().getFirst().organizerFindings()).isEqualTo(5);
        assertThat(r.locations().getFirst().participantFindings()).isEqualTo(2);
        assertThat(r.locations().getFirst().participantMinutes()).isEqualTo(50);
        assertThat(r.slots()).hasSize(2);
        assertThat(r.organizerChecklist().get(0).yesRate()).isEqualTo(100.0);
        assertThat(r.organizerChecklist().get(1).no()).isEqualTo(1);
        assertThat(r.organizerChecklist().get(2).unanswered()).isEqualTo(1);
        assertThat(r.organizerChecklist().get(2).yesRate()).isNull();
        assertThat(r.opinions()).hasSize(3);
        assertThat(r.overview().unclassifiedOpinionReports()).isEqualTo(1);
        assertThat(r.opinionThemes()).extracting(OpinionTheme::label).contains("대상자 후속 관리","도구·준비","소통·팀워크");
    }
    @Test void missingTimeAndUnassignedRowsRemainVisibleWithoutFakeRates() {
        var a=new AfterReportAnalysis(questions,questions);
        var base=row("P1",Role.PARTICIPANT,"가상 장소","1타임",4,List.of(),"없음");
        a.add(new Row(base.id(),new ReportKey(base.key().date(),base.key().slot(),null,Role.PARTICIPANT),base.payload(),base.updatedAt()));
        var r=a.result();assertThat(r.overview().missingTimeReports()).isEqualTo(1);
        assertThat(r.overview().unassignedReports()).isEqualTo(1);
        assertThat(r.locations().getFirst().participantTimedReports()).isZero();
        assertThat(r.opinionCount()).isZero();assertThat(r.opinions()).isEmpty();
    }
    @Test void emptyAnalysisHasNoRatesAndExcerptsStayBounded() {
        var a=new AfterReportAnalysis(questions,questions);
        assertThat(a.result().locations()).isEmpty();assertThat(a.result().overview().activeDays()).isZero();
        for(int i=0;i<14;i++)a.add(row("P"+i,Role.PARTICIPANT,"가상 장소","1타임",1,List.of(new TimeRange("09:00","09:30")),"가상 의견".repeat(120)));
        var r=a.result();assertThat(r.opinionCount()).isEqualTo(14);assertThat(r.opinions()).hasSize(12);
        assertThat(r.opinions()).allSatisfy(o->assertThat(o.text().codePointCount(0,o.text().length())).isLessThanOrEqualTo(401));
    }
}
