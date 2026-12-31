package com.smoa.bootstrap;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.io.InputStream;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.MappedStatement;
import org.apache.ibatis.mapping.ParameterMapping;
import org.apache.ibatis.mapping.ResultMap;
import org.apache.ibatis.mapping.ResultMapping;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import com.smoa.account.persistence.AccountMapper;
import com.smoa.afterreport.AfterReportMapper;
import com.smoa.afterreport.AfterReportIngressMapper;
import com.smoa.analysis.AnalysisMapper;
import com.smoa.analytics.StageFlowMapper;
import com.smoa.callingsheet.persistence.CallingSheetMapper;
import com.smoa.callingsheet.persistence.CallingNotionPreferencesMapper;
import com.smoa.dailyevangelism.DailyEvangelismMapper;
import com.smoa.districtreport.DistrictDailyReportMapper;
import com.smoa.intake.persistence.YeobeakApplicationMapper;
import com.smoa.intake.persistence.YeobeakIntakeMapper;
import com.smoa.memberhistory.MemberHistoryMapper;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.module.mapper.CallingMapper;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.module.mapper.StageStrengthMapper;
import com.smoa.organization.persistence.BusinessMapper;
import com.smoa.permission.persistence.PackageMapper;
import com.smoa.program.persistence.ProgramMapper;
import com.smoa.records.ActivityField;
import com.smoa.records.PersonField;
import com.smoa.reference.persistence.ReferenceMapper;
import com.smoa.regiontrend.RegionTrendMapper;
import com.smoa.settings.persistence.SystemSettingsMapper;

/**
 * DB 에 연결하지 않고 실제 mapper XML 을 MyBatis 로 파싱해 검증한다(BoundSql 만 렌더링, 어떤 SQL 도 실행하지 않는다).
 * - Mapper 계약(모든 메서드에 statement, 필수 resultMap) / 미이식 모듈에는 statement 가 없음(가짜 SQL 금지)
 * - resultMap 컬럼과 SELECT 별칭 일치, #{} 바인딩, LIB_ID 조건, 구역 복합키 OR 괄호, 부분 UPDATE
 */
class MapperSqlContractTest {

    private static final String[] XML = {"mapper/account/AccountMapper.xml", "mapper/permission/PackageMapper.xml",
            "mapper/program/ProgramMapper.xml", "mapper/reference/ReferenceMapper.xml", "mapper/module/RecordsMapper.xml",
            "mapper/module/AnalyticsMapper.xml", "mapper/module/CallingMapper.xml", "mapper/module/GoalsMapper.xml",
            "mapper/module/ImportsMapper.xml", "mapper/module/OrganizationMapper.xml", "mapper/module/SocialingMapper.xml",
            "mapper/organization/BusinessMapper.xml", "mapper/organization/ReorganizationMapper.xml", "mapper/callingsheet/CallingSheetMapper.xml",
            "mapper/callingsheet/CallingNotionPreferencesMapper.xml",
            "mapper/analysis/AnalysisMapper.xml", "mapper/settings/SystemSettingsMapper.xml",
            "mapper/afterreport/AfterReportMapper.xml", "mapper/afterreport/AfterReportIngressMapper.xml",
            "mapper/intake/YeobeakIntakeMapper.xml", "mapper/intake/YeobeakApplicationMapper.xml",
            "mapper/dailyevangelism/DailyEvangelismMapper.xml", "mapper/imports/DailyImportMapper.xml", "mapper/districtreport/DistrictDailyReportMapper.xml",
            "mapper/analytics/StageFlowMapper.xml", "mapper/module/StageStrengthMapper.xml",
            "mapper/memberhistory/MemberHistoryMapper.xml", "mapper/regiontrend/RegionTrendMapper.xml"};

    @Test void reorganizationSqlSeparatesPreviewFromLockedWritesAndPreservesSourceFields() {
        String ns = "com.smoa.organization.persistence.ReorganizationMapper.";
        var params = new java.util.HashMap<String,Object>();
        params.put("digests",java.util.List.of("a","b"));
        assertThat(sql(ns+"roster",params)).doesNotContain("FOR UPDATE").contains("EFF_DATE_FROM","EFF_DATE_TO");
        assertThat(sql(ns+"reportConflicts",params)).contains("DR1_","DD1_","DF1_","FBDEL1","IN ( ? , ? )");
        assertThat(sql(ns+"targetCounts",params)).contains("HLD1_","PDEL1_","QAPP_","e.EMPL_ID=p.EMPL_ID").doesNotContain("FAIL_DATE");
        assertThat(sql(ns+"copyPeriod",params)).doesNotContain("ROSTER_SORT_NO");
        params.put("lock",true);
        params.put("sortColumn",true);
        assertThat(sql(ns+"roster",params)).endsWith("FOR UPDATE");
        assertThat(sql(ns+"copyPeriod",params)).contains("ROSTER_SORT_NO","SELECT EMPL_ID,EMPL_CODE,EMPL_NAME_HAN","JOB_CODE,MEMO");
        assertThat(sql(ns+"closePeriod",params)).contains("SYS_MUSR_DTTM=?","EFF_DATE_FROM=?","AND EFF_DATE_TO=?");
        assertThat(sql(ns+"insertPlan",params)).startsWith("INSERT INTO SYSCFG").doesNotContain("ON DUPLICATE");
    }

    private static Configuration configuration;

    @BeforeAll
    static void load() throws Exception {
        configuration = new Configuration();
        for (String resource : XML) {
            try (InputStream in = MapperSqlContractTest.class.getClassLoader().getResourceAsStream(resource)) {
                assertThat(in).as(resource).isNotNull();
                new XMLMapperBuilder(in, configuration, resource, configuration.getSqlFragments()).parse();
            }
        }
    }

    private static String sql(String statementId, Object param) {
        return bound(statementId, param).getSql().replaceAll("\\s+", " ").trim();
    }

    private static BoundSql bound(String statementId, Object param) {
        MappedStatement ms = configuration.getMappedStatement(statementId);
        return ms.getBoundSql(param);
    }

    private static List<MappedStatement> statements() {
        return configuration.getMappedStatementNames().stream().filter(name -> name.contains("."))
                .map(configuration::getMappedStatement).toList();
    }

    private static List<String> params(String statementId, Object param) {
        return bound(statementId, param).getParameterMappings().stream().map(ParameterMapping::getProperty).toList();
    }

    private static Map<String, Object> map(Object... kv) {
        Map<String, Object> m = new HashMap<>();
        for (int i = 0; i < kv.length; i += 2) {
            m.put((String) kv[i], kv[i + 1]);
        }
        return m;
    }

    private static Map<String, String> pair(String region, String district) {
        return Map.of("regionCode", region, "districtCode", district);
    }

    @Test
    void heldOriginalsRemainSuppressedAcrossListsCallsAndDailyMetricsAfterResubmission() {
        var p = map("regionCode","R1","districtCode","D1","all",true,"districts",List.of(),
                "scopeAll",true,"unassigned",false,"schema",Map.of(),"shape",Map.of(),"f",Map.of());
        for (var id : List.of("com.smoa.dailyevangelism.DailyEvangelismMapper.targets",
                "com.smoa.dailyevangelism.DailyEvangelismMapper.listChanges",
                "com.smoa.module.mapper.CallingMapper.selectCallingRecords",
                "com.smoa.module.mapper.CallingMapper.selectCallingSubjects")) {
            assertThat(sql(id,p)).as(id).contains("CONCAT('HLD1_',", " NOT IN (", "$.suppressOriginalFinding",
                    "HLD.CONFIG_CODE LIKE 'HLD1!_%' ESCAPE '!'")
                    .contains("CONCAT('PDEL1_',", "PD.CONFIG_CODE LIKE 'PDEL1!_%' ESCAPE '!'", "JSON_VALUE(PD.CONFIG_VALUE,'$.state')='DELETED'")
                    .doesNotContain("JSON_VALUE(HLD.CONFIG_VALUE,'$.state')", "HLD.CONFIG_CODE=CONCAT('HLD1_',");
        }
        String pending=sql("com.smoa.dailyevangelism.DailyEvangelismMapper.pendingIntake",p);
        assertThat(pending).contains("YRS1_", "$.suppressOriginalFinding");
    }

    @Test
    void 인도자_이동시_일보는_조회일_대상자는_오늘_기준이고_일반_수정은_기존_소속을_보존한다() {
        String prefix = DailyEvangelismMapper.class.getName() + ".";
        var shape = map("introScope",true,"introClass",true);
        var p = map("shape",shape,"regionCode","R","districtCode","D9","personId",1,"lockTarget",false);
        assertThat(sql(prefix+"targetForm",p)).contains("DATE_FORMAT(UTC_TIMESTAMP() + INTERVAL 9 HOUR",
                "THEN d.ORG_CODE ELSE s.ORG_CODE", "THEN COALESCE(br.CODE_NAME_HAN, e.BAN_CODE)");
        p.put("from","20270104");
        for (var query : List.of("targets","targetForm","scopedJournal")) {
            assertThat(sql(prefix+query,p)).contains("r.ORG_MSTR_CODE = ? AND r.ORG_CODE = ?",
                    "e.EFF_DATE_FROM <= ? AND e.EFF_DATE_TO >= ?", "HLD1_", "PDEL1_")
                    .doesNotContain("UTC_TIMESTAMP()");
        }
        p.put("fields",Map.of());
        assertThat(sql(prefix+"saveTargetForm",p)).doesNotContain("INTRO_ORG_CODE =", "INTRO_CLASS_NAME =", "EMPL_ID =");
        p.put("writeIntroducer",true);
        assertThat(sql(prefix+"saveTargetForm",p)).contains("INTRO_ORG_CODE =", "INTRO_CLASS_NAME =", "EMPL_ID =");
    }

    @Test
    void 편집_조회는_구역과_원본_접수_조건을_검사하고_보낸_단계일만_수정한다() {
        String prefix = DailyEvangelismMapper.class.getName() + ".";
        var shape = map("intakeEnvelope",true,"maskedContact",true,"intakeContact",true);
        String read = sql(prefix + "targetForm",map("shape",shape,"regionCode","R1","districtCode","D1","personId",12));
        assertThat(read).contains("p.MP_DATE AS manpikDate","q.APPLICATION_ID","incoming.intakePhone","HAVING COUNT(*) = 1",
                "T.ORG_MSTR_CODE = ? AND T.ORG_CODE = ?","FOR UPDATE");
        assertThat(sql(prefix+"targetForm",map("shape",shape,"lockTarget",false))).doesNotContain("FOR UPDATE");
        assertThat(sql(prefix+"confirmedDay",Map.of("readOnly",true))).doesNotContain("FOR UPDATE");
        assertThat(sql(prefix+"confirmedDay",Map.of())).contains("FOR UPDATE");
        assertThat(sql("com.smoa.imports.DailyImportMapper.roster",map("districts",List.of("D1"),"direct",true)))
                .contains("desktop-org-migration","r.ORG_CODE IS NULL").doesNotContain("FOR UPDATE");
        String write = sql(prefix + "saveTargetForm",map("fields",Map.of("manpikDate","20261128"),"phoneChanged",true));
        assertThat(write).contains("MP_DATE = NULLIF(?,''),","PHONE_LAST4 = ?","WHERE PERSON_ID = ?")
                .doesNotContain("CA_DATE =","SC_DATE =");
        assertThat(read).contains("p.FAIL_RSN AS dropReason", "NULLIF(p.FAIL_DATE,'') AS failDate");
        assertThat(sql(prefix + "currentDropLog",Map.of()))
                .contains("PERSON_ID = ? AND EVENT_KIND = 'DROP' AND BASE_DATE = ?", "ORDER BY LOG_ID DESC LIMIT 1 FOR UPDATE");
        assertThat(sql(prefix + "correctDropLog",Map.of()))
                .contains("BASE_DATE = ?", "WHERE PERSON_ID = ? AND BASE_DATE = ? AND EVENT_KIND = 'DROP'");
        assertThat(sql(prefix+"firstDropDate",Map.of("journalAvailable",true)))
                .contains("MIN(termination.BASE_DATE)","termination.EVENT_KIND='DROP'","NULLIF(p.FAIL_DATE,'')");
        assertThat(sql(prefix+"firstDropDates",Map.of("journalAvailable",false,"personIds",List.of(1L,2L))))
                .contains("p.PERSON_ID IN ( ? , ? )").doesNotContain("DAILY_EVANGELISM_TARGET_LOG");
        assertThat(sql(prefix + "saveDropout",Map.of())).contains("FAIL_DATE = ?", "FAIL_RSN = NULLIF(?,'')", "WHERE PERSON_ID = ?");
        assertThat(sql(prefix + "listChanges",Map.of())).contains("newer.PERSON_ID = l.PERSON_ID AND newer.BASE_DATE = l.BASE_DATE",
                "newer.EVENT_KIND = 'DROP' AND newer.LOG_ID > l.LOG_ID", "l.EVENT_KIND <> 'STAGE' OR l.TO_STAGE IS NOT NULL");
        assertThat(sql(prefix + "latestReturnDate", Map.of())).contains("EVENT_KIND = 'STAGE' AND TO_STAGE IS NULL", "ORDER BY LOG_ID DESC LIMIT 1");
        assertThat(sql(RecordsMapper.class.getName() + ".correctDropoutDate", Map.of()))
                .contains("TIME(APPLY_DTTM)", "WHERE LIB_ID = ? AND TGT_ID = ? AND TO_STATUS = 'dropped'", "ORDER BY SEQ_NO DESC LIMIT 1");
    }

    // ---- 계약 ----

    @Test
    void 연결된_Mapper_계약_검사를_통과하고_미이식_모듈에는_statement_가_없다() {
        SqlSessionFactory factory = mock(SqlSessionFactory.class);
        when(factory.getConfiguration()).thenReturn(configuration);
        assertThatCode(() -> new MapperContractVerifier(factory)).doesNotThrowAnyException();
        for (Class<?> pending : MapperContractVerifier.PENDING_MODULES) {
            for (Method method : pending.getDeclaredMethods()) {
                assertThat(configuration.hasStatement(pending.getName() + "." + method.getName(), false))
                        .as("미이식 모듈에 가짜 SQL 금지: " + pending.getSimpleName() + "." + method.getName()).isFalse();
            }
        }
        assertThat(MapperContractVerifier.CONTRACTS.keySet()).containsExactlyInAnyOrder(ProgramMapper.class,
                PackageMapper.class, AccountMapper.class, ReferenceMapper.class, RecordsMapper.class, AnalyticsMapper.class,
                CallingMapper.class, CallingSheetMapper.class, CallingNotionPreferencesMapper.class, BusinessMapper.class, AnalysisMapper.class,
                SystemSettingsMapper.class, AfterReportMapper.class, AfterReportIngressMapper.class,
                YeobeakIntakeMapper.class, YeobeakApplicationMapper.class, DailyEvangelismMapper.class,
                DistrictDailyReportMapper.class, StageFlowMapper.class, StageStrengthMapper.class,
                MemberHistoryMapper.class, RegionTrendMapper.class);
    }

    @Test
    void 단계_현황에서는_권한_내_복합_구역과_정확한_목표_기간만_조회한다() {
        String namespace = StageFlowMapper.class.getName() + ".";
        var parameters = map("schema", map("introducerCodes", true), "f",
                map("from", "2026-11-01", "to", "2026-11-25", "regionCode", null, "districtCode", null),
                "districts", List.of(pair("R1", "D1"), pair("R2", "D1")), "unassigned", false);
        assertThat(sql(namespace + "selectDatedStages", parameters)).contains(
                "p.INTRO_ORG_CODE", "R.FAIL_DATE AS failDate", "p.FAIL_RSN AS failReason",
                "(R.ORG_MSTR_CODE = ? AND R.ORG_CODE = ?) OR (R.ORG_MSTR_CODE = ? AND R.ORG_CODE = ?)")
                .doesNotContain("PHONE_ENC", "TGSTGLOG", "R.ORG_CODE IS NULL");
        assertThat(sql(namespace + "selectPeriodTargets", parameters)).contains(
                "G.TYPE = 'GU'", "G.START_DATE = REPLACE(?, '-', '')", "G.END_DATE = REPLACE(?, '-', '')",
                "(G.ORG_MSTR_CODE = ? AND G.ORG_CODE = ?) OR (G.ORG_MSTR_CODE = ? AND G.ORG_CODE = ?)");
    }

    @Test
    void 구역별_집계에서_이관_열은_준비된_경우에만_읽고_복합_구역을_유지한다() {
        String namespace = DistrictDailyReportMapper.class.getName() + ".";
        var parameters = map("from", "20261101", "through", "20261129", "targetsThrough", "20261130",
                "districts", List.of(pair("R1", "D1"), pair("R2", "D1")), "findA", false, "journal", false,
                "introducerCodes", false, "introducerNames", false, "teacherCodes", false, "teacherNames", false);
        assertThat(sql(namespace + "selectEvents", parameters)).doesNotContain("p.CA_DATE", "p.TEACHER_ORG_CODE",
                "p.INTRO_ORG_CODE").contains("HAVING COUNT(*) = 1");
        assertThat(sql(namespace + "selectGoals", parameters)).contains("TARGET_VALUE", "s.TYPE = 'GU'",
                "(s.ORG_MSTR_CODE = ? AND s.ORG_CODE = ?) OR (s.ORG_MSTR_CODE = ? AND s.ORG_CODE = ?)");
        parameters.put("findA", true);
        parameters.put("teacherNames", true);
        assertThat(sql(namespace + "selectEvents", parameters)).contains("p.CA_DATE", "p.TEACHER_ORG_NAME",
                "SELECT 3, 'youngTta'", "SELECT 7, 'youngTtaIntroducer'",
                "WHEN 3 THEN p.YD_DATE", "WHEN 7 THEN p.YD_DATE", "WHEN ev.ordinal = 3 THEN CASE");
    }

    @Test
    void 구역별_실적은_관리중인_대상자와_현재_유효한_단계일자만_집계한다() {
        String namespace = DistrictDailyReportMapper.class.getName() + ".";
        var parameters = map("from", "20261205", "through", "20261211", "targetsThrough", "20261211",
                "districts", List.of(pair("R1", "D1")), "findA", true, "journal", true,
                "introducerCodes", true, "introducerNames", true, "teacherCodes", true, "teacherNames", true,
                "intakeContact", true, "libraryId", "example");
        String events = sql(namespace + "selectEvents", parameters);
        assertThat(events).contains("WHEN 1 THEN p.CA_DATE", "suppressOriginalFinding", "'DELETED'",
                "QC.LIB_ID = ?", "QS.PERSON_ID = p.PERSON_ID", "('PENDING', 'CANCELLED')")
                .doesNotContain("DAILY_EVANGELISM_TARGET_LOG", "FAIL_DATE");
        assertThat(sql(namespace + "selectManagedStock", parameters)).contains("FROM PERSON_MSTR p", "0 AS ordinal",
                "p.FIND_DATE <= ?", "'BA', 'BB', 'BC', 'BD'", "'복A', '복B', '복C', '복D'",
                "suppressOriginalFinding", "'DELETED'", "('PENDING', 'CANCELLED')", "WHEN ev.ordinal = 3 THEN CASE")
                .doesNotContain("DISTRICT_DAILY_STOCK", "FAIL_DATE", "p.SC_DATE", "p.SD_DATE", "PHONE", "p.NAME");
        parameters.put("findA", false);
        assertThat(sql(namespace + "selectEvents", parameters)).contains("MIN(l.BASE_DATE)", "l.TO_STAGE IN ('CA','찾A')")
                .doesNotContain("p.CA_DATE");
        parameters.put("intakeContact", false);
        assertThat(sql(namespace + "selectEvents", parameters)).doesNotContain("CALLING_SHEET");
    }

    @Test
    void 복음방_보유는_교사_구역이_달라도_인도자_구역으로_집계한다() {
        String namespace = DistrictDailyReportMapper.class.getName() + ".";
        var parameters = map("from", "20261205", "through", "20261211", "targetsThrough", "20261211",
                "districts", List.of(pair("INTRO_REGION", "INTRO_DISTRICT"), pair("TEACHER_REGION", "TEACHER_DISTRICT")),
                "findA", true, "journal", true, "introducerCodes", true, "introducerNames", true,
                "teacherCodes", true, "teacherNames", true, "intakeContact", false, "libraryId", "example");
        assertThat(sql(namespace + "selectManagedStock", parameters)).contains(
                "0 AS ordinal, 'gospelHolding' AS metric",
                "WHEN ev.ordinal = 3 THEN CASE WHEN ev.TEACHER_ORG_MSTR_CODE",
                "WHEN ev.INTRO_ORG_MSTR_CODE <> '' AND ev.INTRO_ORG_CODE <> '' THEN ev.INTRO_ORG_MSTR_CODE",
                "WHEN ev.INTRO_ORG_MSTR_CODE <> '' AND ev.INTRO_ORG_CODE <> '' THEN ev.INTRO_ORG_CODE")
                .doesNotContain("3 AS ordinal", "THEN ev.TEACHER_ORG_MSTR_CODE ELSE ev.INTRO_ORG_MSTR_CODE");
        assertThat(sql(namespace + "selectEvents", parameters)).contains(
                "SELECT 3, 'youngTta'", "SELECT 7, 'youngTtaIntroducer'");
    }

    @Test
    void 전도일보는_실제_업무_테이블과_업무일_유효_명부를_사용한다() {
        String namespace = DailyEvangelismMapper.class.getName() + ".";
        var parameters = map("regionCode", "R1", "districtCode", "D1", "from", "20261129", "to", "20261129",
                "intakeAvailable", false, "journalAvailable", false, "kind", "STAGE", "toStage", "MP",
                "firstFinding", false);
        assertThat(sql(namespace + "activity", parameters)).contains("LOCAL_ACTIVE_LOG", "PSMSTR",
                "e.EFF_DATE_FROM <= a.BASE_DATE AND e.EFF_DATE_TO >= a.BASE_DATE",
                "r.ORG_MSTR_CODE = ? AND r.ORG_CODE = ?");
        assertThat(sql(namespace + "targets", parameters)).contains("FROM PERSON_MSTR").doesNotContain("CALLING_SHEET");
        assertThat(sql(namespace + "listHistoricalChanges", parameters)).contains("MP_DATE", "FAIL_DATE")
                .doesNotContain("DAILY_EVANGELISM_TARGET_LOG");
        assertThat(sql(namespace + "updateTarget", parameters)).contains("MP_DATE = COALESCE");
        assertThat(sql(namespace+"targetDraftDays",parameters)).contains("LIB_ID=?", "JSON_CONTAINS", "CONFIG_CODE BETWEEN");
        assertThat(sql(namespace+"lastPromotion",parameters)).contains("MAX(x.LOG_ID)", "ORG_MSTR_CODE=?", "ORG_CODE=?", "FOR UPDATE");
        assertThat(sql(namespace+"promotionsOn",parameters)).contains("x.PERSON_ID=j.PERSON_ID","j.BASE_DATE=?","ORG_MSTR_CODE=?", "ORG_CODE=?")
                .doesNotContain("FOR UPDATE","j.PERSON_ID=?");
        for(String statement:List.of("removePromotion","movePromotion"))
            assertThat(sql(namespace+statement,parameters)).contains("LOG_ID=?", "PERSON_ID=?", "ORG_MSTR_CODE=?", "ORG_CODE=?", "EVENT_KIND='STAGE'");
        parameters.put("adjustMilestone",true);
        assertThat(sql(namespace+"correctPromotionTarget",parameters)).contains("MP_DATE", "STATUS_CODE=?", "PERSON_ID=?");
        parameters.put("adjustMilestone",false);
        parameters.put("newDate","20261128");
        assertThat(sql(namespace+"correctPromotionTarget",parameters)).doesNotContain("MP_DATE","SET STATUS_CODE");
        parameters.put("intakeAvailable", true);
        parameters.put("journalAvailable", true);
        assertThat(sql(namespace + "lockTarget", parameters)).contains("CALLING_SHEET", "FOR UPDATE");
        assertThat(sql(namespace + "listHistoricalChanges", parameters)).contains("DAILY_EVANGELISM_TARGET_LOG");
        for (String stage : List.of("BC", "BB", "BA")) {
            parameters.put("toStage", stage);
            assertThat(sql(namespace + "insertTarget", parameters)).contains("BS_DATE").doesNotContain("BC_DATE");
            assertThat(sql(namespace + "updateTarget", parameters)).contains("BS_DATE = COALESCE").doesNotContain("BC_DATE");
        }
        assertThat(sql(namespace + "listHistoricalChanges", parameters)).contains("l.TO_STAGE IN ('BC','BB','BA')");
    }

    @Test
    void 계약_검사는_빠진_statement_를_누락_목록과_함께_실패시킨다() {
        Configuration partial = new Configuration();
        SqlSessionFactory factory = mock(SqlSessionFactory.class);
        when(factory.getConfiguration()).thenReturn(partial);
        assertThatThrownBy(() -> new MapperContractVerifier(factory)).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("selectAccountById").hasMessageContaining("selectPeople")
                .hasMessageContaining("자동 전환하지 않습니다");
    }

    @Test
    void 모든_statement_는_가짜_SELECT_1_이나_TODO_가_아니다() {
        Set<Class<?>> checkedWithGenericParameters = Set.of(ProgramMapper.class, PackageMapper.class,
                AccountMapper.class, ReferenceMapper.class, RecordsMapper.class);
        for (MappedStatement ms : statements()) {
            if (checkedWithGenericParameters.stream().noneMatch(c -> ms.getId().startsWith(c.getName() + "."))) {
                continue;
            }
            Map<String, Object> dynamic = map("changed", Set.of(), "scopeAll", true, "districts", List.of(), "f", baseFilter(),
                    "phoneChange", false, "personId", null);
            String text = ms.getBoundSql(dynamic).getSql().replaceAll("\\s+", " ");
            assertThat(text).as(ms.getId()).doesNotContain("SELECT 1").doesNotContain("TODO");
        }
    }

    // ---- resultMap ↔ SELECT 별칭 ----

    @Test
    void resultMap_컬럼은_해당_SELECT_의_별칭과_모두_일치한다() {
        Map<String, Object> dummy = map("id", "1", "usernameKey", "u", "packageId", "p", "programId", "g", "pagePath", "/x",
                "nameKey", "n");
        for (MappedStatement ms : statements()) {
            if (ms.getId().startsWith(AnalysisMapper.class.getName() + ".")) continue;
            if (ms.getResultMaps().isEmpty() || ms.getResultMaps().get(0).getResultMappings().isEmpty()) {
                continue;
            }
            ResultMap resultMap = ms.getResultMaps().get(0);
            String text = ms.getBoundSql(dummy).getSql().replaceAll("\\s+", " ");
            for (ResultMapping mapping : resultMap.getResultMappings()) {
                assertThat(text).as(ms.getId() + " → " + mapping.getColumn()).contains(" AS " + mapping.getColumn());
            }
        }
    }

    @Test
    void 대상자_SELECT_는_모든_원본_필드를_별칭으로_돌려주고_연락처_암호문은_읽지_않는다() {
        String text = sql("com.smoa.module.mapper.RecordsMapper.selectPeople", listParams(false, List.of(pair("R1", "D1")), baseFilter()));
        for (PersonField field : PersonField.values()) {
            assertThat(text).as(field.key()).contains(" AS " + field.key());
        }
        assertThat(text).contains("AS phoneLast4").contains("AS rowVersion").doesNotContain("PHONE_ENC").doesNotContain("SOURCE_ENC");
        String activity = sql("com.smoa.module.mapper.RecordsMapper.selectActivities",
                listParams(false, List.of(pair("R1", "D1")), baseFilter()));
        for (ActivityField field : ActivityField.values()) {
            assertThat(activity).as(field.key()).contains(" AS " + field.key());
        }
        assertThat(activity).contains("AS personId");
    }

    // ---- 구역 범위 / LIB_ID ----

    private static Map<String, Object> baseFilter() {
        return map("includeDeleted", false, "limit", 100, "offset", 0);
    }

    private static Map<String, Object> listParams(boolean scopeAll, List<Map<String, String>> districts, Map<String, Object> f) {
        return map("libId", "LIB-1", "f", f, "scopeAll", scopeAll, "districts", districts);
    }

    @Test
    void ORG_범위는_지역_구역_쌍의_OR_이_하나의_괄호로_묶여_LIB_ID_와_AND_된다() {
        String id = "com.smoa.module.mapper.RecordsMapper.selectPeople";
        Map<String, Object> p = listParams(false, List.of(pair("R1", "D1"), pair("R2", "D1")), baseFilter());
        String text = sql(id, p);
        assertThat(text).contains("T.LIB_ID = ?");
        // 두 쌍의 OR 는 하나의 괄호 덩어리이고 그 바깥을 다시 괄호로 감싸 AND 로 잇는다.
        assertThat(text).containsPattern("AND\\s*\\(\\s*\\(1 = 0\\s+OR\\s+\\(T\\.ORG_MSTR_CODE = \\? AND T\\.ORG_CODE = \\?\\)\\s+OR\\s+"
                + "\\(T\\.ORG_MSTR_CODE = \\? AND T\\.ORG_CODE = \\?\\)\\s*\\)\\s*\\)");
        // 값은 모두 바인딩(리터럴로 SQL 에 들어가지 않는다)
        assertThat(text).doesNotContain("R1").doesNotContain("LIB-1");
        assertThat(params(id, p)).startsWith("libId", "__frch_d_0.regionCode", "__frch_d_0.districtCode",
                "__frch_d_1.regionCode", "__frch_d_1.districtCode");
        // OR 는 같은 조건 안에서만: LIB_ID 조건이 OR 의 한쪽이 되는 모양이 없다
        assertThat(text).doesNotContainPattern("LIB_ID = \\? OR").doesNotContainPattern("OR T\\.LIB_ID");
        // 지역 코드 없이 구역 코드만 비교하는 조건이 없다
        Matcher m = Pattern.compile("T\\.ORG_CODE = \\?").matcher(text);
        while (m.find()) {
            assertThat(text.substring(Math.max(0, m.start() - 40), m.start())).contains("T.ORG_MSTR_CODE = ? AND ");
        }
    }

    @Test
    void ALL_은_구역조건이_없고_빈_ORG_는_0행_조건이다() {
        String id = "com.smoa.module.mapper.RecordsMapper.selectPeople";
        assertThat(sql(id, listParams(true, List.of(), baseFilter()))).contains("1 = 1").doesNotContain("ORG_MSTR_CODE = ?");
        String empty = sql(id, listParams(false, List.of(), baseFilter()));
        assertThat(empty).contains("1 = 0").doesNotContain("ORG_MSTR_CODE = ?");
        assertThat(sql(id, listParams(false, null, baseFilter()))).contains("1 = 0");
    }

    @Test
    void 모든_업무_statement_에_LIB_ID_조건이_있다() {
        String ns = "com.smoa.module.mapper.RecordsMapper.";
        Map<String, Object> p = map("libId", "L", "id", "1", "personId", "1", "f", baseFilter(), "scopeAll", true, "districts", List.of(),
                "changed", Set.of("name"), "expectedVersion", 1L, "limit", 10, "employeeId", "e");
        for (String id : List.of("selectCodeItems", "selectMigrationSourceId", "selectPeople", "selectPersonById",
                "selectActivities", "selectActivityById", "selectHistory", "countHistory", "selectStageTransitions",
                "updatePerson", "updateActivity", "attachInitialPhone", "insertStageLog", "insertStatusLog",
                "selectLastChangeLog")) {
            assertThat(sql(ns + id, p)).as(id).containsPattern("LIB_ID\\s*=\\s*\\?");
        }
        for (String id : List.of("insertPerson", "insertActivity", "insertChangeLog")) {
            assertThat(sql(ns + id, map("libId", "L"))).as(id).contains("LIB_ID");
            assertThat(params(ns + id, map("libId", "L"))).as(id).startsWith("libId");
        }
    }

    @Test
    void 신청서_로그인은_현재일에_유효한_최신_소속을_지역으로_제한한다() {
        String method = YeobeakIntakeMapper.class.getName() + ".viewerMembers";
        var input = map("date", "20260302", "regionCode", "L3");
        assertThat(sql(method, input)).contains("FROM PSMSTR E", "O.USE_IND='Y'", "E.EFF_DATE_FROM <= ?",
                "E.EFF_DATE_TO >= ?", "MAX(M.EFF_DATE_FROM)", "M.EMPL_ID=E.EMPL_ID", "M.EFF_DATE_FROM <= ?",
                "M.EFF_DATE_TO >= ?", "E.ORG_MSTR_CODE=?").doesNotContain("M.ORG_MSTR_CODE");
        assertThat(params(method, input)).containsExactly("date", "date", "date", "date", "regionCode");
    }

    @Test
    void 시스템_설정과_업무_저장_잠금은_SYSCFG를_사용한다() {
        var parameters = map("libId", "SYSTEM");
        String lock = "com.smoa.module.mapper.RecordsMapper.lockBusinessWrites";
        assertThat(sql(lock, parameters)).contains("INSERT INTO SYSCFG", "BUSINESS_WRITE_LOCK", "ON DUPLICATE KEY UPDATE");
        assertThat(params(lock, parameters)).containsExactly("libId", "stamp.userId", "stamp.ip", "stamp.utcNow",
                "stamp.userId", "stamp.ip", "stamp.utcNow");
        String settings = "com.smoa.settings.persistence.SystemSettingsMapper.";
        for (String id : List.of("selectViewerSetting", "lockViewerSetting", "saveViewerSetting")) {
            assertThat(sql(settings + id, parameters)).contains("APPLICATION_VIEWER_V2").doesNotContain("APPLICATION_VIEWER_V1");
        }
        assertThat(sql(settings + "lockViewerSetting", parameters)).contains("FOR UPDATE");
        assertThat(params(settings + "selectViewerGrant", parameters)).containsExactly("libId", "employeeId");
        assertThat(sql(settings + "selectViewerGrant", parameters)).contains("LIB_ID = ?", "CONCAT('APVG2_', ?)");
        assertThat(params(settings + "saveViewerGrant", parameters)).startsWith("libId", "employeeId", "grant");
        assertThat(sql(settings + "saveViewerGrant", parameters)).contains("CONCAT('APVG2_', ?)", "ON DUPLICATE KEY UPDATE");
        assertThat(sql(settings + "viewerGrants", parameters)).contains("LIB_ID = ?", "APVG2!_%",
                "SUBSTRING(CONFIG_CODE, 7) AS employeeId", "CONFIG_VALUE AS grantValue");
        assertThat(params(settings + "selectViewerPassword", parameters)).containsExactly("libId", "employeeId");
        assertThat(params(settings + "saveViewerPassword", parameters)).startsWith("libId", "employeeId", "sealed");
        assertThat(sql(settings + "changedViewerIds", parameters)).contains("LIB_ID = ?", "APV2!_%");
        for (String id : List.of("selectWeekStart", "selectWebMenuGroups", "selectMenuFavorites")) {
            assertThat(sql(settings + id, parameters)).contains("FROM SYSCFG", "LIB_ID = ?").doesNotContain("LIBMSTR");
        }
        assertThat(params(settings + "selectMenuFavorites", parameters)).containsExactly("libId", "accountId");
        assertThat(params(settings + "saveMenuFavorites", parameters)).startsWith("libId", "accountId", "favorites");
        assertThat(sql(settings + "saveMenuFavorites", parameters))
                .contains("INSERT INTO SYSCFG", "MENU_FAV1_", "ON DUPLICATE KEY UPDATE");
    }

    @Test
    void 이력_조회는_범위를_대상자_현재_구역_기준으로_걸고_CHGLOG_는_연결되지_않으면_숨긴다() {
        String ns = "com.smoa.module.mapper.RecordsMapper.";
        Map<String, Object> org = listParams(false, List.of(pair("R1", "D1")), baseFilter());
        String stage = sql(ns + "selectHistory", org);
        assertThat(stage).contains("JOIN TGMSTR T ON T.TGT_ID = L.TGT_ID AND T.LIB_ID = L.LIB_ID").contains("T.ORG_MSTR_CODE = ?");
        String change = sql(ns + "selectHistory", org);
        assertThat(change).contains("T.TGT_ID IS NOT NULL AND").contains("A.ACT_ID IS NOT NULL AND");
        assertThat(sql(ns + "selectHistory", listParams(false, List.of(), baseFilter())))
                .contains("1 = 0");
    }

    // ---- 쓰기 ----

    @Test
    void 부분_수정은_지정한_필드만_SET_하고_버전_범위_LIB_ID_조건을_가진다() {
        String id = "com.smoa.module.mapper.RecordsMapper.updatePerson";
        Map<String, Object> p = map("libId", "L", "id", "5", "expectedVersion", 3L, "changed", new TreeSet<>(Set.of("name", "notes")),
                "name", "새이름", "notes", null, "phoneChange", false, "scopeAll", false, "districts", List.of(pair("R1", "D1")),
                "sysUserId", "u", "sysIp", "ip", "sysAt", java.time.LocalDateTime.now());
        String text = sql(id, p);
        assertThat(text).contains("T.TGT_NAME_HAN = ?").contains("T.NOTES = ?");
        for (String untouched : new String[] {"SEX_CODE", "AGE", "STAGE_CODE", "STATUS_CODE", "PHONE_ENC", "PHONE_LAST4",
                "SOURCE_ENC", "LEGACY_ID", "TGT_CODE", "CUSTOM_JSON", "DEL_IND", "FOUND_DATE"}) {
            assertThat(text).as(untouched).doesNotContain(untouched + " =");
        }
        assertThat(text).contains("T.ROW_VERSION = T.ROW_VERSION + 1").contains("T.ROW_VERSION = ?").contains("T.LIB_ID = ?")
                .contains("T.TGT_ID = ?");
        assertThat(text).containsPattern("AND\\s*\\(\\s*\\(1 = 0\\s+OR\\s+\\(T\\.ORG_MSTR_CODE = \\? AND T\\.ORG_CODE = \\?\\)\\s*\\)\\s*\\)");
        assertThat(params(id, p)).contains("name", "notes", "expectedVersion", "libId", "id");
        // 연락처는 phoneChange 일 때만 SET 에 들어간다
        p.put("phoneChange", true);
        p.put("phoneEnc", "x");
        assertThat(sql(id, p)).contains("T.PHONE_ENC = ?").contains("T.PHONE_LAST4 = ?");
    }

    @Test
    void 삭제는_상태코드가_아니라_DEL_IND_로_표현한다() {
        String text = sql("com.smoa.module.mapper.RecordsMapper.updatePerson", map("libId", "L", "id", "1", "expectedVersion", 1L,
                "changed", Set.of("deleted"), "deleted", true, "scopeAll", true, "districts", List.of()));
        assertThat(text).contains("T.DEL_IND = IF(?, 'Y', 'N')").doesNotContain("STATUS_CODE =");
        assertThat(sql("com.smoa.module.mapper.RecordsMapper.selectPeople", listParams(true, List.of(), baseFilter()))).contains("T.DEL_IND = 'N'");
        assertThat(sql("com.smoa.module.mapper.RecordsMapper.selectActivities", listParams(true, List.of(), baseFilter()))).contains("A.DEL_IND = 'N'");
    }

    @Test
    void 대상자_INSERT_는_모든_원본_필드를_바인딩하고_UUID_나_연락처를_넣지_않는다() {
        String id = "com.smoa.module.mapper.RecordsMapper.insertPerson";
        List<String> props = params(id, map());
        for (PersonField field : PersonField.values()) {
            if (field == PersonField.DELETED || field == PersonField.DROPOUT_DATE) {
                // 신규 행은 삭제되지 않으며 탈락일은 운영 대상자의 이력에서만 조회한다.
                continue;
            }
            assertThat(props).as(field.key()).contains(field.key());
        }
        String text = sql(id, map());
        assertThat(text).doesNotContain("PHONE_ENC").doesNotContain("SOURCE_ENC").doesNotContain("TGT_ID,").contains("ROW_VERSION");
        assertThat(configuration.getMappedStatement("com.smoa.module.mapper.RecordsMapper.insertPerson").getKeyProperties()).containsExactly("id");
        assertThat(configuration.getMappedStatement("com.smoa.module.mapper.RecordsMapper.insertPerson").getKeyColumns()).containsExactly("TGT_ID");
    }

    @Test
    void 대상자_운영_조회는_등록된_구역과_가려진_연락처만_사용한다() {
        var f = baseFilter();
        f.put("phoneLast4", "0000");
        f.put("q", "가상");
        var p = listParams(false, List.of(pair("R1", "D1")), f);
        p.put("shape", map("introScope", true, "maskedContact", true, "intakeContact", true, "sourceType1", true));
        String text = sql("com.smoa.module.mapper.RecordsMapper.selectCanonicalPeople", p);
        assertThat(text).contains("s.ORG_MSTR_CODE = p.INTRO_ORG_MSTR_CODE AND s.ORG_CODE = p.INTRO_ORG_CODE",
                "q.PERSON_ID = p.PERSON_ID AND q.SYS_RUSR_ID = 'YEOBEAK'",
                "COUNT(DISTINCT q.PHONE_LAST4) = 1", "T.phoneLast4 = ?", "COALESCE(T.teacher, '')", "AS dropoutDate")
                .doesNotContain("PHONE_ENC");
    }

    @Test
    void 모든_쓰기와_조회_값은_바인딩이고_문자열_결합_치환자_는_범위_별칭_하나뿐이다() throws Exception {
        for (String xml : XML) {
            try (InputStream in = getClass().getClassLoader().getResourceAsStream(xml)) {
                String content = new String(in.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
                Matcher m = Pattern.compile("\\$\\{([^}]*)}").matcher(content);
                List<String> found = new ArrayList<>();
                while (m.find()) {
                    found.add(m.group(1));
                }
                assertThat(found).as(xml).allMatch("a"::equals);
            }
        }
    }

    // ---- identity ----

    @Test
    void 계정_SQL_은_대소문자_무시_로그인_조회와_행잠금_카운트를_가진다() {
        String ns = "com.smoa.account.persistence.AccountMapper.";
        assertThat(sql(ns + "selectAccountByUsernameKey", map("usernameKey", "admin")))
                .contains("U.LOGIN_ID = ? COLLATE utf8mb4_general_ci");
        String count = sql(ns + "countActiveSuperAdmins", map());
        assertThat(count).contains("FOR UPDATE").contains("A.SUPER_ADMIN_IND = 'Y'").contains("U.USE_IND = 'Y'").contains("A.USE_IND = 'Y'");
        assertThat(sql(ns + "lockSuperAdminPackages", map())).contains("FOR UPDATE").contains("SUPER_ADMIN_IND = 'Y'");
        String insert = sql(ns + "insertAccount", map());
        assertThat(insert).contains("IF(?, 'Y', 'N')").contains("SYS_RUSR_ID").contains("SYS_MUSR_DTTM");
        String update = sql(ns + "updateAccount", map());
        assertThat(update).doesNotContain("LOGIN_ID =").doesNotContain("EMPL_ID").doesNotContain("SYS_RUSR");
    }

    @Test
    void 암호변경_표식은_전역_정확계정과_암호버전을_결합하고_암호를_저장하지않는다() {
        String ns = "com.smoa.account.persistence.AccountMapper.";
        assertThat(sql(ns + "selectAccountById", map("id", "test-id")))
                .contains("P.LIB_ID='SYSTEM'", "CONCAT('PWDCHG1_',U.USER_ID)",
                        "JSON_VALUE(P.CONFIG_VALUE,'$.credentialVersion')", "=U.PWD_VERSION", "AS passwordChangeRequired");
        assertThat(sql(ns + "savePasswordChangeRequired", map()))
                .contains("INSERT INTO SYSCFG", "'SYSTEM'", "CONCAT('PWDCHG1_',?)", "'credentialVersion',?", "ON DUPLICATE KEY UPDATE")
                .doesNotContain("PASSWORD_HASH", "LOGIN_ID");
        assertThat(sql(ns + "clearPasswordChangeRequired", map("id", "test-id")))
                .isEqualTo("DELETE FROM SYSCFG WHERE LIB_ID='SYSTEM' AND CONFIG_CODE=CONCAT('PWDCHG1_',?)");
    }

    @Test
    void 패키지_SQL_은_구역_복합키를_저장하고_보호속성은_UPDATE_로_바꾸지_않는다() {
        String ns = "com.smoa.permission.persistence.PackageMapper.";
        assertThat(sql(ns + "insertDistrict", map())).contains("ORG_MSTR_CODE, ORG_CODE");
        assertThat(sql(ns + "updatePackage", map())).doesNotContain("SUPER_ADMIN_IND");
        assertThat(sql(ns + "selectDistrictsByPackageId", map("packageId", "p"))).contains("O.ORG_MSTR_CODE AS regionCode")
                .contains("O.ORG_CODE AS districtCode");
        assertThat(sql(ns + "selectPackageByNameKey", map("nameKey", "n"))).contains("LOWER(TRIM(A.AUTH_NAME_HAN)) = ?");
    }

    @Test
    void 참조_SQL_은_읽기_전용이다() {
        for (MappedStatement ms : statements()) {
            if (ms.getId().startsWith("com.smoa.reference.persistence.ReferenceMapper.")) {
                assertThat(ms.getSqlCommandType().name()).isEqualTo("SELECT");
            }
        }
        assertThat(sql("com.smoa.reference.persistence.ReferenceMapper.selectCurrentDistrictClasses", map("asOf", "20261203")))
                .contains("SELECT DISTINCT", "FROM PSMSTR E", "MAX(V.EFF_DATE_FROM)",
                        "BETWEEN V.EFF_DATE_FROM AND V.EFF_DATE_TO", "D.USE_IND = 'Y'", "O.USE_IND = 'Y'")
                .doesNotContain("EMPL_NAME_HAN", "PHONE", "PASSWORD");
    }
}
