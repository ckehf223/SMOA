package com.smoa.analysis;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.ByteArrayInputStream;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;

import com.smoa.analysis.AnalysisData.Filter;
import com.smoa.permission.DistrictKey;
import com.smoa.support.ApiTestBase;
import com.smoa.support.TestClient;

class AnalysisFeatureTest extends ApiTestBase {
    private static final String FIND = "/api/programs/findingStats";
    private static final String DIAG = "/api/programs/diagnostics";

    @Test
    void 일보_분석은_구역_범위와_내보내기_권한을_각각_적용한다() throws Exception {
        enableProgramDuringTest("daily");
        TestClient admin=loggedInAdmin();
        activity(admin,"R1","가상 활동","2026-01-05","23:40","00:20","");
        admin.post("/api/programs/activities/items",Map.of("date","2026-01-05","regionCode","R1","districtCode","D1","worker","가상 소셜링",
                "startTime","12:00","endTime","12:15","type","소셜링","classification2","소셜링")).andExpect(status().isCreated());
        activity(admin,"R2","외부 활동","2026-01-05","13:00","13:30","");
        person(admin,"가상 찾기","R1","2026-01-05","12:00","2026-01-06");
        person(admin,"지난주 찾기","R1","2026-01-01","12:00","2026-01-05");
        person(admin,"외부 찾기","R2","2026-01-05","12:00","2026-01-05");
        var user=loggedIn(createAccount(createPackage("일보 열람",perms("daily",ro()),org("R1","D1"))));
        String period="?from=2026-01-05&to=2026-01-05";
        user.get("/api/programs/daily/analysis"+period).andExpect(status().isOk())
                .andExpect(jsonPath("$.activityCount").value(2)).andExpect(jsonPath("$.findings").value(1))
                .andExpect(jsonPath("$.segments[*].minutes",org.hamcrest.Matchers.containsInAnyOrder(40,15)));
        user.get("/api/programs/daily/analysis"+period+"&regionCode=R2&districtCode=D1")
                .andExpect(status().isOk()).andExpect(jsonPath("$.activityCount").value(0)).andExpect(jsonPath("$.findings").value(0));
        user.get("/api/programs/daily/export/analysis.xlsx"+period).andExpect(status().isForbidden());
    }

    @Test
    void 주관_집계는_자정과_정각_보고를_해석하고_다른_지역의_구역은_제외한다() throws Exception {
        TestClient admin = loggedInAdmin();
        person(admin, "가상 A", "R1", "2026-01-05", "00:00", "2026-01-10");
        person(admin, "가상 B", "R1", "2026-01-05", "00:25", "2026-01-14");
        person(admin, "가상 C", "R1", "2026-01-05", "01:12", "2026-01-06");
        person(admin, "가상 D", "R2", "2026-01-05", "00:00", "2026-01-06");
        activity(admin, "R1", "가상 주관", "2026-01-04", "23:40", "00:30", "주관자");
        activity(admin, "R1", "가상 미주관", "2026-01-05", "00:00", "00:50", "주관자 아님");
        activity(admin, "R2", "가상 외부", "2026-01-05", "00:10", "00:50", "주관자");
        TestClient scoped = loggedIn(createAccount(createPackage("finding", perms("findingStats", full(), "diagnostics", ro()), org("R1", "D1"))));
        String query = "?from=2026-01-05&to=2026-01-05";
        scoped.get(FIND + "/options").andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1));
        scoped.get(FIND + "/data/summary" + query).andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(3)).andExpect(jsonPath("$.linked").value(2))
                .andExpect(jsonPath("$.gaps.noSession").value(1)).andExpect(jsonPath("$.leaders.length()").value(1))
                .andExpect(jsonPath("$.leaders[0].minutes").value(30)).andExpect(jsonPath("$.hours[0].total").value(2))
                .andExpect(jsonPath("$.leaders[0].sessions[0].start").value("2026-01-05T00:00:00"));
        scoped.get(FIND + "/data/summary" + query + "&regionCode=R2&districtCode=D1").andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(0));
        var bytes = scoped.get(FIND + "/export/summary.xlsx" + query).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray();
        try (var book = new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
            assertThat(book.getSheet("주관자별").getPhysicalNumberOfRows()).isEqualTo(2);
            assertThat(book.getSheet("시간대별").getPhysicalNumberOfRows()).isEqualTo(25);
        }
        scoped.get(DIAG + "/data/summary?anchor=2026-01-08&kind=week").andExpect(status().isOk())
                .andExpect(jsonPath("$.periods.length()").value(3)).andExpect(jsonPath("$.periods[0].roadFindings").value(3))
                .andExpect(jsonPath("$.periods[0].cohorts[0].completed").value(3))
                .andExpect(jsonPath("$.periods[0].cohorts[0].reached").value(2));
        scoped.get(DIAG + "/export/summary.xlsx?anchor=2026-01-08").andExpect(status().isForbidden());
    }

    @Test
    void 여러_주관자가_겹치면_귀속하지_않고_진행중_기간은_같은_일수로_비교한다() {
        LocalDate date = LocalDate.of(2026, 1, 5);
        var periods = DiagnosticsAnalysis.periods(date, date, false);
        assertThat(periods).containsExactly(new DiagnosticsAnalysis.Period(date.minusDays(1), date),
                new DiagnosticsAnalysis.Period(date.minusDays(8), date.minusWeeks(1)),
                new DiagnosticsAnalysis.Period(date.minusDays(15), date.minusWeeks(2)));
        var found = new AnalysisData.Finding(date, java.time.LocalTime.of(16, 0), "R1", "D1", "장소", "노방", null, null, null, null);
        var a = new AnalysisData.Activity(date, java.time.LocalTime.of(16, 0), java.time.LocalTime.of(16, 20), "R1", "D1",
                "1", null, "활동자", "직장인", "장소", null, "노방", true);
        var b = new AnalysisData.Activity(date, java.time.LocalTime.of(16, 30), java.time.LocalTime.of(16, 50), "R1", "D1",
                "2", null, "활동자", "학생", "장소", null, "노방", true);
        var result = FindingAnalysis.summarize(new Filter(date, date, null, null, true),
                new AnalysisData.Rows(List.of(found), List.of(a, b)), Map.of(), "직장인");
        assertThat(result.total()).isEqualTo(1);
        assertThat(result.linked()).isZero();
        assertThat(result.gaps().ambiguous()).isEqualTo(1);
        assertThat(result.leaders()).hasSize(1);
    }

    @Test
    void 현재_스키마의_조회는_복합_구역키와_날짜를_바인딩한다() throws Exception {
        Configuration config = new Configuration();
        for (String resource : List.of("mapper/module/RecordsMapper.xml", "mapper/module/AnalyticsMapper.xml", "mapper/analysis/AnalysisMapper.xml")) {
            try (var input = getClass().getClassLoader().getResourceAsStream(resource)) {
                assertThat(input).isNotNull();
                new XMLMapperBuilder(input, config, resource, config.getSqlFragments()).parse();
            }
        }
        var ns = AnalysisMapper.class.getName() + ".";
        var sqlParams = Map.of("schema", Map.of("introducerCodes", true, "activityReportScope", true),
                "f", new Filter(LocalDate.of(2026, 1, 1), LocalDate.of(2026, 1, 31), "R1", "D1", true),
                "districts", List.of(new DistrictKey("R1", "D1")), "unassigned", false,
                "allActivityTypes", false, "asOf", LocalDate.of(2026, 1, 31));
        var findings = config.getMappedStatement(ns + "selectFindings").getBoundSql(sqlParams).getSql();
        var activity = config.getMappedStatement(ns + "selectActivities").getBoundSql(sqlParams).getSql();
        var members = config.getMappedStatement(ns + "selectDistrictMembers").getBoundSql(sqlParams).getSql();
        for (String sql : List.of(findings, activity, members)) assertThat(sql).contains("OR (S.ORG_MSTR_CODE = ? AND S.ORG_CODE = ?)")
                .doesNotContain("LIB_ID", "TGMSTR", "ACTMSTR", "DAYDTL", "PHONE_ENC", "SOURCE_ENC", "EMPL_CODE");
        assertThat(findings).contains("FROM PERSON_MSTR", "S.FIND_DATE >= REPLACE(?", "S.CA_DATE", "PATTERN_ID = 'AT02'");
        assertThat(activity).contains("FROM ACTIVE_MSTR", "SOURCE_REPORT_ID", "S.MANAGER_IND = 'Y'", "a.BASE_DATE BETWEEN REPLACE(?");
        assertThat(members).contains("FROM PSMSTR", "BETWEEN valid.EFF_DATE_FROM AND valid.EFF_DATE_TO");
    }

    private static void person(TestClient client, String name, String region, String find, String time, String manpik) throws Exception {
        client.post("/api/programs/people/items", Map.of("name", name, "regionCode", region, "districtCode", "D1", "stageId", "찾B",
                "foundDate", find, "foundTime", time, "classification2", "노방", "manpikDate", manpik)).andExpect(status().isCreated());
    }

    private static void activity(TestClient client, String region, String worker, String date, String start, String end, String memo) throws Exception {
        client.post("/api/programs/activities/items", Map.of("date", date, "regionCode", region, "districtCode", "D1", "worker", worker,
                "startTime", start, "endTime", end, "type", "노방", "classification2", "노방", "memo", memo)).andExpect(status().isCreated());
    }
}
