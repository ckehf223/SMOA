package com.smoa.analytics;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.DistrictKey;

class DashboardSqlContractTest {
    private static final String NAMESPACE = AnalyticsMapper.class.getName() + ".";

    @Test
    void 기존_테이블_정의와_이관_열을_구분하고_구역은_두_키로_검사한다() throws Exception {
        var configuration = new Configuration();
        for (String mapper : List.of("mapper/module/RecordsMapper.xml", "mapper/module/AnalyticsMapper.xml")) {
            try (var input = getClass().getClassLoader().getResourceAsStream(mapper)) {
                new XMLMapperBuilder(input, configuration, mapper, configuration.getSqlFragments()).parse();
            }
        }
        var filter = new AnalyticsService.Query("2026-11-01", "2026-11-27", "R1", "D1");
        var parameters = new HashMap<String, Object>(Map.of("schema", Map.of(), "f", filter,
                "districts", List.of(new DistrictKey("R1", "D1"), new DistrictKey("R2", "D1")), "unassigned", false));

        String people = sql(configuration, "selectPeopleMetrics", parameters);
        assertThat(people).contains("FROM PERSON_MSTR", "MAX(valid.EFF_DATE_FROM)", "COALESCE(REPLACE(?, '-', ''), DATE_FORMAT(UTC_TIMESTAMP() + INTERVAL 9 HOUR, '%Y%m%d')) BETWEEN valid.EFF_DATE_FROM AND valid.EFF_DATE_TO",
                        "s.PATTERN_ID = 'JD01'", "R.FAIL_DATE IS NOT NULL", "R.ORG_MSTR_CODE = ? AND R.ORG_CODE = ?")
                .doesNotContain("TGMSTR", "LIB_ID", "p.INTRO_ORG_", "R.ORG_CODE IS NULL");
        String activities = sql(configuration, "selectActivityMetrics", parameters);
        assertThat(activities).contains("FROM ACTIVE_MSTR", "COALESCE(REPLACE(?, '-', ''), DATE_FORMAT(UTC_TIMESTAMP() + INTERVAL 9 HOUR, '%Y%m%d')) BETWEEN valid.EFF_DATE_FROM AND valid.EFF_DATE_TO", "a.START_TIME <> a.END_TIME",
                "MOD((CAST(LEFT(a.END_TIME, 2) AS SIGNED)", "COALESCE(R.DURATION_MINUTES, 0)",
                        "R.CLASS2_CODE IN ('LB', '노방')", "a.BASE_DATE BETWEEN REPLACE(?, '-', '')")
                .doesNotContain("ACTMSTR", "LIB_ID", "SOURCE_REPORT_ID", "R.ORG_CODE IS NULL");
        assertThat(configuration.getMappedStatement(NAMESPACE + "selectActivityMetrics").getBoundSql(parameters)
                .getParameterMappings()).noneMatch(mapping -> mapping.getProperty().equals("libId"));

        parameters.put("schema", Map.of("introducerNames", true, "introducerCodes", true, "activityReportScope", true));
        parameters.put("f", new AnalyticsService.Query(filter.from(), filter.to(), null, null));
        parameters.put("unassigned", true);
        assertThat(sql(configuration, "selectPeopleMetrics", parameters)).contains("p.INTRO_ORG_MSTR_CODE",
                "TRIM(p.INTRO_DISTRICT_NAME)", "HAVING COUNT(*) = 1", "R.ORG_CODE IS NULL");
        assertThat(sql(configuration,"selectPeopleMetrics",parameters)).contains(
                "p.PERSON_ID IS NULL OR CONCAT('HLD1_',p.PERSON_ID) NOT IN",
                "HLD.CONFIG_CODE LIKE 'HLD1!_%' ESCAPE '!'")
                .doesNotContain("HLD.CONFIG_CODE=CONCAT");
        assertThat(sql(configuration, "selectActivityMetrics", parameters)).contains(
                "a.MANAGER_IND = 'Y' AND m.REPORT_ID = a.SOURCE_REPORT_ID",
                "a.MANAGER_IND = 'N' AND u.REPORT_ID = a.SOURCE_REPORT_ID", "R.ORG_CODE IS NULL");
    }

    private static String sql(Configuration configuration, String statement, Map<String, Object> parameters) {
        return configuration.getMappedStatement(NAMESPACE + statement).getBoundSql(parameters)
                .getSql().replaceAll("\\s+", " ").strip();
    }
}
