package com.smoa.analytics;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;

import com.smoa.access.AccessGrant;
import com.smoa.common.ApiException;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.module.mapper.StageStrengthMapper;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.scope.ScopeEnforcer;

class StageStrengthServiceTest {
    private final AnalyticsService analytics = mock(AnalyticsService.class);
    private final AnalyticsMapper performance = mock(AnalyticsMapper.class);
    private final StageStrengthMapper mapper = mock(StageStrengthMapper.class);
    private final ScopeEnforcer enforcer = mock(ScopeEnforcer.class);
    private final AccessGrant grant = mock(AccessGrant.class);
    private final StageStrengthService service = new StageStrengthService(analytics, performance, mapper, enforcer);

    @Test
    void stagesCompareAdjacentCountsAndGroupMeanWithDistinctActivityWorkers() throws Exception {
        var first = new DistrictKey("R1", "D1");
        var second = new DistrictKey("R2", "D1");
        when(enforcer.effectiveScope(org.mockito.ArgumentMatchers.eq(grant), org.mockito.ArgumentMatchers.any())).thenReturn(DataScope.allListed(List.of(first, second)));
        var districtNames = new LinkedHashMap<DistrictKey, String>();
        districtNames.put(first, "1구역");
        districtNames.put(second, "2구역");
        when(analytics.districtNames(any(), any())).thenReturn(districtNames);
        when(performance.dashboardSchema()).thenReturn(Map.of());
        when(performance.selectPerformancePeople(anyMap(), any(), anyList(), eq(true))).thenReturn(List.of(
                Map.of("regionCode", "R1", "districtCode", "D1", "findings", 2L, "manpik", 4L),
                Map.of("regionCode", "R2", "districtCode", "D1", "findings", 6L),
                Map.of("findings", 9L)));
        var memberOne = Map.<String, Object>of("regionCode", "R1", "districtCode", "D1", "workerId", "1");
        when(mapper.selectWorkers(anyMap(), any(), anyList(), eq(true), eq("2026-11-01"))).thenReturn(List.of(memberOne, memberOne,
                Map.of("regionCode", "R2", "districtCode", "D1", "workerId", "1"),
                Map.of("regionCode", "R2", "districtCode", "D1", "workerName", "가상 활동자")));

        var result = service.summary(grant, "2026-11-01", "2026-11-23", null, null, "district");
        assertThat(result.rows()).extracting(StageStrengthService.Row::label).containsExactly("1구역", "2구역", "구역 미지정");
        assertThat(result.rows().getFirst().workers()).isEqualTo(1);
        assertThat(result.total().workers()).isEqualTo(2);
        assertThat(result.benchmarks().getFirst().average()).isEqualTo(4);
        assertThat(result.benchmarks().getFirst().groups()).isEqualTo(2);
        assertThat(result.rows().getFirst().stages().getFirst().deviation()).isEqualTo(-50);
        assertThat(result.rows().get(2).stages().getFirst().deviation()).isNull();
        assertThat(result.total().stages().getFirst().count()).isEqualTo(17);
        assertThat(result.rows().getFirst().stages().get(1).rate()).isEqualTo(200);
        assertThat(result.rows().getFirst().stages().get(1).per100()).isEqualTo(400);
        assertThat(result.rows().get(1).stages().get(2).rate()).isNull();

        try (var workbook = new XSSFWorkbook()) {
            StageStrengthController.writeWorkbook(workbook, result);
            assertThat(workbook.getSheet("조회 기준").getRow(1).getCell(0).getStringCellValue()).isEqualTo("2026-11-01");
            var sheet = workbook.getSheet("단계 강약");
            assertThat(sheet.getRow(1).getCell(5).getNumericCellValue()).isEqualTo(-0.5);
            assertThat(sheet.getRow(2).getCell(4).getNumericCellValue()).isEqualTo(2);
            assertThat(sheet.getRow(12).getCell(4)).isNull();
        }
    }

    @Test
    void classesNormalizeRosterAndPeriodAliasesWhileBasisUsesTheSameGroupAndMasksNumbers() {
        var district = new DistrictKey("R1", "D1");
        when(enforcer.effectiveScope(org.mockito.ArgumentMatchers.eq(grant), org.mockito.ArgumentMatchers.any())).thenReturn(DataScope.org(List.of(district)));
        when(analytics.districtNames(any(), any())).thenReturn(Map.of(district, "1구역"));
        when(performance.dashboardSchema()).thenReturn(Map.of());
        when(mapper.selectRosterClasses(any(), anyList())).thenReturn(List.of("1", "2반"));
        when(performance.selectPerformancePeople(anyMap(), any(), anyList(), eq(false)))
                .thenReturn(List.of(Map.of("groupKey", "1 반", "findings", 1L), Map.of("groupKey", "1반", "findings", 2L)));
        var summary = service.summary(grant, "2026-11-01", "2026-11-23", null, null, "class");
        assertThat(summary.rows()).extracting(StageStrengthService.Row::label).containsExactly("1반", "2반");
        assertThat(summary.rows().getFirst().stages().getFirst().count()).isEqualTo(3);
        assertThat(summary.rows().getLast().stages().getFirst().count()).isZero();
        assertThat(summary.benchmarks().getFirst().average()).isEqualTo(1.5);
        assertThat(summary.benchmarks().getFirst().per100()).isNull();

        var detail = new StageStrengthService.DetailFilter("findings", "1", false, 50, 0);
        when(mapper.countBasis(anyMap(), any(), anyList(), eq(false), eq(detail))).thenReturn(1L);
        when(mapper.selectBasis(anyMap(), any(), anyList(), eq(false), eq(detail))).thenReturn(List.of(
                Map.of("personName", "가상 대상 010-0000-1234", "className", "1반", "eventDate", "20261123", "regionCode", "R1", "districtCode", "D1")));
        var basis = service.basis(grant, "2026-11-01", "2026-11-23", null, null, "findings", "1 반", false, 1);
        assertThat(basis.total()).isEqualTo(1);
        assertThat(basis.rows()).containsExactly(new StageStrengthService.BasisRow("2026-11-23", "가상 대상 ***-****-1234", "1구역", "1반"));
        verify(mapper).countBasis(anyMap(), any(), eq(List.of(district)), eq(false), eq(detail));
    }

    @Test
    void selectedBasisPageSizeBoundsOffsetsAndResponse() {
        var district = new DistrictKey("R1", "D1");
        when(enforcer.effectiveScope(org.mockito.ArgumentMatchers.eq(grant), org.mockito.ArgumentMatchers.any())).thenReturn(DataScope.org(List.of(district)));
        when(performance.dashboardSchema()).thenReturn(Map.of());
        when(analytics.districtNames(any(), any())).thenReturn(Map.of(district, "1구역"));
        when(analytics.classNames()).thenReturn(Map.of());
        var detail = new StageStrengthService.DetailFilter("findings", null, false, 25, 50);
        when(mapper.countBasis(anyMap(), any(), eq(List.of(district)), eq(false), eq(detail))).thenReturn(72L);
        when(mapper.selectBasis(anyMap(), any(), eq(List.of(district)), eq(false), eq(detail))).thenReturn(List.of());

        var basis = service.basis(grant, "2026-11-01", "2026-11-23", null, null, "findings", null, false, 3, 25);

        assertThat(basis.page()).isEqualTo(3);
        assertThat(basis.size()).isEqualTo(25);
        assertThat(basis.total()).isEqualTo(72);
        verify(mapper).selectBasis(anyMap(), any(), eq(List.of(district)), eq(false), eq(detail));
        assertThatThrownBy(() -> service.basis(grant, null, null, null, null, "findings", null, false, 1, 101))
                .isInstanceOf(ApiException.class);
    }

    @Test
    void requestedOutOfScopeOrUnassignedDistrictDoesNotQueryRows() {
        var district = new DistrictKey("R1", "D1");
        when(enforcer.effectiveScope(org.mockito.ArgumentMatchers.eq(grant), org.mockito.ArgumentMatchers.any())).thenReturn(DataScope.org(List.of(district)));
        when(analytics.districtNames(any(), any())).thenReturn(Map.of(district, "1구역"));
        assertThat(service.summary(grant, null, null, "R2", "D1", "district").rows()).isEmpty();
        assertThat(service.basis(grant, null, null, "R2", "D1", "findings", null, false, 1).total()).isZero();
        assertThat(service.basis(grant, null, null, null, null, "findings", null, true, 1).total()).isZero();
        verifyNoInteractions(performance, mapper);
    }

    @Test
    void detailSqlUsesAllowListedDateColumnAndCompositeScope() throws Exception {
        var config = new Configuration();
        for (String path : List.of("RecordsMapper.xml", "AnalyticsMapper.xml", "StageStrengthMapper.xml")) {
            var resource = "mapper/module/" + path;
            try (var stream = getClass().getClassLoader().getResourceAsStream(resource)) {
                new XMLMapperBuilder(stream, config, resource, config.getSqlFragments()).parse();
            }
        }
        var parameters = Map.of("schema", Map.of(), "f", new PerformanceService.Filter("2026-11-01", "2026-11-23", null, null, null, null, "STAGE"),
                "districts", List.of(new DistrictKey("R1", "D1")), "unassigned", false,
                "detail", new StageStrengthService.DetailFilter("youngTta", "1", false, 50, 0));
        var lookup = config.getMappedStatement(StageStrengthMapper.class.getName() + ".selectBasis").getBoundSql(parameters);
        var query = lookup.getSql().replaceAll("\\s+", " ");
        assertThat(query).contains("R.YD_DATE AS eventDate", "R.YD_DATE BETWEEN REPLACE(?, '-', '') AND REPLACE(?, '-', '')",
                "(R.ORG_MSTR_CODE = ? AND R.ORG_CODE = ?)", "REGEXP_REPLACE(TRIM(R.BAN_CODE)", "LIMIT ? OFFSET ?")
                .doesNotContain("R.ORG_CODE IS NULL", "PHONE_ENC");
    }
}
