package com.smoa.analytics;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.smoa.access.AccessGrant;
import com.smoa.analysis.PerformanceParticipation;
import com.smoa.common.ApiException;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.program.ProgramAction;
import com.smoa.reference.District;
import com.smoa.reference.ReferenceRepository;
import com.smoa.reference.Region;
import com.smoa.scope.ScopeEnforcer;
import com.smoa.security.CurrentAccount;
import com.smoa.settings.SystemSettingsService;

class GrowthTest {
    private static final DistrictKey FIRST = new DistrictKey("R1", "D1"), OTHER = new DistrictKey("R2", "D1");
    private static final ActionPermission READ = new ActionPermission(true, true, false, false);
    private final AnalyticsMapper mapper = mock(AnalyticsMapper.class);
    private final AnalyticsService analytics = mock(AnalyticsService.class);
    private final ReferenceRepository reference = mock(ReferenceRepository.class);
    private final SystemSettingsService settings = mock(SystemSettingsService.class);
    private final PerformanceParticipation activities = mock(PerformanceParticipation.class);
    private final ClassReportScope scopes = new ClassReportScope(mapper, reference, new ScopeEnforcer(reference));
    private final PerformanceService service = new PerformanceService(analytics, mapper, activities, scopes, settings);

    GrowthTest() {
        when(reference.activeDistricts()).thenReturn(Set.of(FIRST, OTHER));
        when(analytics.districtNames(any())).thenReturn(Map.of(FIRST, "가 / 1구역", OTHER, "나 / 1구역"));
        when(settings.read(any())).thenReturn(new SystemSettingsService.View(1, "", false));
        when(mapper.dashboardSchema()).thenReturn(Map.of("rosterSort", true));
    }

    private AccessGrant grant(String program, DataScope scope) {
        return new AccessGrant(null, "fixture", "가상", true, false, Map.of(program, READ), Map.of(), DataScope.all(),
                Map.of(program, Map.of(ProgramAction.READ, scope)));
    }

    @ParameterizedTest
    @CsvSource({
        "week, 0, 2025-01-01, 2024-12-29, 2025-01-01, 2024-12-22, 2024-12-25",
        "week, 1, 2024-01-01, 2024-01-01, 2024-01-01, 2023-12-25, 2023-12-25",
        "week, 6, 2024-03-01, 2024-02-24, 2024-03-01, 2024-02-17, 2024-02-23",
        "month, 0, 2024-03-31, 2024-03-01, 2024-03-29, 2024-02-01, 2024-02-29",
        "month, 0, 2023-03-30, 2023-03-01, 2023-03-28, 2023-02-01, 2023-02-28",
        "month, 0, 2024-02-29, 2024-02-01, 2024-02-29, 2024-01-01, 2024-01-29",
        "month, 0, 2024-01-11, 2024-01-01, 2024-01-11, 2023-12-01, 2023-12-11"
    })
    void comparesTheSameNumberOfDays(String period, int weekStart, LocalDate anchor, LocalDate from,
            LocalDate to, LocalDate priorFrom, LocalDate priorTo) {
        assertThat(GrowthPeriod.of(period, anchor, weekStart)).isEqualTo(new GrowthPeriod(from, to, priorFrom, priorTo));
    }

    @Test
    void regionReadScopeAndConfiguredWeekAreAppliedToBothWindows() throws Exception {
        var access = grant("regionData", DataScope.org(Set.of(FIRST)));
        when(mapper.selectPerformancePeople(anyMap(), any(), anyList(), anyBoolean())).thenAnswer(call -> {
            PerformanceService.Filter f = call.getArgument(1);
            return List.of(Map.of("regionCode", "R1", "districtCode", "D1", "findings", f.to().equals("2024-03-06") ? 6 : 3,
                            "findingsAdvanced", 99, "minutes", 120),
                    Map.of("regionCode", "R2", "districtCode", "D1", "findings", 100),
                    Map.of("findings", 50));
        });
        var mvc = MockMvcBuilders.standaloneSetup(new GrowthController(service)).build();
        try (var account = mockStatic(CurrentAccount.class)) {
            account.when(CurrentAccount::require).thenReturn(access);
            mvc.perform(get("/api/programs/regionData/data/growth").param("anchor", "2024-03-06")
                    .param("classification", "노방").param("ageFrom", "20").param("ageTo", "30"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.period").value("week"))
                    .andExpect(jsonPath("$.current.from").value("2024-03-04"))
                    .andExpect(jsonPath("$.previous.from").value("2024-02-26"))
                    .andExpect(jsonPath("$.previous.to").value("2024-02-28"))
                    .andExpect(jsonPath("$.metrics.length()").value(9))
                    .andExpect(jsonPath("$.current.rows.length()").value(1))
                    .andExpect(jsonPath("$.current.rows[0].district").value("가 / 1구역"))
                    .andExpect(jsonPath("$.current.total.findings").value(6))
                    .andExpect(jsonPath("$.previous.total.findings").value(3))
                    .andExpect(jsonPath("$.current.rows[0].values.findingsAdvanced").doesNotExist())
                    .andExpect(jsonPath("$.current.total.minutes").doesNotExist())
                    .andExpect(jsonPath("$.current.participation").doesNotExist());
        }
        verify(mapper, times(2)).selectPerformancePeople(anyMap(), argThat(f -> f.stagesOnly()
                        && f.mode().equals("STAGE") && f.ageFrom() == 20 && f.ageTo() == 30 && f.classification().equals("노방")),
                eq(List.of(FIRST)), eq(false));
        verify(mapper).dashboardSchema();
        verify(reference).activeDistricts();
        verify(settings).read(any());
        verifyNoInteractions(activities);
    }

    @Test
    void memberKeyRatherThanNamePairsPeopleAndFiltersBothWindows() {
        var access = grant("memberData", DataScope.all());
        var id = ReportFilterOptions.memberKey("R1", "D1", "id:1");
        when(mapper.selectPerformancePeople(anyMap(), any(), anyList(), anyBoolean())).thenReturn(List.of(
                Map.of("regionCode", "R1", "districtCode", "D1", "groupKey", "id:1", "itemName", "가상", "findA", 3),
                Map.of("regionCode", "R1", "districtCode", "D1", "groupKey", "id:2", "itemName", "가상", "findA", 10),
                Map.of("regionCode", "R2", "districtCode", "D1", "groupKey", "id:1", "itemName", "가상", "findA", 5)));
        var result = service.growth(access, "memberData", "month", "2024-04-12", null, null, null, null,
                null, id, null, null, false);
        for (var window : List.of(result.current(), result.previous())) {
            assertThat(window.rows()).singleElement().satisfies(r -> {
                assertThat(r.selection()).isEqualTo(id);
                assertThat(r.group()).isEqualTo("가상");
                assertThat(r.values()).hasSize(9).containsEntry("findA", 3L);
            });
            assertThat(window.total()).containsEntry("findA", 3L);
        }
        verify(mapper).memberDisplayOrder(any(), anyList(), eq(true));
        verifyNoInteractions(activities, settings);
    }

    @Test
    void emptyScopeReturnsZeroWithoutQueryingFacts() {
        var access = grant("memberData", DataScope.none());
        var today = LocalDate.now(ZoneId.of("Asia/Seoul"));
        var result = service.growth(access, "memberData", "month", null, null, null, null, null, null, null, null, null, false);
        assertThat(result.anchor()).isEqualTo(today.toString());
        for (var window : List.of(result.current(), result.previous())) {
            assertThat(window.rows()).isEmpty();
            assertThat(window.total().values()).hasSize(9).containsOnly(0L);
        }
        verifyNoInteractions(mapper, activities);
    }

    @Test
    void rejectedBeforeFactsForMissingMenuPermissionInvalidInputOrForeignDistrict() {
        var access = grant("regionData", DataScope.org(Set.of(FIRST)));
        var denied = grant("memberData", DataScope.all());
        for (var sample : List.of(
                new String[]{"week", "2024-02-30"}, new String[]{"quarter", "2024-03-01"},
                new String[]{"month", LocalDate.now(ZoneId.of("Asia/Seoul")).plusDays(1).toString()})) {
            assertThatThrownBy(() -> service.growth(access, "regionData", sample[0], sample[1], null, null,
                    null, null, null, null, null, null, false))
                    .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo("INVALID_PERIOD"));
        }
        assertThatThrownBy(() -> service.growth(denied, "regionData", "week", null, null, null, null, null, null,
                null, null, null, false)).isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo("OUT_OF_SCOPE"));
        assertThatThrownBy(() -> service.growth(access, "regionData", "month", null, "R2", "D1", null, null,
                null, null, null, null, false)).isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo("OUT_OF_SCOPE"));
        assertThatThrownBy(() -> service.growth(access, "regionData", "month", null, null, null, null, null,
                null, "someone", null, null, false)).isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo("INVALID_FILTER"));
        verifyNoInteractions(mapper, activities);
    }

    @Test
    void regionFilterIncludesOnlyAuthorizedDistrictNamesWithoutAnOverviewQuery() {
        when(reference.regions()).thenReturn(List.of(new Region("R1", "가", true), new Region("R2", "나", true)));
        when(reference.districts()).thenReturn(List.of(new District(FIRST, "1구역", true), new District(OTHER, "1구역", true)));
        var options = new ReportFilterOptions(mapper, reference, settings, scopes);
        try (var account = mockStatic(CurrentAccount.class)) {
            account.when(CurrentAccount::require).thenReturn(grant("regionData", DataScope.org(Set.of(FIRST)))
                    .forProgram("regionData", ProgramAction.READ));
            assertThat(options.choices("regionData").districts())
                    .containsExactly(new ReportFilterOptions.Pair("R1", "D1", "가 / 1구역"));
        }
    }
}
