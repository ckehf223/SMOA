package com.smoa.memberhistory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.io.ByteArrayInputStream;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;

import com.smoa.access.AccessGrant;
import com.smoa.common.ApiException;
import com.smoa.memberhistory.MemberHistoryService.Member;
import com.smoa.memberhistory.MemberHistoryService.Period;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.District;
import com.smoa.reference.ReferenceRepository;
import com.smoa.scope.ScopeEnforcer;
import com.smoa.settings.SystemSettingsService;

class MemberHistoryServiceTest {
    private static final DistrictKey FIRST = new DistrictKey("R1", "D1");
    private static final DistrictKey OTHER = new DistrictKey("R2", "D1");
    private static final LocalDate TUESDAY = LocalDate.parse("2026-11-24");
    private static final Period WEEK = new Period(TUESDAY.minusDays(1), TUESDAY);
    private static final Period PRIOR = new Period(WEEK.from().minusWeeks(1), WEEK.to().minusWeeks(1));

    private final MemberHistoryMapper mapper = mock(MemberHistoryMapper.class);
    private final AnalyticsMapper analytics = mock(AnalyticsMapper.class);
    private final ReferenceRepository reference = mock(ReferenceRepository.class);
    private final SystemSettingsService settings = mock(SystemSettingsService.class);
    private final MemberHistoryService service = new MemberHistoryService(mapper, analytics, reference,
            new ScopeEnforcer(reference), settings,
            new com.smoa.analytics.ClassReportScope(analytics, reference, new ScopeEnforcer(reference)));

    @Test
    void fullTimeUsesCurrentRosterKeepsZerosAndCombinesPreviousWeekAndHistoricalHoldings() throws Exception {
        var grant = grant(DataScope.org(Set.of(FIRST)), true);
        when(reference.activeDistricts()).thenReturn(Set.of(FIRST, OTHER));
        when(reference.districts()).thenReturn(List.of(new District(FIRST, "1구역", true)));
        when(settings.read(grant)).thenReturn(new SystemSettingsService.View(1, "default", false));
        when(mapper.roster("20261124", List.of(FIRST), false, false)).thenReturn(List.of(
                roster("11", "가상인", true), roster("22", "다른 전일자", true),
                roster("33", "동명이인", true), roster("44", "동명이인", false)));
        when(mapper.hasTargetJournal()).thenReturn(true);
        when(mapper.holdingPeople(any(), any(), eq("20261124"), eq(true), eq(List.of(FIRST)), eq(false))).thenReturn(List.of(
                Map.of("memberId", "11", "findings", "20261123", "findA", "20261124", "stage", "CA"),
                Map.of("memberName", "가상 인", "regionCode", "R1", "districtCode", "D1", "findings", "20261116",
                        "failDate", "20261120"),
                Map.of("memberName", "동명이인", "regionCode", "R1", "districtCode", "D1", "manpik", "20261124"),
                Map.of("memberName", "가상인", "regionCode", "R2", "districtCode", "D1", "findings", "20261124")));

        var report = service.fullTimeAt(grant, "2026-11-26", "R1", "D1", null, TUESDAY);
        assertThat(report.anchor()).isEqualTo(TUESDAY);
        assertThat(report.current()).isEqualTo(WEEK);
        assertThat(report.previous()).isEqualTo(PRIOR);
        assertThat(report.groups()).singleElement().satisfies(team -> {
            assertThat(team.label()).isEqualTo("1구역");
            assertThat(team.totals().members()).isEqualTo(3);
            assertThat(team.rows()).filteredOn(row -> row.id().equals("22")).singleElement()
                    .satisfies(row -> assertThat(row.current()).containsOnly(0));
        });
        assertThat(report.totals().current()).containsExactly(1, 0, 1, 0, 0, 0, 0, 0, 0);
        assertThat(report.totals().previous()).containsExactly(1, 0, 0, 0, 0, 0, 0, 0, 0);
        assertThat(report.totals().holdings()).containsExactly(0, 0, 1, 0, 0, 0, 0, 0, 0);

        try (var book = new XSSFWorkbook(new ByteArrayInputStream(MemberHistoryWorkbook.write(report)))) {
            assertThat(book.getNumberOfSheets()).isEqualTo(3);
            assertThat(book.getSheet("전일자 개인별").getPhysicalNumberOfRows()).isEqualTo(5);
            assertThat(book.getSheet("전일자 개인별").getRow(4).getCell(1).getStringCellValue()).isEqualTo("구역 소계");
            var district = book.getSheet("구역 합계");
            assertThat(district.getRow(1).getCell(1).getNumericCellValue()).isEqualTo(3);
            assertThat(district.getRow(1).getCell(2).getNumericCellValue()).isEqualTo(1);
            assertThat(district.getRow(1).getCell(3).getNumericCellValue()).isEqualTo(1);
        }
    }

    @Test
    void findingDetailsKeepCountsForDatesAgesUnknownValuesAndZeroRecordMembers() throws Exception {
        var rows = List.of(Map.<String, Object>of("memberKey", "id:11", "className", "C1", "day", "2026-11-24",
                "weekday", 1, "age", 23, "hourOfDay", 9, "amount", 2));
        var result = MemberHistoryService.summarizeFindings("classData", WEEK, rows, Map.of(), Map.of("C1", "1반"), null);
        assertThat(result.ages()).containsExactly(new MemberHistoryService.Bucket("23세", 2));
        assertThat(result.classTrends().getFirst().dates()).containsExactly(new MemberHistoryService.Bucket("2026-11-24", 2));
        assertThat(result.classTrends().getFirst().hours()).containsExactly(new MemberHistoryService.Hour(9, 2));
        assertThat(MemberHistoryService.summarizeFindings("memberData", WEEK, rows, Map.of(), Map.of(), "no-events").findings()).isZero();
        try (var book = new XSSFWorkbook(new ByteArrayInputStream(MemberHistoryWorkbook.writeFinding(result)))) {
            assertThat(book.getSheet("반별 일자별 찾기").getRow(1).getCell(2).getNumericCellValue()).isEqualTo(2);
            assertThat(book.getSheet("요일·장소·시간대").getRow(1).getCell(1).getStringCellValue()).isEqualTo("장소 미입력");
        }
    }

    @Test
    void historicHoldingsRespectStageChangesAndNeverCountDropsAsActive() {
        var member = new Member("11", "가상인", "1반", new long[9], new long[9], new long[9]);
        MemberHistoryService.countPerson(Map.of("findings", "20261116", "habB", "20261123", "stage", "SD",
                "eventKind", "STAGE", "eventDate", "20261124", "eventStage", "CA"), member, WEEK, PRIOR, false);
        MemberHistoryService.countPerson(Map.of("findings", "20261123", "failDate", "20261124",
                "eventKind", "DROP", "eventDate", "20261124"), member, WEEK, PRIOR, false);

        assertThat(member.current()).containsExactly(1, 0, 0, 1, 0, 0, 0, 0, 0);
        assertThat(member.previous()).containsExactly(1, 0, 0, 0, 0, 0, 0, 0, 0);
        assertThat(member.holdings()).containsExactly(0, 0, 1, 0, 0, 0, 0, 0, 0);
    }

    @Test
    void weekdaysPreserveMissingPlaceAndHourAndClassCombinesAcrossRegions() {
        var facts = List.of(
                Map.<String, Object>of("regionCode", "R1", "districtCode", "D1", "memberKey", "id:11", "memberName", "가상인",
                        "className", "1반", "weekday", 0, "place", "장소 A", "hourOfDay", 9, "amount", 2),
                Map.<String, Object>of("regionCode", "R2", "districtCode", "D1", "memberKey", "id:22", "memberName", "가상인",
                        "className", "1반", "weekday", 0, "amount", 1),
                Map.<String, Object>of("regionCode", "R2", "districtCode", "D1", "memberKey", "id:22", "memberName", "가상인",
                        "className", "1반", "weekday", 6, "place", "장소 B", "hourOfDay", 22, "amount", 1));
        var all = MemberHistoryService.summarizeFindings("classData", WEEK, facts, Map.of(), Map.of(), null);

        assertThat(all.choices()).singleElement().satisfies(choice -> assertThat(choice.label()).isEqualTo("1반"));
        assertThat(all.findings()).isEqualTo(4);
        assertThat(all.missingPlaces()).isEqualTo(1);
        assertThat(all.missingTimes()).isEqualTo(1);
        assertThat(all.weekdays()).hasSize(7);
        var monday = all.weekdays().getFirst();
        assertThat(monday.label()).isEqualTo("월요일");
        assertThat(monday.findings()).isEqualTo(3);
        assertThat(monday.places()).extracting(MemberHistoryService.Place::label).containsExactly("장소 A", "장소 미입력");
        assertThat(monday.places().getLast().hours().getFirst().hour()).isNull();
        assertThat(all.weekdays().getLast().findings()).isEqualTo(1);

        var members = MemberHistoryService.summarizeFindings("memberData", WEEK, facts,
                Map.of(FIRST, "1지역 / 1구역", OTHER, "2지역 / 1구역"), Map.of(), null);
        assertThat(members.choices()).hasSize(2);
        var firstDistrict = members.choices().stream().filter(choice -> "1지역 / 1구역".equals(choice.district()))
                .findFirst().orElseThrow();
        var only = MemberHistoryService.summarizeFindings("memberData", WEEK, facts, Map.of(), Map.of(), firstDistrict.key());
        assertThat(only.findings()).isEqualTo(2);
        assertThat(only.missingPlaces()).isZero();
    }

    @Test
    void scoreCombinesThreeMilestonesByOriginalPlaceHourAndDay() throws Exception {
        var first = new java.util.HashMap<String, Object>(Map.of("weekday", 0, "place", "가상 장소", "hourOfDay", 10,
                "amount", 2, "findA", 1, "habB", 1, "memberKey", "id:1", "className", "1B"));
        var second = new java.util.HashMap<String, Object>(first);
        second.put("amount", 1); second.put("findA", 1); second.put("habB", 0);
        var missing = Map.<String, Object>of("weekday", 2, "amount", 1, "memberKey", "id:2", "className", "2B");
        for (String program : List.of("memberData", "classData")) {
            var detail = MemberHistoryService.summarizeFindings(program, WEEK, List.of(first, second, missing), Map.of(), Map.of(), null);
            assertThat(detail.scores()).hasSize(2);
            var winner = detail.scores().getFirst();
            assertThat(winner.getScore()).isEqualTo(10);
            assertThat(winner.weekday()).isEqualTo("월요일");
            assertThat(detail.scores().getLast().hour()).isNull();
            try (var book = new XSSFWorkbook(new ByteArrayInputStream(MemberHistoryWorkbook.writeFinding(detail)))) {
                assertThat(book.getSheet("장소·시간대·요일 창출 점수").getRow(1).getCell(6).getNumericCellValue()).isEqualTo(10);
            }
        }
    }

    @Test
    void efficiencyCombinesWeekdaysAcrossTheThreeViewsAndRetainsMissingFindData() throws Exception {
        var first = Map.<String, Object>of("weekday", 0, "place", "가상 장소", "hourOfDay", 10,
                "amount", 2, "findA", 1, "habB", 1, "memberKey", "id:1", "className", "1B");
        var sameSlot = Map.<String, Object>of("weekday", 5, "place", "가상 장소", "hourOfDay", 10,
                "amount", 3, "findA", 2, "habB", 1, "memberKey", "id:2", "className", "1B");
        var otherPlaceUnknownTime = Map.<String, Object>of("weekday", 5, "place", "다른 장소",
                "amount", 1, "findA", 1, "habB", 0, "memberKey", "id:3", "className", "0");
        var unknownPlace = Map.<String, Object>of("weekday", 5, "hourOfDay", 10,
                "amount", 2, "findA", 0, "habB", 0, "memberKey", "id:4", "className", "1B");
        var rows = List.of(first, sameSlot, otherPlaceUnknownTime, unknownPlace);
        var all = MemberHistoryService.summarizeFindings("findingEfficiency", WEEK, rows, Map.of(), Map.of(), null);
        var data = all.efficiency();

        assertThat(all.findings()).isEqualTo(8);
        assertThat(all.choices()).isEmpty();
        assertThat(data.total()).isEqualTo(new MemberHistoryService.EfficiencyTotal(8, 4, 2));
        assertThat(data.placeHours()).containsExactly(new MemberHistoryService.EfficiencyPlaceHour("가상 장소", 10, 5, 3, 2),
                new MemberHistoryService.EfficiencyPlaceHour("장소 미입력", 10, 2, 0, 0),
                new MemberHistoryService.EfficiencyPlaceHour("다른 장소", null, 1, 1, 0));
        assertThat(data.places()).containsExactly(new MemberHistoryService.EfficiencyPlace("가상 장소", 5, 3, 2),
                new MemberHistoryService.EfficiencyPlace("장소 미입력", 2, 0, 0),
                new MemberHistoryService.EfficiencyPlace("다른 장소", 1, 1, 0));
        assertThat(data.hours()).containsExactly(new MemberHistoryService.EfficiencyHour(10, 7, 3, 2),
                new MemberHistoryService.EfficiencyHour(null, 1, 1, 0));

        var byClass = MemberHistoryService.summarizeFindings("classData", WEEK, rows, Map.of(), Map.of(), null);
        assertThat(byClass.efficiency().total()).isEqualTo(new MemberHistoryService.EfficiencyTotal(7, 3, 2));
        var byMember = MemberHistoryService.summarizeFindings("memberData", WEEK, List.of(first), Map.of(), Map.of(), null);
        var selected = MemberHistoryService.summarizeFindings("memberData", WEEK, rows, Map.of(), Map.of(),
                byMember.choices().getFirst().key());
        assertThat(selected.efficiency().total()).isEqualTo(new MemberHistoryService.EfficiencyTotal(2, 1, 1));

        try (var book = new XSSFWorkbook(new ByteArrayInputStream(MemberHistoryWorkbook.writeFinding(all)))) {
            var firstPlaceAndTime = book.getSheet("찾기장소 시간별").getRow(1);
            assertThat(firstPlaceAndTime.getCell(2).getNumericCellValue()).isEqualTo(5);
            assertThat(firstPlaceAndTime.getCell(4).getNumericCellValue()).isEqualTo(0.6);
            assertThat(firstPlaceAndTime.getCell(6).getNumericCellValue()).isEqualTo(0.4);
            assertThat(book.getSheet("찾기장소별").getPhysicalNumberOfRows()).isEqualTo(4);
            assertThat(book.getSheet("찾기시간별").getPhysicalNumberOfRows()).isEqualTo(3);
        }
    }

    @Test
    void standaloneFindingEfficiencyRequiresItsOwnPermissionAndUsesTheGrantedDistricts() {
        when(reference.activeDistricts()).thenReturn(Set.of(FIRST, OTHER));
        assertThatThrownBy(() -> service.findingDetail(grant(DataScope.org(Set.of(FIRST)), true), "findingEfficiency",
                "2026-11-23", "2026-11-29", null, null, null, null, null))
                .isInstanceOfSatisfying(ApiException.class, error -> assertThat(error.code()).isEqualTo("REPORT_ACCESS_DENIED"));
        verifyNoInteractions(mapper);
        var grant = new AccessGrant(null, "test", "test", true, false,
                Map.of("findingEfficiency", new ActionPermission(true, true, false, false)), Map.of(), DataScope.org(Set.of(FIRST)));
        when(mapper.findingGroups(any(), any(), eq(List.of(FIRST)), eq(false))).thenReturn(List.of(classFact("R1", "D1", "0", 2)));
        var result = service.findingDetail(grant, "findingEfficiency", "2026-11-23", "2026-11-29",
                null, null, null, null, null);
        assertThat(result.efficiency().total().findings()).isEqualTo(2);
        assertThatThrownBy(() -> service.findingDetail(grant, "findingEfficiency", "2026-11-23", "2026-11-29",
                "R2", "D1", null, null, null)).isInstanceOfSatisfying(ApiException.class,
                        error -> assertThat(error.code()).isEqualTo("OUT_OF_SCOPE"));
    }

    @Test
    void permissionAndRequestedDistrictAreCheckedBeforeRosterOrFacts() {
        when(reference.activeDistricts()).thenReturn(Set.of(FIRST, OTHER));
        assertThatThrownBy(() -> service.fullTimeAt(grant(DataScope.org(Set.of(FIRST)), false), null,
                null, null, null, TUESDAY)).isInstanceOfSatisfying(ApiException.class,
                        error -> assertThat(error.code()).isEqualTo("REPORT_ACCESS_DENIED"));
        assertThatThrownBy(() -> service.findingDetail(grant(DataScope.org(Set.of(FIRST)), true), "classData", null, null,
                "R2", "D1", null, null, null)).isInstanceOfSatisfying(ApiException.class,
                        error -> assertThat(error.code()).isEqualTo("OUT_OF_SCOPE"));
        verifyNoInteractions(mapper, settings);
        org.mockito.Mockito.verify(analytics, org.mockito.Mockito.never()).dashboardSchema();
    }

    @Test
    void classFindingDetailIncludesPeersAndFiltersMixedClassRows() {
        var peer=new DistrictKey("R1","D3");
        when(reference.activeDistricts()).thenReturn(Set.of(FIRST,peer,OTHER));
        when(reference.displayCodes("PS02")).thenReturn(Map.of("1B","1반","2B","2반"));
        when(analytics.currentDistrictClasses(org.mockito.ArgumentMatchers.anyString())).thenReturn(List.of(
                Map.of("regionCode","R1","districtCode","D1","className","1B"),
                Map.of("regionCode","R1","districtCode","D3","className","1B"),
                Map.of("regionCode","R2","districtCode","D1","className","1B")));
        when(mapper.findingGroups(any(),any(),any(),org.mockito.ArgumentMatchers.anyBoolean())).thenReturn(List.of(
                classFact("R1","D1","1B",2),classFact("R1","D3","1B",3),
                classFact("R1","D3","2B",100),classFact("R2","D1","1B",200)));
        var result=service.findingDetail(grant(DataScope.org(Set.of(FIRST)),true),"classData","2026-11-23","2026-11-29",
                null,null,null,null,null);
        assertThat(result.findings()).isEqualTo(5);
        assertThat(result.choices()).extracting(MemberHistoryService.Choice::label).containsExactly("1반");
        when(mapper.findingGroups(any(),any(),any(),org.mockito.ArgumentMatchers.anyBoolean()))
                .thenReturn(List.of(classFact("R1","D3","1B",3)));
        assertThat(service.findingDetail(grant(DataScope.org(Set.of(FIRST)),true),"classData","2026-11-23","2026-11-29",
                "R1","D3","1반",null,null).findings()).isEqualTo(3);
    }
    private static Map<String,Object> classFact(String region,String district,String cls,int count) {
        return Map.of("regionCode",region,"districtCode",district,"className",cls,"memberKey","id:fixture",
                "day","2026-11-24","weekday",1,"amount",count);
    }

    private static Map<String, Object> roster(String id, String name, boolean fullTime) {
        return Map.of("memberId", id, "name", name, "regionCode", "R1", "districtCode", "D1", "className", "1", "fullTime", fullTime);
    }

    private static AccessGrant grant(DataScope scope, boolean canRead) {
        var actions = new ActionPermission(true, canRead, false, false);
        return new AccessGrant(null, "test", "test", true, false,
                Map.of("memberData", actions, "classData", actions), Map.of(), scope);
    }
}
