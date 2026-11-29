package com.smoa.records;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

import com.smoa.module.mapper.RecordsMapper;
import com.smoa.permission.DistrictKey;

class ActivitySearchSqlTest {
    @Test
    void 활동자와_장소_조건은_양쪽_저장소의_목록_건수_합계에_같이_적용된다() throws Exception {
        var config = new Configuration();
        for (String resource : List.of("mapper/module/RecordsMapper.xml", "mapper/module/AnalyticsMapper.xml")) {
            try (var input = getClass().getClassLoader().getResourceAsStream(resource)) {
                new XMLMapperBuilder(input, config, resource, config.getSqlFragments()).parse();
            }
        }
        var filters = Map.of("from", "2026-11-28", "to", "2026-11-29", "districtCode", "D1", "regionCode", "R1",
                "worker", "일부", "place", "%_");
        var args = Map.of("schema", Map.of(), "f", filters, "scopeAll", false, "unassigned", false,
                "districts", List.of(new DistrictKey("R1", "D1")), "libId", 1);
        for (String statement : List.of("selectActivities", "countActivities", "summarizeActivities",
                "selectActivitySegments", "countActivitySegments", "summarizeActivitySegments")) {
            var bound = config.getMappedStatement(RecordsMapper.class.getName() + "." + statement).getBoundSql(args);
            String place = statement.endsWith("Segments") ? "A.PLACE" : "A.PLACE_NAME";
            assertThat(bound.getSql().replaceAll("\\s+", " ")).as(statement).contains("A.ORG_MSTR_CODE = ? AND A.ORG_CODE = ?",
                    "LOCATE(LOWER(?), LOWER(A.EMPL_NAME)) > 0", "LOCATE(LOWER(?), LOWER(" + place + ")) > 0");
            assertThat(bound.getParameterMappings()).extracting(p -> p.getProperty()).contains("f.worker", "f.place");
        }
    }
}
