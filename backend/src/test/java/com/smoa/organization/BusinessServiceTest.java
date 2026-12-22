package com.smoa.organization;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeEach;
import org.mockito.ArgumentCaptor;

import com.fasterxml.jackson.databind.node.DoubleNode;
import com.fasterxml.jackson.databind.node.IntNode;
import com.fasterxml.jackson.databind.node.NullNode;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.analysis.AnalysisData;
import com.smoa.analysis.DatabaseAnalysis;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.organization.BusinessService.Filters;
import com.smoa.organization.BusinessWriteService.GoalPeriodInput;
import com.smoa.organization.BusinessWriteService.MemberUsage;
import com.smoa.organization.persistence.BusinessMapper;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.ReferenceRepository;
import com.smoa.records.RecordRepository;
import com.smoa.scope.ScopeEnforcer;

class BusinessServiceTest {
    private static final DistrictKey DISTRICT = new DistrictKey("R1", "D1");
    private final BusinessMapper mapper = mock(BusinessMapper.class);
    private final ReferenceRepository reference = mock(ReferenceRepository.class);
    private final LibraryContext library = mock(LibraryContext.class);
    private final DatabaseAnalysis database = mock(DatabaseAnalysis.class);
    private final RegionalActivityStore regionalStore = mock(RegionalActivityStore.class);
    private final BusinessService service = new BusinessService(mapper, library, new ScopeEnforcer(reference), reference, database, regionalStore);

    @BeforeEach
    void activitySettings() {
        when(regionalStore.readRules()).thenReturn(new RegionalActivityStore.Rules(Map.of(), Map.of()));
    }

    @Test
    void 기간_조회는_구역을_복합키로_제한하고_현재_명부의_가장_높은_일별_활동을_집계한다() {
        when(library.id()).thenReturn("test-library");
        when(reference.activeDistricts()).thenReturn(Set.of(DISTRICT, new DistrictKey("R2", "D1")));
        when(mapper.selectOrganizationMembers(anyMap())).thenReturn(List.of(
                member("m1", "첫번째"), member("m2", "두번째")));
        when(mapper.selectRegionalRecords(anyMap())).thenReturn(List.of(
                record("m1", "8", "2026-11-14", 3), record("m1", "7", "2026-11-13", 1),
                record("retired", "6", "2026-11-13", 2)));
        var response = service.regionalActivity(grant(), filters("R1", "D1", "2026-10-15", "2026-11-15", "range"));
        assertThat(rows(response)).hasSize(2);
        assertThat(rows(response).getFirst()).containsEntry("id", "7").containsEntry("statusName", "적극적 활동자")
                .containsEntry("memberName", "첫번째");
        assertThat(rows(response).getLast()).containsEntry("memberId", "m2").containsEntry("statusName", "미기록");
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, Object>> arguments = ArgumentCaptor.forClass(Map.class);
        verify(mapper).selectRegionalRecords(arguments.capture());
        assertThat(arguments.getValue()).containsEntry("libraryId", "test-library").containsEntry("districts", Set.of(DISTRICT))
                .containsEntry("activityFrom", "20261001").containsEntry("activityTo", "20261130");
        assertThat((RegionalActivityReport.Tally) response.get("period")).extracting(RegionalActivityReport.Tally::active).isEqualTo(1);
        assertThat(((RegionalActivityReport.PeriodText) response.get("weekly")).text()).contains("이번 주 기록이 없어");
        assertThatThrownBy(() -> service.regionalActivity(grant(), filters("R2", "D1", null, null, "all")))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("OUT_OF_SCOPE");
    }

    @Test
    void 월별_조회는_마지막_일별_기록이_우선이고_미분류와_전월_미기록을_분리한다() {
        when(reference.activeDistricts()).thenReturn(Set.of(DISTRICT));
        when(mapper.selectOrganizationMembers(anyMap())).thenReturn(List.of(
                member("1", "테스트"), member("2", "테스트2")));
        when(mapper.selectRegionalRecords(anyMap())).thenReturn(List.of(
                Map.of("id", "20261128:1", "memberId", "1", "statusCode", "AT9", "configuredStatusName", "기타 활동",
                        "date", "2026-11-28", "month", "2026-11", "regionCode", "R1", "districtCode", "D1"),
                record("2", "20261125:2", "2026-11-25", 4), record("2", "20261122:2", "2026-11-22", 1)));
        when(mapper.selectCodes(anyMap())).thenReturn(List.of(Map.of("groupCode", "AT01", "code", "AT1", "name", "코드 활동명")));
        var response = service.regionalActivity(grant(), new Filters("R1", "D1", null, null, null, null, "month",
                "2026-11", null, null, null, null, null, null));
        assertThat(response).containsEntry("unknownCount", 1);
        assertThat(rows(response).getFirst()).containsEntry("statusName", "미분류 · 기타 활동").containsEntry("editable", true);
        assertThat(rows(response).getLast()).containsEntry("statusName", "비활동자").containsEntry("id", "20261125:2");
        var current = (RegionalActivityReport.Tally) response.get("current");
        var previous = (RegionalActivityReport.Tally) response.get("previous");
        assertThat(current.recorded()).isEqualTo(1);
        assertThat(previous.recorded()).isZero();
        assertThat(previous.activeRate()).isNull();
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, Object>> arguments = ArgumentCaptor.forClass(Map.class);
        verify(mapper).selectRegionalRecords(arguments.capture());
        assertThat(arguments.getValue()).containsEntry("activityFrom", "20261001").containsEntry("activityTo", "20261130");
    }

    @Test
    void 일별_조회는_해당_날짜의_소속을_적용한다() {
        when(reference.activeDistricts()).thenReturn(Set.of(DISTRICT));
        service.regionalActivity(grant(), new Filters("R1", "D1", null, null, null, null, "day", null, "2026-11-04",
                null, null, null, null, null));
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, Object>> arguments = ArgumentCaptor.forClass(Map.class);
        verify(mapper, times(2)).selectOrganizationMembers(arguments.capture());
        assertThat(arguments.getAllValues().getLast()).containsEntry("memberAsOf", "20261104");
    }

    @Test
    void 두_달_기록이_있을_때만_전환이며_날짜_없는_기록은_백업으로_남는다() {
        when(reference.activeDistricts()).thenReturn(Set.of(DISTRICT));
        when(mapper.selectOrganizationMembers(anyMap())).thenReturn(List.of(member("1", "공통"), member("2", "신규")));
        when(mapper.selectRegionalRecords(anyMap())).thenReturn(List.of(
                record("1", "20261128:1", "2026-11-28", 1), record("1", "20261013:1", "2026-10-13", 4),
                record("2", "20261122:2", "2026-11-22", 2)));
        when(regionalStore.monthRows(any(), any(), any())).thenReturn(List.of(
                Map.of("id", "M202611:1", "memberId", "1", "month", "2026-11", "regionCode", "R1",
                        "districtCode", "D1", "status", 4, "version", "old-version")));
        var response = service.regionalActivity(grant(), new Filters("R1", "D1", null, null, null, null,
                "month", "2026-11", null, null, null, null, null, null));
        assertThat((List<?>) response.get("changes")).hasSize(1);
        assertThat((List<?>) response.get("entered")).hasSize(1);
        assertThat((List<?>) response.get("missing")).isEmpty();
        assertThat((List<?>) response.get("undatedRecords")).hasSize(1);
        assertThat(rows(response).getFirst()).containsEntry("status", 1);
    }

    @Test
    void dashboardCoverageUsesStrongestScopedStatusAndTheEligibleCurrentRoster() {
        when(reference.activeDistricts()).thenReturn(Set.of(DISTRICT, new DistrictKey("R2", "D1")));
        when(regionalStore.readRules()).thenReturn(new RegionalActivityStore.Rules(
                Map.of(DISTRICT, Map.of("옛이름", "제외")), Map.of(DISTRICT, Set.of("제외"))));
        when(mapper.selectOrganizationMembers(anyMap())).thenReturn(List.of(
                member("1", "테스트"), member("2", "테스트2"), member("3", "옛이름"),
                Map.of("id", "4", "name", "테스트4", "useInd", "N", "regionCode", "R1", "districtCode", "D1")));
        var excludedSnapshot = new java.util.LinkedHashMap<>(record("2", "20261014:2", "2026-10-14", 1));
        excludedSnapshot.put("memberName", "옛이름");
        when(mapper.selectRegionalRecords(anyMap())).thenReturn(List.of(
                record("1", "20261128:1", "2026-11-28", 4), record("1", "20261118:1", "2026-11-18", 1),
                record("1", "20261013:1", "2026-10-13", 4), record("3", "20261120:3", "2026-11-20", 1),
                record("4", "20261120:4", "2026-11-20", 1), excludedSnapshot));
        when(regionalStore.monthRows(any(), any(), any())).thenReturn(List.of(
                Map.of("id", "M202611:2", "memberId", "2", "month", "2026-11", "regionCode", "R1", "districtCode", "D1", "status", 2),
                Map.of("id", "M202610:2", "memberId", "2", "month", "2026-10", "regionCode", "R2", "districtCode", "D1", "status", 1)));

        var month = service.dashboardRegionalActivity(grant(), filters("R1", "D1", "2026-11-01", "2026-11-30", null),
                LocalDate.of(2026, 10, 1), LocalDate.of(2026, 10, 31), true);
        assertThat(month.activeRoster()).extracting(AnalysisData.Member::id).containsExactly("1", "2", "3");
        assertThat(month.inactiveRoster()).extracting(AnalysisData.Member::id).containsExactly("4");
        assertThat(month.current()).isEqualTo(new BusinessService.ActivityCoverage(2, 0, 0));
        assertThat(month.previous()).isEqualTo(new BusinessService.ActivityCoverage(0, 1, 1));
        verify(mapper).selectRegionalRecords(org.mockito.ArgumentMatchers.argThat(criteria ->
                "20261001".equals(criteria.get("activityFrom")) && "20261130".equals(criteria.get("activityTo"))
                && "R1".equals(criteria.get("regionCode")) && "D1".equals(criteria.get("districtCode"))));

        var week = service.dashboardRegionalActivity(grant(), filters("R1", "D1", "2026-11-22", "2026-11-28", null),
                LocalDate.of(2026, 11, 15), LocalDate.of(2026, 11, 21), false);
        assertThat(week.current()).isEqualTo(new BusinessService.ActivityCoverage(0, 1, 1));
        assertThat(week.previous()).isEqualTo(new BusinessService.ActivityCoverage(1, 0, 1));
    }

    private static Map<String, Object> member(String id, String name) {
        return Map.of("id", id, "name", name, "useInd", "Y", "regionCode", "R1", "districtCode", "D1");
    }

    private static Map<String, Object> record(String member, String id, String date, int status) {
        return Map.of("memberId", member, "id", id, "date", date, "month", date.substring(0, 7),
                "status", status, "regionCode", "R1", "districtCode", "D1");
    }

    @Test
    void 목표는_설정된_단계만_표시하고_0건과_미설정을_구분한다() {
        when(library.id()).thenReturn("test-library");
        when(reference.activeDistricts()).thenReturn(Set.of(DISTRICT, new DistrictKey("R2", "D1")));
        when(mapper.selectCodes(anyMap())).thenReturn(List.of(Map.of("groupCode", "JD01", "code", "CA", "name", "찾A")));
        when(mapper.selectGoals(anyMap())).thenReturn(List.of(Map.of(
                "id", "1", "regionCode", "R1", "districtCode", "D1", "from", "20261101", "to", "20261130",
                "CA", 2, "MP", 0)));
        when(database.goalAttainments(any(), any(), any())).thenReturn(List.of(
                new AnalysisData.GoalAttainment("CA", LocalDate.of(2026, 11, 2), "R1", "D1", null, 1),
                new AnalysisData.GoalAttainment("CA", LocalDate.of(2026, 11, 2), "R2", "D1", null, 5),
                new AnalysisData.GoalAttainment("CA", LocalDate.of(2026, 10, 31), "R1", "D1", null, 5)));
        var response = service.goals(grant(), filters(null, null, null, null, null));
        assertThat(rows(response)).hasSize(2);
        assertThat(rows(response).getFirst()).containsEntry("id", "1-MP").containsEntry("target", 0L)
                .containsEntry("actual", 0L).containsEntry("rate", null);
        assertThat(rows(response).getLast()).containsEntry("id", "1-CA").containsEntry("actual", 1L)
                .containsEntry("stageName", "찾A").containsEntry("shortfall", 1L).containsEntry("rate", 50.0);
    }

    @Test
    @SuppressWarnings("unchecked")
    void 기간_목표는_단계_필터와_관계없이_한_행과_모든_단계_값을_제공한다() {
        when(reference.activeDistricts()).thenReturn(Set.of(DISTRICT));
        when(mapper.selectCodes(anyMap())).thenReturn(List.of(
                Map.of("groupCode", "JD01", "code", "CB", "name", "찾B", "sortOrder", 10),
                Map.of("groupCode", "JD01", "code", "CA", "name", "찾A", "sortOrder", 2)));
        when(mapper.selectGoals(anyMap())).thenReturn(List.of(
                Map.of("id", "1", "regionCode", "R1", "districtCode", "D1", "from", "20261101", "to", "20261130",
                        "version", "checked", "CB", 5, "CA", 0)));
        when(database.goalAttainments(any(), any(), any())).thenReturn(List.of(
                new AnalysisData.GoalAttainment("CB", LocalDate.of(2026, 11, 2), "R1", "D1", null, 2)));
        var filters = new Filters(null, null, null, null, null, "CA", null, null, null, null, null, null, null, null);
        var response = service.goals(grant(), filters);
        assertThat(rows(response)).singleElement().satisfies(row -> assertThat(row).containsEntry("id", "1-CA"));
        var periods = (List<Map<String, Object>>) response.get("periods");
        assertThat(periods).singleElement().satisfies(period -> {
            assertThat(period).containsEntry("id", "1").containsEntry("version", "checked");
            var targets = (Map<String, Long>) period.get("targets");
            assertThat(targets).hasSize(9).containsEntry("CB", 5L).containsEntry("CA", 0L).containsEntry("SD", null);
            assertThat((Map<String, Long>) period.get("actuals")).containsEntry("CB", 2L);
            assertThat(new java.util.ArrayList<>(targets.keySet()).indexOf("CA"))
                    .isLessThan(new java.util.ArrayList<>(targets.keySet()).indexOf("CB"));
        });
    }

    @Test
    @SuppressWarnings("unchecked")
    void 기간_목표_입력은_여러_단계를_한_번에_저장하고_기존_행은_버전을_검증한다() {
        when(reference.isActive(DISTRICT)).thenReturn(true);
        when(reference.activeDistricts()).thenReturn(Set.of(DISTRICT));
        var write = new BusinessWriteService(mapper, service, mock(RecordsMapper.class), mock(RecordRepository.class),
                library, new ScopeEnforcer(reference), mock(com.smoa.dailyevangelism.DailyEvangelismService.class));
        var input = new GoalPeriodInput("R1", "D1", "1B", LocalDate.of(2026, 11, 2), LocalDate.of(2026, 11, 8),
                Map.of("CB", IntNode.valueOf(8), "MP", IntNode.valueOf(0), "SD", NullNode.getInstance()), "version");
        when(mapper.insertGoal(anyMap())).thenAnswer(call -> {
            call.<Map<String, Object>>getArgument(0).put("newGoalId", 7L);
            return 1;
        });
        assertThat(write.saveGoalPeriod(grant(), null, input)).containsEntry("id", "7");
        ArgumentCaptor<Map<String, Object>> inserted = ArgumentCaptor.forClass(Map.class);
        verify(mapper).insertGoal(inserted.capture());
        assertThat(inserted.getValue()).containsEntry("className", "1B").containsEntry("goalType", "BAN")
                .containsEntry("targets", Map.of("CB", 8L, "MP", 0L));

        when(mapper.selectMatchingGoalPeriods(anyMap())).thenReturn(List.of(Map.of("id", "7", "version", "stale", "CB", 8L)));
        assertThatThrownBy(() -> write.saveGoalPeriod(grant(), "7", input))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("WRITE_CONFLICT");
        assertThatThrownBy(() -> write.saveGoalPeriod(grant(), null, input))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("GOAL_DUPLICATE");
        verify(mapper, never()).updateGoalPeriod(anyMap());

        when(mapper.selectMatchingGoalPeriods(anyMap())).thenReturn(List.of(Map.of("id", "7", "version", "version", "CB", 8L)));
        when(mapper.updateGoalPeriod(anyMap())).thenReturn(1);
        assertThat(write.saveGoalPeriod(grant(), "7", input)).containsEntry("id", "7");
        ArgumentCaptor<Map<String, Object>> updated = ArgumentCaptor.forClass(Map.class);
        verify(mapper).updateGoalPeriod(updated.capture());
        assertThat(updated.getValue()).containsEntry("id", "7").containsEntry("version", "version")
                .containsEntry("targets", Map.of("CB", 8L, "MP", 0L));
    }

    @Test
    @SuppressWarnings("unchecked")
    void 기간_목표_전체_복사는_권한_구역에_입력한_단계만_반영한다() {
        var other = new DistrictKey("R2", "D1");
        when(reference.activeDistricts()).thenReturn(Set.of(DISTRICT, other));
        when(reference.isActive(DISTRICT)).thenReturn(true);
        when(reference.districts()).thenReturn(List.of(new com.smoa.reference.District(DISTRICT, "허용", true),
                new com.smoa.reference.District(other, "권한 밖", true)));
        when(reference.displayCodes("PS02")).thenReturn(Map.of("0B", "0반", "1B", "1반", "2B", "2반"));
        when(mapper.selectMatchingGoalPeriods(anyMap())).thenReturn(List.of(Map.of("id", "7", "version", "current", "MP", 8L)));
        when(mapper.updateGoalPeriod(anyMap())).thenReturn(1);
        var write = new BusinessWriteService(mapper, service, mock(RecordsMapper.class), mock(RecordRepository.class),
                library, new ScopeEnforcer(reference), mock(com.smoa.dailyevangelism.DailyEvangelismService.class));
        var input = new BusinessWriteService.GoalBatchInput(null, null, null, true, true,
                LocalDate.of(2026, 11, 2), LocalDate.of(2026, 11, 8), Map.of("CB", IntNode.valueOf(5)));
        assertThat(write.copyGoalPeriods(grant(), input)).containsEntry("updated", 2);
        ArgumentCaptor<Map<String, Object>> updated = ArgumentCaptor.forClass(Map.class);
        verify(mapper, times(2)).updateGoalPeriod(updated.capture());
        assertThat(updated.getAllValues()).allSatisfy(row -> assertThat(row).containsEntry("newRegion", "R1")
                .containsEntry("targets", Map.of("MP", 8L, "CB", 5L)));
        assertThat(updated.getAllValues()).extracting(row -> row.get("className")).containsExactlyInAnyOrder("1B", "2B");
    }

    @Test
    @SuppressWarnings("unchecked")
    void 전주_전체_반_복사는_반마다_서로_다른_목표와_0건을_복사한다() {
        when(reference.activeDistricts()).thenReturn(Set.of(DISTRICT));
        when(reference.isActive(DISTRICT)).thenReturn(true);
        when(mapper.selectGoals(anyMap())).thenReturn(List.of(
                Map.of("goalType", "BAN", "regionCode", "R1", "districtCode", "D1", "className", "1B",
                        "from", "20261102", "to", "20261108", "CB", 0L),
                Map.of("goalType", "BAN", "regionCode", "R1", "districtCode", "D1", "className", "2B",
                        "from", "20261102", "to", "20261108", "CB", 8L, "MP", 3L),
                Map.of("goalType", "BAN", "regionCode", "R1", "districtCode", "D1", "className", "3B",
                        "from", "20261101", "to", "20261108", "CB", 45L),
                Map.of("goalType", "GU", "regionCode", "R1", "districtCode", "D1", "from", "20261102",
                        "to", "20261108", "CB", 90L)));
        when(mapper.selectMatchingGoalPeriods(anyMap())).thenReturn(List.of(Map.of("id", "7", "version", "current", "HB", 4L)));
        when(mapper.updateGoalPeriod(anyMap())).thenReturn(1);
        var write = new BusinessWriteService(mapper, service, mock(RecordsMapper.class), mock(RecordRepository.class),
                library, new ScopeEnforcer(reference), mock(com.smoa.dailyevangelism.DailyEvangelismService.class));
        var input = new BusinessWriteService.PreviousGoalInput(null, null, null, true, true, true,
                LocalDate.of(2026, 11, 9), LocalDate.of(2026, 11, 15));
        assertThat(write.copyPreviousGoalPeriods(grant(), input)).containsEntry("matched", 2).containsEntry("updated", 2);
        ArgumentCaptor<Map<String, Object>> updated = ArgumentCaptor.forClass(Map.class);
        verify(mapper, times(2)).updateGoalPeriod(updated.capture());
        assertThat(updated.getAllValues()).allSatisfy(row -> assertThat(row).containsEntry("startDate", "20261109")
                .containsEntry("endDate", "20261115"));
        assertThat(updated.getAllValues().getFirst()).containsEntry("className", "1B").containsEntry("targets", Map.of("CB", 0L, "HB", 4L));
        assertThat(updated.getAllValues().getLast()).containsEntry("className", "2B").containsEntry("targets", Map.of("CB", 8L, "MP", 3L, "HB", 4L));
    }

    @Test
    void 단계_목표에_정수가_아닌_값이_하나라도_있으면_쓰기_전에_거부한다() {
        var write = new BusinessWriteService(mapper, service, mock(RecordsMapper.class), mock(RecordRepository.class),
                library, new ScopeEnforcer(reference), mock(com.smoa.dailyevangelism.DailyEvangelismService.class));
        var input = new GoalPeriodInput("R1", "D1", null, LocalDate.of(2026, 11, 2), LocalDate.of(2026, 11, 8),
                Map.of("CB", IntNode.valueOf(8), "SD", DoubleNode.valueOf(1.5)), null);
        assertThatThrownBy(() -> write.saveGoalPeriod(grant(), null, input))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("INVALID_TARGET");
        verify(mapper, never()).insertGoal(anyMap());
        verify(mapper, never()).updateGoalPeriod(anyMap());
    }

    @Test
    void 구역_현황은_같은_활동자의_시간을_합치고_같은_구역_활동과_찾기만_연결한다() {
        when(reference.activeDistricts()).thenReturn(Set.of(DISTRICT, new DistrictKey("R2", "D1")));
        var analysis = mock(DatabaseAnalysis.class);
        when(analysis.districtMembers(any(), any(), any())).thenReturn(List.of(new AnalysisData.Member("known", "활동자", "R1", "D1")));
        when(analysis.read(any(), any(), eq(LocalDate.of(2026, 11, 12)), eq(true))).thenReturn(new AnalysisData.Rows(List.of(
                finding("R1", "2026-11-13", "09:00"), finding("R1", "2026-11-13", "10:30"),
                finding("R1", "2026-11-12", "12:00"), finding("R2", "2026-11-13", "09:30")), List.of(
                activity("09:10", "10:15", "노방"), activity("09:55", "10:30", "노방"),
                activity("11:00", "12:00", "소셜링"))));
        var service = new RegionDataService(this.service, analysis, new ScopeEnforcer(reference));
        var result = service.overview(grant(), new RegionDataService.Query("2026-11-13", "2026-11-13", null, null, "노방"));
        assertThat(result.total().minutes()).isEqualTo(80);
        assertThat(result.total().matched()).isEqualTo(1);
        assertThat(result.total().findings()).isEqualTo(2);
        assertThat(result.total().previous()).isEqualTo(1);
        assertThat(result.total().both()).isEqualTo(1);
        assertThat(result.total().combined()).isEqualTo(1);
        assertThat(result.hours().get(9).minutes()).isEqualTo(50);
        assertThat(result.hours().get(10).minutes()).isEqualTo(30);
    }

    @Test
    void targetAgeRangeKeepsRosterAndActivityWhileFilteringCurrentAndPreviousFindings() {
        when(reference.activeDistricts()).thenReturn(Set.of(DISTRICT));
        var analysis=mock(DatabaseAnalysis.class);
        when(analysis.districtMembers(any(),any(),any())).thenReturn(List.of(new AnalysisData.Member("known","활동자","R1","D1")));
        var findings=new java.util.ArrayList<AnalysisData.Finding>();
        for(var day:List.of(LocalDate.of(2026,11,13),LocalDate.of(2026,11,12))) {
            for(Integer age:new Integer[]{20,29,30,null}) findings.add(new AnalysisData.Finding(day,java.time.LocalTime.of(10,0),
                    "R1","D1",null,"노방",null,null,"known","활동자",null,null,age,null,null));
        }
        when(analysis.read(any(),any(),eq(LocalDate.of(2026,11,12)),eq(true))).thenReturn(new AnalysisData.Rows(findings,
                List.of(activity("09:00","11:00","노방"))));
        var region=new RegionDataService(service,analysis,new ScopeEnforcer(reference));
        for(boolean unknown:List.of(false,true)) {
            var result=region.overview(grant(),new RegionDataService.Query("2026-11-13","2026-11-13",null,null,"노방",null,null,
                    false,unknown?null:20,unknown?null:29,unknown));
            assertThat(result.total().members()).isEqualTo(1);assertThat(result.total().minutes()).isEqualTo(120);
            assertThat(result.total().matched()).isEqualTo(unknown?1:2);assertThat(result.total().findings()).isEqualTo(unknown?1:2);
            assertThat(result.total().previous()).isEqualTo(unknown?1:2);
        }
    }

    private static AnalysisData.Activity activity(String start, String end, String classification) {
        return new AnalysisData.Activity(LocalDate.of(2026, 11, 13), LocalTime.parse(start), LocalTime.parse(end),
                "R1", "D1", "known", null, "활동자", null, null, null, classification, false);
    }

    private static AnalysisData.Finding finding(String region, String date, String time) {
        return new AnalysisData.Finding(LocalDate.parse(date), LocalTime.parse(time), region, "D1", null, "노방",
                null, null, "known", "활동자");
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> rows(Map<String, Object> response) {
        return (List<Map<String, Object>>) response.get("items");
    }

    @Test
    void wholeClassTargetsAreAvailableOnlyForExplicitClassReportsInOneActiveRegion() {
        when(library.id()).thenReturn("test-library");
        when(reference.activeDistricts()).thenReturn(Set.of(DISTRICT));
        var base=grant();
        var reader=new AccessGrant(base.account(),base.packageId(),base.packageName(),true,false,
                Map.of("classData",new com.smoa.permission.ActionPermission(true,true,false,false)),Map.of(),base.scope());
        var classes=List.of(new com.smoa.analytics.ClassReportScope.ClassKey("R1","1B","1반","1"));
        service.classReportGoals(reader,filters(null,null,"2026-11-01","2026-11-30",null),classes);
        when(reference.activeDistricts()).thenReturn(Set.of(DISTRICT,new DistrictKey("R2","D1")));
        service.classReportGoals(reader,filters(null,null,"2026-11-01","2026-11-30",null),classes);
        service.goals(reader,filters(null,null,"2026-11-01","2026-11-30",null));
        @SuppressWarnings("unchecked") ArgumentCaptor<Map<String,Object>> query=ArgumentCaptor.forClass(Map.class);
        verify(mapper,times(3)).selectGoals(query.capture());
        assertThat(query.getAllValues().get(0)).containsEntry("classReportGoals",classes);
        assertThat(query.getAllValues().get(1)).doesNotContainKey("classReportGoals");
        assertThat(query.getAllValues().get(2)).doesNotContainKey("classReportGoals");
    }

    @Test
    void wholeClassTargetsRequireClassDataReadPermission() {
        assertThatThrownBy(()->service.classReportGoals(grant(),filters(null,null,null,null,null),List.of()))
                .isInstanceOfSatisfying(ApiException.class,e->assertThat(e.code()).isEqualTo("REPORT_ACCESS_DENIED"));
        verify(mapper,never()).selectGoals(anyMap());
    }

    private static final String MEMBER_VERSION = "2026-12-02T00:00:00";
    private static final LocalDate START = LocalDate.of(2026, 12, 1);

    private BusinessWriteService memberWriter(String use, String end) {
        when(reference.activeDistricts()).thenReturn(Set.of(DISTRICT));
        when(reference.hasRosterSort()).thenReturn(true);
        when(mapper.selectOrganizationMembers(anyMap())).thenReturn(List.of(Map.ofEntries(
                Map.entry("id", "1"), Map.entry("name", "가상구성원"), Map.entry("storedCode", "A"),
                Map.entry("regionCode", "R1"), Map.entry("districtCode", "D1"), Map.entry("className", "3"),
                Map.entry("title", "T"), Map.entry("job", "1"), Map.entry("memo", "기존"), Map.entry("rosterSortNo", 7),
                Map.entry("useInd", use), Map.entry("effectiveFrom", "20261201"), Map.entry("effectiveTo", end),
                Map.entry("nextEffectiveFrom", "20270101"), Map.entry("version", MEMBER_VERSION))));
        return new BusinessWriteService(mapper, service, mock(RecordsMapper.class), mock(RecordRepository.class),
                library, new ScopeEnforcer(reference), mock(com.smoa.dailyevangelism.DailyEvangelismService.class));
    }

    @Test
    @SuppressWarnings("unchecked")
    void datedRosterSupportsAllActiveAndInactiveWithoutReturningInternalFields() {
        when(library.id()).thenReturn("test-library");
        when(reference.activeDistricts()).thenReturn(Set.of(DISTRICT));
        when(mapper.selectOrganizationMembers(anyMap())).thenAnswer(call -> {
            Map<String, Object> query = call.getArgument(0);
            assertThat(query).containsEntry("memberAsOf", "20261222").containsEntry("districts", Set.of(DISTRICT));
            var active = Map.<String, Object>of("id", "1", "useInd", "Y");
            var ended = Map.<String, Object>of("id", "2", "useInd", "N", "memo", "hidden", "nextEffectiveFrom", "20270101");
            return Boolean.TRUE.equals(query.get("strictRosterDate")) ? List.of(active) : List.of(active, ended);
        });
        for (String use : List.of("", "Y", "N")) {
            var query = new Filters(null, null, null, null, null, null, null, null, null, null, null, null, use, null);
            var result = service.organization(grant(), query, null, LocalDate.of(2026, 12, 22));
            var members = (List<Map<String, Object>>) result.get("members");
            assertThat(members).extracting(row -> row.get("useInd"))
                    .containsExactlyElementsOf(use.isEmpty() ? List.of("Y", "N") : List.of(use));
            assertThat(members).allSatisfy(row -> assertThat(row).doesNotContainKeys("memo", "nextEffectiveFrom"));
        }
    }

    @Test
    void disablingEndsTheSelectedMembershipOnThePrecedingDay() {
        var write = memberWriter("Y", "20261231");
        when(mapper.updateMembershipEnd(anyMap())).thenAnswer(call -> {
            Map<String, Object> row = call.getArgument(0);
            assertThat(row).containsEntry("districts", Set.of(DISTRICT)).containsEntry("memberAsOf", "20261222")
                    .containsEntry("id", "1").containsEntry("effectiveFrom", "20261201").containsEntry("revisedEnd", "20261221");
            return 1;
        });
        write.changeMemberUsage(grant(), "1", new MemberUsage("N", START.plusDays(21), START, MEMBER_VERSION));
        verify(mapper).updateMembershipEnd(anyMap());
        verify(mapper, never()).insertMember(anyMap());
    }

    @Test
    void resumingAfterAGapPreservesMetadataAndStopsBeforeTheNextTransfer() {
        var write = memberWriter("N", "20261210");
        when(mapper.insertMember(anyMap())).thenAnswer(call -> {
            Map<String, Object> row = call.getArgument(0);
            assertThat(row).containsEntry("id", "1").containsEntry("memberAsOf", "20261222")
                    .containsEntry("newEffectiveTo", "20261231").containsEntry("newRegion", "R1")
                    .containsEntry("newDistrict", "D1").containsEntry("code", "A").containsEntry("className", "3")
                    .containsEntry("title", "T").containsEntry("job", "1").containsEntry("memo", "기존")
                    .containsEntry("rosterSort", true).containsEntry("rosterSortNo", 7);
            return 1;
        });
        write.changeMemberUsage(grant(), "1", new MemberUsage("Y", START.plusDays(21), START, MEMBER_VERSION));
        verify(mapper).insertMember(anyMap());
        verify(mapper, never()).updateMembershipEnd(anyMap());
    }

    @Test
    void reactivatingOnTheFirstInactiveDayRestoresTheExistingPeriod() {
        var write = memberWriter("N", "20261221");
        when(mapper.updateMembershipEnd(anyMap())).thenReturn(1);
        write.changeMemberUsage(grant(), "1", new MemberUsage("Y", START.plusDays(21), START, MEMBER_VERSION));
        verify(mapper).updateMembershipEnd(org.mockito.ArgumentMatchers.argThat(row ->
                "20261231".equals(row.get("revisedEnd")) && "20261201".equals(row.get("effectiveFrom"))));
        verify(mapper, never()).insertMember(anyMap());
    }

    @Test
    void usageCannotChangeAnotherPeriodStaleStateOrOverlappingDates() {
        var write = memberWriter("Y", "20261231");
        for (var request : List.of(new MemberUsage("N", START, START, MEMBER_VERSION),
                new MemberUsage("Y", START.plusDays(1), START, MEMBER_VERSION),
                new MemberUsage("N", START.plusDays(1), START.minusMonths(1), MEMBER_VERSION),
                new MemberUsage("N", START.plusDays(1), START, "stale"),
                new MemberUsage("N", null, START, MEMBER_VERSION))) {
            assertThatThrownBy(() -> write.changeMemberUsage(grant(), "1", request)).isInstanceOf(ApiException.class);
        }
        memberWriter("N", "20261210");
        when(mapper.countMembershipOverlap(anyMap())).thenReturn(1);
        assertThatThrownBy(() -> write.changeMemberUsage(grant(), "1",
                new MemberUsage("Y", START.plusDays(21), START, MEMBER_VERSION))).isInstanceOf(ApiException.class);
        verify(mapper, never()).updateMembershipEnd(anyMap());
        verify(mapper, never()).insertMember(anyMap());
    }

    private static AccessGrant grant() {
        return new AccessGrant(new Account("account", "user", "검증계정", "pkg", "hash", true, 1),
                "pkg", "패키지", true, false, Map.of(), Map.of(), DataScope.org(List.of(DISTRICT)));
    }

    private static Filters filters(String regionCode, String districtCode, String from, String to, String mode) {
        return new Filters(regionCode, districtCode, from, to, null, null, mode, null, null, null, null, null, null, null);
    }
}
