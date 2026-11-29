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

    private static AnalysisData.Activity activity(LocalDate day, String start, String end, String region, String job) {
        return new AnalysisData.Activity(day, LocalTime.parse(start), LocalTime.parse(end), region, "D1", "1", null,
                "가상", job, "장소", null, "노방", false, "1반", null);
    }
}
