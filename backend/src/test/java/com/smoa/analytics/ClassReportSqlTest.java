package com.smoa.analytics;

import static org.assertj.core.api.Assertions.assertThat;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import com.smoa.memberhistory.MemberHistoryService;
import com.smoa.permission.DistrictKey;

class ClassReportSqlTest {
    private static final Configuration CONFIG = new Configuration();
    @BeforeAll
    static void load() throws Exception {
        for (String path : List.of("mapper/module/RecordsMapper.xml", "mapper/module/AnalyticsMapper.xml", "mapper/memberhistory/MemberHistoryMapper.xml", "mapper/organization/BusinessMapper.xml")) {
            try (var stream = ClassReportSqlTest.class.getClassLoader().getResourceAsStream(path)) {
                new XMLMapperBuilder(stream,CONFIG,path,CONFIG.getSqlFragments()).parse();
            }
        }
    }
    @Test
    void summaryAndFindingDetailBindBothRegionAndClassAndKeepDistrictScope() {
        var classes = List.of(new ClassReportScope.ClassKey("R1", "1B", "1반", "1"));
        var summary = new PerformanceService.Filter("2026-11-01","2026-11-30",null,null,null,null,"CLASS",null,classes);
        var detail = new MemberHistoryService.Criteria("2026-11-01","2026-11-30",null,null,null,null,null,classes);
        assertScope(sql("com.smoa.module.mapper.AnalyticsMapper.selectPerformancePeople",summary),"R.BAN_CODE");
        assertScope(sql("com.smoa.memberhistory.MemberHistoryMapper.findingGroups",detail),"R.FIND_BAN_CODE");
    }
    @Test
    void growthCountsOnlyMilestonesInsideTheWindowAndKeepsScopeBindings() {
        var classes = List.of(new ClassReportScope.ClassKey("R1", "1B", "1반", "1"));
        var filter = new PerformanceService.Filter("2024-03-01", "2024-03-29", "R1", "D1", "1B", "X",
                "CLASS", "JOB", classes, 18, 28, false, true);
        var id = "com.smoa.module.mapper.AnalyticsMapper.selectPerformancePeople";
        var bound = sql(id, filter);
        assertScope(bound, "R.BAN_CODE");
        assertThat(text(bound)).contains("c.BASE_CODE = ?", "c.BASE_CODE REGEXP '^[123]B$' AND LEFT(c.BASE_CODE, 1) = R.BAN_CODE",
                "R.sourceDate BETWEEN", "R.AGE >= ?", "R.AGE <= ?", "R.JOB_CODE = ?",
                "R.CLASS2_CODE = ?", "SUM(R.idx = 0) AS findings", "SUM(R.idx = 8) AS centerRegistered FROM events")
                .doesNotContain("Advanced", "nextDate", "findingsToFindA", "ACTIVE_MSTR", "2024-03");
        var overview = new PerformanceService.Filter("2024-03-01", "2024-03-29", null, null, null, null, "STAGE");
        assertThat(text(sql(id, overview))).contains("R.nextDate", "findingsAdvanced", "findingsToFindA");
    }

    @Test
    void growthUsesPeriodEndClassAndOrgOnFactsWithoutExposingNotesOrContacts() throws Exception {
        var filter = new PerformanceService.Filter("2026-09-11","2026-12-17",null,null,null,null,"CLASS",null,
                List.of(new ClassReportScope.ClassKey("R1","1B","1반","1")));
        String id="com.smoa.module.mapper.AnalyticsMapper.growthFacts";
        var bound=sql(id,filter);
        assertScope(bound,"R.BAN_CODE");
        assertThat(text(bound)).contains("LOCAL_ACTIVE_LOG","ACTIVE_MSTR","MANAGER_REPORT","ACTIVE_REPORT",
                "COALESCE(REPLACE(?, '-', ''), DATE_FORMAT(UTC_TIMESTAMP() + INTERVAL 9 HOUR, '%Y%m%d')) BETWEEN V.EFF_DATE_FROM AND V.EFF_DATE_TO")
                .doesNotContain("CALL_MEMO","PHONE","ANSWER1","CALL_EMPL_ID");
        var findings=sql("com.smoa.module.mapper.AnalyticsMapper.growthFindings",filter);
        assertScope(findings,"R.BAN_CODE");
        assertThat(text(findings)).contains("P.FIND_BAN_CODE AS BAN_CODE","R.FIND_DATE BETWEEN","R.FIND_TIME",
                "R.FIND_PLACE","SELECT DISTINCT HLD.CONFIG_CODE","SELECT DISTINCT PD.CONFIG_CODE",
                "suppressOriginalFinding").doesNotContain("PHONE_ENC","PERSON_NAME");
        var member=new PerformanceService.Filter(filter.from(),filter.to(),null,null,null,null,"MEMBER");
        for (var mode:List.of(member,filter,new PerformanceService.Filter(filter.from(),filter.to(),null,null,null,null,"STAGE"))) {
            for (String source:List.of(id,"com.smoa.module.mapper.AnalyticsMapper.growthFindings",
                    "com.smoa.module.mapper.AnalyticsMapper.selectPerformancePeople")) {
                assertThat(text(sql(source,mode))).contains("R.ORG_MSTR_CODE = ?","R.ORG_CODE = ?")
                        .doesNotContain("CALLING","CALL_RESULT","CALL_EMPL_ID","CALL_MEMO");
            }
        }
    }

    @Test
    void emptyClassPermissionFailsClosedEvenWhenDistrictsAreSupplied() {
        var filter = new PerformanceService.Filter(null,null,null,null,null,null,"CLASS",null,List.of());
        assertThat(text(sql("com.smoa.module.mapper.AnalyticsMapper.selectPerformancePeople",filter))).contains("AND (1 = 0 )");
    }
    @Test
    void membershipUsesEffectiveRosterAndActiveOrganizations() {
        var bound = CONFIG.getMappedStatement("com.smoa.module.mapper.AnalyticsMapper.currentDistrictClasses")
                .getBoundSql(Map.of("asOf","20261203"));
        assertThat(text(bound)).contains("SELECT DISTINCT", "D.USE_IND = 'Y'", "O.USE_IND = 'Y'", "MAX(V.EFF_DATE_FROM)",
                "? BETWEEN V.EFF_DATE_FROM AND V.EFF_DATE_TO").doesNotContain("20261203", "EMPL_NAME_HAN");
    }
    @Test
    void wholeClassGoalsAreBoundAndNormalGoalQueriesKeepDistrictScope() {
        var params = new java.util.HashMap<String,Object>();
        params.put("unassigned",false);params.put("districts",List.of(new DistrictKey("R1","D1")));params.put("libraryId","SYSTEM");
        String id="com.smoa.organization.persistence.BusinessMapper.selectGoals";
        String normal=text(CONFIG.getMappedStatement(id).getBoundSql(params));
        assertThat(normal).contains("s.ORG_MSTR_CODE = ?").doesNotContain("AND s.TYPE = 'BAN'");
        params.put("classReportGoals",List.of(new ClassReportScope.ClassKey("R1","1B","1반","1")));
        String scoped=text(CONFIG.getMappedStatement(id).getBoundSql(params));
        assertThat(scoped).contains("AND s.TYPE = 'BAN'", "s.ORG_MSTR_CODE IS NULL AND s.ORG_CODE IS NULL", "s.BAN_CODE IN (?, ?, ?)")
                .doesNotContain("1B", "1반");
    }
    @Test
    void targetAgesAreBoundInBothReportsAndFindingDetailsWithoutChangingActivities() {
        for(boolean unknown:List.of(false,true)) {
            Integer lower=unknown?null:20, upper=unknown?null:29;
            var summary=new PerformanceService.Filter(null,null,null,null,null,null,"CLASS",null,null,lower,upper,unknown);
            var detail=new MemberHistoryService.Criteria(null,null,null,null,null,null,null,null,lower,upper,unknown);
            for(var bound:List.of(sql("com.smoa.module.mapper.AnalyticsMapper.selectPerformancePeople",summary),
                    sql("com.smoa.module.mapper.AnalyticsMapper.growthFindings",summary),
                    sql("com.smoa.memberhistory.MemberHistoryMapper.findingGroups",detail))) {
                if(unknown) assertThat(text(bound)).contains("AND R.AGE IS NULL").doesNotContain("AND R.AGE >=", "AND R.AGE <=");
                else {
                    assertThat(text(bound)).contains("AND R.AGE >= ?", "AND R.AGE <= ?");
                    assertThat(bound.getParameterMappings()).extracting(org.apache.ibatis.mapping.ParameterMapping::getProperty)
                            .contains("f.ageFrom","f.ageTo");
                }
            }
        }
    }
    private static BoundSql sql(String id,Object filter) {
        return CONFIG.getMappedStatement(id).getBoundSql(Map.of("f",filter,"schema",Map.of(),"unassigned",false,
                "districts",List.of(new DistrictKey("R1","D1"),new DistrictKey("R1","D3"))));
    }
    private static String text(BoundSql sql) { return sql.getSql().replaceAll("\\s+"," ").trim(); }
    private static void assertScope(BoundSql bound,String column) {
        assertThat(text(bound)).contains("R.ORG_MSTR_CODE = ?", "R.ORG_CODE = ?", column+" IN (?, ?, ?)")
                .doesNotContain("R1", "1반");
        assertThat(bound.getParameterMappings()).extracting(org.apache.ibatis.mapping.ParameterMapping::getProperty)
                .anyMatch(p->p.contains("cls_") && p.endsWith(".regionCode"))
                .anyMatch(p->p.contains("cls_") && p.endsWith(".code"));
    }
}
