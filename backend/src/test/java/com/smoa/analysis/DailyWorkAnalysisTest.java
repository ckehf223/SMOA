package com.smoa.analysis;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import com.smoa.analysis.AnalysisData.Activity;
import com.smoa.analysis.AnalysisData.Filter;
import com.smoa.analysis.AnalysisData.Finding;
import com.smoa.analysis.AnalysisData.Rows;
import com.smoa.permission.DistrictKey;
import static org.assertj.core.api.Assertions.assertThat;

class DailyWorkAnalysisTest {
    private final LocalDate day=LocalDate.of(2026,12,2);
    private final Filter filter=new Filter(day,day,null,null,false);
    private final Map<DistrictKey,String> districts=Map.of(new DistrictKey("R","D1"),"지역 / 1구역",new DistrictKey("R","D2"),"지역 / 2구역");
    private Activity activity(String district,String start,String end) {
        return new Activity(day,start==null?null:LocalTime.parse(start),end==null?null:LocalTime.parse(end),"R",district,
                "101",null,"가상 활동자",null,null,null,"소셜링",false,"A",null);
    }
    @Test void overnightSplitCountsOneRecordPerHourAndKeepsDistinctDistrictClasses() {
        var finding=new Finding(day,LocalTime.of(9,30),"R","D1","","지인",day.plusDays(1),null,"101","가상 활동자","A");
        var older=new Finding(day.minusDays(1),null,"R","D2","","지인",day,null,"101","가상 활동자","A");
        var rows=new Rows(List.of(older,finding),List.of(activity("D1","08:30","08:15"),activity("D2","10:30",null),
                activity("D1","06:00","06:00")));
        var report=DailyWorkAnalysis.summarize(filter,rows,districts,Map.of("A","1반"),500);
        assertThat(report.findings()).isOne();
        assertThat(report.activityCount()).isEqualTo(3);
        assertThat(report.groups().get("시간대별")).filteredOn(r->r.label().equals("08시")).singleElement()
                .satisfies(r->{assertThat(r.activities()).isOne();assertThat(r.minutes()).isEqualTo(45L);});
        assertThat(report.groups().get("시간대별")).filteredOn(r->r.label().equals("06시")).singleElement()
                .satisfies(r->assertThat(r.activities()).isOne());
        assertThat(report.groups().get("시간대별")).filteredOn(r->r.label().equals("미입력")).singleElement()
                .satisfies(r->{assertThat(r.missingTime()).isOne();assertThat(r.minutes()).isNull();});
        assertThat(report.groups().get("반별")).extracting(DailyWorkAnalysis.Total::label).containsExactly("지역 / 1구역 / 1반","지역 / 2구역 / 1반");
        assertThat(report.groups().get("개인별")).hasSize(2);
        assertThat(report.workerTotals()).singleElement().satisfies(r->{assertThat(r.activities()).isEqualTo(3);assertThat(r.minutes()).isEqualTo(1425L);});
    }
    @Test void segmentLimitOnlyLimitsDetailsInThatRequest() {
        var rows=new Rows(List.of(),Collections.nCopies(501,activity("D1","09:00","09:30")));
        var screen=DailyWorkAnalysis.summarize(filter,rows,districts,Map.of(),500);
        var export=DailyWorkAnalysis.summarize(filter,rows,districts,Map.of(),Integer.MAX_VALUE);
        assertThat(screen.activityCount()).isEqualTo(501);assertThat(screen.segments()).hasSize(500);
        assertThat(export.segments()).hasSize(501);assertThat(export.groups()).isEqualTo(screen.groups());
    }
}
