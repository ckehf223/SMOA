package com.smoa.callingsheet;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.InputStream;
import java.lang.reflect.Method;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.ParameterMapping;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import com.smoa.callingsheet.persistence.CallingSheetMapper;

class CallingSheetSqlContractTest {
    private static final String RESOURCE = "mapper/callingsheet/CallingSheetMapper.xml";
    private static final String NAMESPACE = CallingSheetMapper.class.getName() + ".";
    private static final Configuration CONFIG = new Configuration();

    @BeforeAll
    static void loadMapper() throws Exception {
        String recordsResource = "mapper/module/RecordsMapper.xml";
        try (InputStream stream = CallingSheetSqlContractTest.class.getClassLoader().getResourceAsStream(recordsResource)) {
            new XMLMapperBuilder(stream, CONFIG, recordsResource, CONFIG.getSqlFragments()).parse();
        }
        String analyticsResource = "mapper/module/AnalyticsMapper.xml";
        try (InputStream stream = CallingSheetSqlContractTest.class.getClassLoader().getResourceAsStream(analyticsResource)) {
            new XMLMapperBuilder(stream, CONFIG, analyticsResource, CONFIG.getSqlFragments()).parse();
        }
        try (InputStream stream = CallingSheetSqlContractTest.class.getClassLoader().getResourceAsStream(RESOURCE)) {
            assertThat(stream).isNotNull();
            new XMLMapperBuilder(stream, CONFIG, RESOURCE, CONFIG.getSqlFragments()).parse();
        }
    }

    @Test void pendingIsScopedToTheHighestAssignedRoundBeforeCountingAndPaging() {
        var p = new HashMap<String,Object>();
        p.put("scopeUnassigned", false);
        p.put("districts", List.of(Map.of("regionCode","R1","districtCode","D1")));
        for (boolean pending : List.of(true,false)) {
            p.put("f",Map.of("pending",pending,"notion",true,"sort","updatedAt"));
            for (String query : List.of("countSheets","selectSheets","selectStatsSummary")) {
                String sql = normalized(sql(query,p));
                assertThat(sql).contains((pending ? "AND EXISTS" : "AND NOT EXISTS")+" ( SELECT 1 FROM CALLING_ASSIGN P",
                        "N.CALL_SEQ > P.CALL_SEQ","P.CALL_EMPL_ID","N.CALL_USER_ID",
                        "C.CALL_SEQ IN ('1','2','3','4','5') AND C.CALL_SEQ >= P.CALL_SEQ", "< P.CALL_SEQ",
                        "L.SHEET_ID=P.SHEET_ID","C.ORG_MSTR_CODE <=> S.ORG_MSTR_CODE","C.ORG_CODE <=> S.ORG_CODE",
                        "_notionRounds.r.", "_dailyDeletion", "duplicateOf").doesNotContain("P.SYS_MUSR_DTTM >=");
                if (query.equals("selectSheets")) assertThat(sql.indexOf("CALLING_ASSIGN P")).isLessThan(sql.indexOf("LIMIT ?"));
            }
        }
    }

    @Test void pendingCallerCountsAndFilterUseTheSameScopedAssignment() {
        var p = new HashMap<String,Object>();
        p.put("scopeUnassigned", false);
        p.put("districts", List.of(Map.of("regionCode","R1","districtCode","D1")));
        p.put("f",Map.of("notion",true));
        String summary = normalized(sql("selectPendingCallers",p));
        assertThat(summary).contains("GROUP BY callerKey", "COUNT(*) AS cnt", "P.CALL_EMPL_ID", "P.CALL_USER_ID",
                "N.CALL_SEQ > P.CALL_SEQ", "C.CALL_SEQ >= P.CALL_SEQ", "< P.CALL_SEQ", "_notionRounds.r.", "_dailyDeletion",
                "duplicateOf","S.ORG_CODE").doesNotContain("LIMIT ?", "OFFSET ?");
        p.put("f", Map.of("notion",true,"pending",true,"pendingCaller","E:42"));
        assertThat(normalized(sql("selectSheets",p))).contains("BINARY COALESCE(CONCAT('E:'",
                "CONCAT('U:'", "CONCAT('N:'", "= BINARY ?", "N.CALL_SEQ > P.CALL_SEQ").doesNotContain("E:42");
    }

    @Test void simpleCountsKeepScopeAndOnlyJoinHistoryForDependentFilters(){
        var p=new java.util.HashMap<String,Object>();
        p.put("scopeUnassigned",true);p.put("districts",List.of());
        p.put("f",Map.of("notion",true,"assignmentActive",true,"callerEmployeeId","42"));
        assertThat(normalized(sql("countSheets",p))).contains("CALLING_ASSIGN M","_dailyDeletion","duplicateOf","PDEL1_")
                .doesNotContain("JOIN CALLING A","JOIN USERMSTR","NR ON");
        p.put("f",Map.of("notion",true,"qLike","NEW"));
        assertThat(normalized(sql("countSheets",p))).contains("JOIN CALLING A","JOIN USERMSTR","NR ON");
        p.put("f",Map.of("notion",true,"callStatus","3차"));
        assertThat(normalized(sql("countSheets",p))).contains("NR ON").doesNotContain("JOIN CALLING A","JOIN USERMSTR");
        p.put("f",Map.of("notion",true,"callResultLike","%부재%"));
        assertThat(normalized(sql("countSheets",p))).contains("JOIN CALLING A").doesNotContain("NR ON","JOIN USERMSTR");
        p.put("f",Map.of("notion",true,"sort","foundDate"));
        var page = normalized(sql("selectSheets",p));
        assertThat(page).contains("COUNT(*) OVER () AS pageTotal", "LIMIT ? OFFSET ?", "P JOIN CALLING_SHEET S");
        assertThat(page.substring(0, page.indexOf("LIMIT ?"))).doesNotContain("JOIN CALLING A","JOIN USERMSTR","NR ON");
    }

    @Test
    void linkedAndVerifiedUnlinkedHeldSheetsAreExcludedFromEverySheetReadPath() {
        var params=new HashMap<String,Object>();
        params.put("scopeUnassigned",false);params.put("districts",List.of(Map.of("regionCode","R1","districtCode","D1")));
        params.put("f",Map.of("sort","targetName"));params.put("offset",0);params.put("limit",25);
        params.put("id",91L);params.put("ids",List.of(91L));params.put("column",Map.of("key","targetName"));
        for(String name:List.of("selectSheets","countSheets","selectSheetById","selectWorksheetSecrets","selectRounds",
                "selectDistinctResults","selectColumnValues","selectStatsSummary","selectStatsByStatus","selectStatsByDistrict","selectStatsByResult")) {
            assertThat(normalized(sql(name,params))).as(name).contains("CONCAT('HLD1_',S.PERSON_ID)",
                    "JSON_TABLE(HLD.CONFIG_VALUE,'$.sheetIds[*]'", "HELD_SHEET.sheetId IS NOT NULL",
                    "CAST(S.SHEET_ID AS CHAR) NOT IN", "'$.suppressOriginalFinding'")
                    .doesNotContain("JSON_CONTAINS(HLD.CONFIG_VALUE,JSON_QUOTE(CAST(S.SHEET_ID");
        }
    }

    @Test
    void applicationSheetsFollowReviewHoldAndDeletionStateEvenWhenNoCallerIsAssigned() {
        var params = new HashMap<String, Object>();
        params.put("scopeUnassigned", true);
        params.put("districts", List.of(Map.of("regionCode","R1","districtCode","D1")));
        params.put("f", Map.of("assigned", "none"));
        params.put("offset", 0);
        params.put("limit", 25);
        params.put("column", Map.of("key", "targetName"));
        String unassigned = "OR (S.ORG_MSTR_CODE IS NULL AND S.ORG_CODE IS NULL)";
        for (String statement : List.of("selectSheets", "countSheets", "selectColumnValues", "selectStatsSummary",
                "selectStatsByDistrict", "selectStatsByStatus", "selectStatsByResult")) {
            String query = normalized(sql(statement, params));
            assertThat(query).as(statement).contains(unassigned, "_notionEdits.values.assignedUserId", "ELSE S.OWNER_USER_ID END) IS NULL",
                    "CONCAT('QAPP_',S.APPLICATION_ID)", "IN ('PENDING','CANCELLED')",
                    "CONCAT('HLD1_',S.PERSON_ID)", "'$.suppressOriginalFinding'",
                    "CONCAT('PDEL1_',S.PERSON_ID)", "JSON_VALUE(PD.CONFIG_VALUE,'$.state')='DELETED'",
                    "NOT IN ('APPROVED','TRASHED')").doesNotContain("AND S.APPLICATION_ID IS NULL");
        }
        params.put("scopeUnassigned", false);
        assertThat(normalized(sql("selectSheets", params))).doesNotContain(unassigned)
                .contains("OR (S.ORG_MSTR_CODE = ? AND S.ORG_CODE = ?)");
    }

    @Test
    void 목록과_집계는_같은_복합_범위와_필터를_바인딩하고_연락처_암호문을_읽지_않는다() {
        for (Method method : CallingSheetMapper.class.getDeclaredMethods()) {
            assertThat(CONFIG.hasStatement(NAMESPACE + method.getName())).as(method.getName()).isTrue();
        }
        Map<String, Object> params = new HashMap<>();
        params.put("scopeUnassigned", false);
        params.put("districts", List.of(Map.of("regionCode", "R1", "districtCode", "D1")));
        params.put("f", Map.of("roundCode", "4", "roundState", "none", "manpik", "any",
                "qLike", "%literal!_%", "callResultLike", "%재통화%", "phoneLast4", "2468", "sort", "district", "desc", true));
        params.put("offset", 0);
        params.put("limit", 25);

        for (String name : List.of("selectSheets", "countSheets", "selectStatsSummary", "selectStatsByStatus",
                "selectStatsByDistrict", "selectStatsByResult")) {
            BoundSql bound = sql(name, params);
            assertThat(normalized(bound)).contains("FROM CALLING_SHEET S", "FROM CALLING_ASSIGN R",
                    "OR (S.ORG_MSTR_CODE = ? AND S.ORG_CODE = ?)", "NOT EXISTS", "ELSE S.PHONE_LAST4 END) = ?", "ESCAPE '!'",
                    "ELSE S.MANPIK_DATE END) IS NOT NULL", "END) LIKE ? ESCAPE '!'", "FROM CALLING_SHEET_CALL L JOIN CALLING C",
                    "RPAD(NULLIF(C.CALL_TIME, ''), 6, '0') DESC, C.CALL_ID DESC").doesNotContain("S.LIB_ID", "PHONE_ENC",
                    "APPLICATION_DETAIL_ENC", "2468", "%literal");
            assertThat(normalized(bound)).contains("QC.CONFIG_CODE=CONCAT('QAPP_',S.APPLICATION_ID)", "JSON_VALUE(QC.CONFIG_VALUE,'$.status') IN ('PENDING','CANCELLED')");
            // Keep unrelated large report JSON out of MariaDB's materialized qualification-status set.
            assertThat(normalized(bound)).contains("WHERE QC.CONFIG_CODE LIKE 'QAPP!_%' ESCAPE '!'");
            assertThat(normalized(bound)).contains("JSON_VALUE(S.SOURCE_ENC,'$.f._dailyDeletion.status')");
            // Internal row projections need the preserved marker for phones and subsequent versioned edits.
            // CallingSheetService.view remains the public allowlist; aggregate queries do not select this envelope.
            if (!name.equals("selectSheets"))
                assertThat(normalized(bound).split("FROM CALLING_SHEET S")[0]).doesNotContain("S.SOURCE_ENC AS sourceEnc");
            assertThat(parameters(bound)).contains("f.roundCode", "f.phoneLast4", "f.qLike", "f.callResultLike");
        }
        String sorted = normalized(sql("selectSheets", params));
        String ordering = sorted.substring(sorted.lastIndexOf("ORDER BY"));
        assertThat(ordering).contains("_notionEdits.values.regionCode", "_notionEdits.values.districtCode",
                "REGEXP_REPLACE(", "REGEXP_SUBSTR(", "'[0-9]+$'", "AS DECIMAL(65, 0)) DESC", "S.SHEET_ID DESC");
        params.put("districts", List.of());
        assertThat(normalized(sql("selectSheets", params))).contains("AND (1 = 0 )");
    }

    @Test void reversibleTrashSharesVisibilityAcrossReadsAndCanNeverRestorePermanentDailyCleanup() {
        var params=new HashMap<String,Object>();
        params.put("scopeUnassigned",false);params.put("districts",List.of(Map.of("regionCode","R1","districtCode","D1")));
        params.put("offset",0);params.put("limit",25);params.put("id",77L);
        params.put("f",Map.of());
        for(String name:List.of("selectSheets","countSheets","selectStatsSummary","selectStatsByDistrict"))
            assertThat(normalized(sql(name,params))).as(name).contains("NOT IN ('APPROVED','TRASHED')");
        params.put("f",Map.of("trash",true));
        for(String name:List.of("selectSheets","countSheets","selectStatsSummary","selectStatsByDistrict"))
            assertThat(normalized(sql(name,params))).as(name).contains("'$.f._dailyDeletion.status'),'') = 'TRASHED'");
        params.put("includeDeleted",true);
        assertThat(normalized(sql("selectSheetById",params))).contains("!= 'APPROVED'").doesNotContain("NOT IN ('APPROVED','TRASHED')");
        var update=sql("setDeleted",params);
        assertThat(normalized(update)).contains("UPDATE CALLING_SHEET S SET SOURCE_ENC=?", "ROW_VERSION=ROW_VERSION+1",
                "S.ROW_VERSION=?", "!= 'APPROVED'", "OR (S.ORG_MSTR_CODE = ? AND S.ORG_CODE = ?)")
                .doesNotContain("DELETE FROM", "PHONE_ENC=", "PERSON_ID=", "APPLICATION_DETAIL_ENC=");
        assertThat(parameters(update)).contains("sourceEnc","expectedVersion","wasDeleted");
    }

    @Test
    void 전용_시트의_복호화_입력은_화면_행과_허용_구역이_겹칠_때만_조회한다() {
        var params = new HashMap<String, Object>();
        params.put("ids", List.of(38L));
        params.put("scopeUnassigned", false);
        params.put("districts", List.of(Map.of("regionCode", "R1", "districtCode", "D1")));
        BoundSql scoped = sql("selectWorksheetSecrets", params);
        assertThat(normalized(scoped)).contains("S.SHEET_ID IN", "S.PHONE_ENC", "S.APPLICATION_DETAIL_ENC",
                "AND (1 = 0", "OR (S.ORG_MSTR_CODE = ? AND S.ORG_CODE = ?)",
                "S.PHONE_ENC IS NULL AND S.SYS_RUSR_ID = 'notion-calling-import'",
                "JSON_EXTRACT(S.SOURCE_ENC, '$.f._notionImport.source')").doesNotContain("R1", "38");
        params.put("districts", List.of());
        assertThat(normalized(sql("selectWorksheetSecrets", params))).contains("AND (1 = 0 )");
    }

    @Test
    void sourceOnlyCellUpdatesCannotMutateApplicationPersonColumnsOrOwnership() {
        var params = new HashMap<String,Object>();
        params.put("changed", List.of()); params.put("sourceChange", true);
        params.put("scopeUnassigned", false);
        params.put("districts", List.of(Map.of("regionCode", "R1", "districtCode", "D1")));
        var bound = sql("updateSheet", params);
        String update = normalized(bound), assignments = update.substring(0, update.indexOf(" WHERE "));
        assertThat(update).contains("UPDATE CALLING_SHEET S", "SOURCE_ENC = ?", "ROW_VERSION = ROW_VERSION + 1",
                "S.SHEET_ID = ?", "S.ROW_VERSION = ?", "OR (S.ORG_MSTR_CODE = ? AND S.ORG_CODE = ?)");
        assertThat(assignments).doesNotContain("PERSON_NAME", "PERSON_ID", "APPLICATION_ID", "EMPL_ID", "EMPL_NAME_HAN",
                "PHONE_ENC", "PHONE_LAST4", "ORG_MSTR_CODE", "ORG_CODE", "FIND_DATE", "APPLICATION_DETAIL_ENC",
                "SEX_CODE", "AGE", "RESIDENCE", "PREFERRED_PLACE", "CONSULT_TOPIC", "SHEET_MEMO", "CALLING_NOTE");
        assertThat(parameters(bound)).contains("sourceEnc", "id", "expectedVersion")
                .anyMatch(key -> key.endsWith(".regionCode")).anyMatch(key -> key.endsWith(".districtCode"))
                .doesNotContain("targetId", "targetName", "phoneEnc", "phoneLast4", "foundDate");
    }

    @Test
    void localCellFiltersUseDisplayOverridesAndNotionStatusUsesAssignmentsWhileScopeUsesPhysicalDistricts() {
        var params = new HashMap<String,Object>();
        params.put("scopeUnassigned", false);
        params.put("districts", List.of(Map.of("regionCode", "R1", "districtCode", "D1")));
        params.put("offset", 0); params.put("limit", 25);
        params.put("column", SheetColumnFilter.column("targetName").sql());
        params.put("f", Map.of("notion", true, "qLike", "%가상 표시%", "phoneLast4", "9876", "sort", "callStatus"));
        for (String name : List.of("selectSheets", "countSheets", "selectColumnValues", "selectStatsSummary", "selectStatsByStatus")) {
            String query = normalized(sql(name, params));
            assertThat(query).as(name).contains("_notionEdits.values.targetName", "_notionEdits.values.notes",
                    "_notionEdits.phone.present", "_notionEdits.phone.last4", "NR.assignedRound", "HR.linkedRound", "'0차'",
                    "OR (S.ORG_MSTR_CODE = ? AND S.ORG_CODE = ?)").doesNotContain("_notionEdits.values.callStatus", "가상 표시", "9876");
        }
        String select = normalized(sql("selectSheets", params));
        assertThat(select).contains("_notionEdits.values.consultTopic", "_notionEdits.values.manpikInfo",
                "S.PERSON_ID AS targetId", "S.EMPL_ID AS introducerId", "securityRegionCode", "securityDistrictCode");
    }

    @Test
    void 신규_번호를_받아_봉인하고_만픽_수정은_버전과_범위를_확인한다() {
        var insert = CONFIG.getMappedStatement(NAMESPACE + "insertManualSheet");
        assertThat(insert.getKeyProperties()).containsExactly("id");
        assertThat(normalized(insert.getBoundSql(Map.of()))).contains("INSERT INTO CALLING_SHEET", "CONSULT_TOPIC",
                "ORG_MSTR_CODE, ORG_CODE", "MANPIK_DATE", "CALLING_NOTE").doesNotContain("PHONE_ENC", "SHEET_MEMO");
        assertThat(normalized(sql("attachManualSecrets", Map.of()))).contains("PHONE_ENC=?", "PHONE_LAST4=?",
                "SHEET_ID=?", "APPLICATION_ID IS NULL", "ROW_VERSION=1");
        var params = Map.<String, Object>of("scopeUnassigned", false, "districts",
                List.of(Map.of("regionCode", "R1", "districtCode", "D1")), "changed", List.of("manpikInfo", "manpikConfirmedAt"));
        var update = sql("updateSheet", params);
        assertThat(normalized(update)).contains("MANPIK_INFO", "MANPIK_DATE", "S.ROW_VERSION = ?",
                "OR (S.ORG_MSTR_CODE = ? AND S.ORG_CODE = ?)").doesNotContain("PHONE_ENC", "SHEET_MEMO");
        assertThat(parameters(update)).contains("manpikConfirmedAt", "manpikInfo", "expectedVersion");
    }

    @Test
    void 버전과_범위가_맞는_행만_수정하고_아직_변경하지_않은_연락처를_건드리지_않는다() {
        var params = new HashMap<String, Object>();
        params.put("changed", List.of(SheetField.NOTES).stream().map(SheetField::key).toList());
        params.put("phoneChange", false);
        params.put("sourceChange", true);
        params.put("scopeUnassigned", true);
        params.put("districts", List.of());
        BoundSql bound = sql("updateSheet", params);
        assertThat(normalized(bound)).contains("UPDATE CALLING_SHEET S", "CALLING_NOTE = ?", "SOURCE_ENC = ?",
                "ROW_VERSION = ROW_VERSION + 1", "S.SHEET_ID = ?", "S.ROW_VERSION = ?",
                "(S.ORG_MSTR_CODE IS NULL AND S.ORG_CODE IS NULL)")
                .doesNotContain("S.LIB_ID", "PHONE_ENC", "PERSON_NAME", "APPLICATION_DETAIL_ENC");
        assertThat(parameters(bound)).contains("notes", "sourceEnc", "expectedVersion");
    }

    @Test
    void 최초_노션_콜링_특이사항을_별도로_저장해도_기존_비고는_보존한다() {
        var params = new HashMap<String, Object>();
        params.put("changed", List.of("notes"));
        params.put("scopeUnassigned", true);
        params.put("districts", List.of());
        params.put("f", Map.of("qLike", "%가상%"));
        String listSql = normalized(sql("selectSheets", params));
        assertThat(listSql).contains("AND S.SHEET_MEMO IS NULL THEN '' ELSE S.CALLING_NOTE END",
                "AND S.SHEET_MEMO IS NULL THEN S.CALLING_NOTE ELSE S.SHEET_MEMO END AS applicationRemarks",
                "OR CONCAT_WS(SPACE(2)", "TRIM(REPLACE(REPLACE(REPLACE( CASE WHEN S.APPLICATION_ID IS NULL",
                "CHAR(13,10), SPACE(2)");
        String updateSql = normalized(sql("updateSheet", params));
        assertThat(updateSql).contains("AND S.SHEET_MEMO IS NULL THEN COALESCE(S.CALLING_NOTE, '') ELSE S.SHEET_MEMO END",
                "CALLING_NOTE = ?", "ROW_VERSION = ROW_VERSION + 1");
        assertThat(updateSql.indexOf("SHEET_MEMO = CASE")).isLessThan(updateSql.indexOf("CALLING_NOTE = ?"));
    }

    @Test
    void 명부_조회는_기준일과_허용_지역_구역을_확인하고_배정에_직원_ID를_저장한다() {
        var params = Map.<String, Object>of("scopeUnassigned", false, "asOf", "20261130", "employeeId", 900L, "limit", 1,
                "districts", List.of(Map.of("regionCode", "R1", "districtCode", "D1")));
        BoundSql lookup = sql("selectMembers", params);
        assertThat(normalized(lookup)).contains("FROM PSMSTR E", "BETWEEN E.EFF_DATE_FROM AND E.EFF_DATE_TO",
                "(E.ORG_MSTR_CODE = ? AND E.ORG_CODE = ?)", "E.EMPL_ID = ?").doesNotContain("900", "20261130", "R1");
        assertThat(parameters(lookup)).contains("employeeId", "asOf", "limit");
        BoundSql update = sql("upsertRound", Map.of());
        assertThat(normalized(update)).contains("CALL_EMPL_ID", "CALL_EMPL_ID = VALUES(CALL_EMPL_ID)");
        assertThat(parameters(update)).contains("callerEmployeeId");
        var date = sql("changeAssignmentDate", Map.of());
        assertThat(normalized(date)).contains("UPDATE CALLING_ASSIGN", "SYS_MUSR_DTTM = ?", "WHERE SHEET_ID = ? AND CALL_SEQ = ?")
                .doesNotContain("CALL_USER_NAME", "CALL_EMPL_ID", "SYS_RUSR_DTTM", "INSERT");
        assertThat(parameters(date)).containsExactly("assignedUtc","sysUserId","sysIp","id","code");
    }

    @Test
    void 신규_상태는_노션_0차와_기존_신규_표기를_포함한다() {
        Map<String, Object> params = new HashMap<>();
        params.put("scopeUnassigned", true);
        params.put("districts", List.of());
        params.put("f", Map.of("callStatus", "NEW"));
        for (String name : List.of("selectSheets", "countSheets", "selectStatsSummary", "selectStatsByStatus")) {
            assertThat(normalized(sql(name, params)))
                    .contains("BINARY COALESCE(", "_notionEdits.values.callStatus", "CASE WHEN A.CALL_ID IS NULL THEN S.CALL_STATUS",
                            "IN (BINARY 'NEW', BINARY '0차', BINARY '신규')");
        }
        params.put("f", Map.of("callStatus", "2차"));
        var exact = sql("selectSheets", params);
        assertThat(normalized(exact)).contains("BINARY COALESCE(", "_notionEdits.values.callStatus",
                "CASE WHEN A.CALL_ID IS NULL THEN S.CALL_STATUS", "= BINARY ?").doesNotContain("'0차'");
        assertThat(parameters(exact)).contains("f.callStatus");
    }

    @Test
    void 헤더필터와_값목록은_허용열만_선택하고_전체범위와_값을_바인딩한다() {
        var columns=SheetColumnFilter.parse("{\"round-1\":{\"values\":[\"가상 담당\"],\"exclude\":false},\"callResult\":{\"values\":[\"\",\"완료%_!\"],\"exclude\":true}}");
        var params=new HashMap<String,Object>();params.put("scopeUnassigned",false);
        params.put("districts",List.of(Map.of("regionCode","R1","districtCode","D1")));
        params.put("f",Map.of("columns",columns.stream().map(SheetColumnFilter::sql).toList()));
        params.put("column",SheetColumnFilter.column("targetName").sql());params.put("limit",201);params.put("offset",0);
        for(String name:List.of("selectSheets","countSheets","selectStatsSummary","selectStatsByResult","selectColumnValues")) {
            var bound=sql(name,params);
            assertThat(normalized(bound)).contains("R.CALL_SEQ=?", "BINARY COALESCE", "NOT IN", "OR (S.ORG_MSTR_CODE = ? AND S.ORG_CODE = ?)")
                    .doesNotContain("가상 담당","완료%_!","PHONE_ENC");
        }
        for(String key:List.of("targetName","phone","callStatus","callResult","district","introducerName","foundDate","manpikConfirmedAt","assignedUserName","sexCode","ageText","residence","preferredPlace","round-0")) {
            params.put("column",SheetColumnFilter.column(key).sql());
            assertThat(normalized(sql("selectColumnValues",params))).contains("GROUP BY value ORDER BY value LIMIT ?");
        }
    }

    @Test
    void 신청서_생년_대체계산은_목록과_필터에서_같은_한국나이를_사용한다() {
        var params=new HashMap<String,Object>();params.put("scopeUnassigned",true);params.put("districts",List.of());
        params.put("f",Map.of());params.put("limit",201);params.put("offset",0);params.put("column",SheetColumnFilter.column("ageText").sql());
        for(String statement:List.of("selectSheets","selectColumnValues"))
            assertThat(normalized(sql(statement,params))).contains("CASE WHEN S.APPLICATION_ID IS NOT NULL", "YEAR(COALESCE(S.APPLIED_DTTM, UTC_TIMESTAMP()) + INTERVAL 9 HOUR) - CAST(LEFT(S.BIRTH_DATE, 4) AS UNSIGNED) + 1", "ELSE TIMESTAMPDIFF");
    }

    @Test void onlyAssignmentHistoryAlsoMatchesArchivedPeriodsWithinTheScopedQuery() {
        var params = new HashMap<String,Object>();
        params.put("scopeUnassigned", true); params.put("districts", List.of());
        params.put("offset", 0); params.put("limit", 200);
        for (String id : List.of("selectSheets", "countSheets")) {
            params.put("f", Map.of("assignmentActive", true, "assignmentHistory", true, "assignedFrom", "2026-12-19T15:00:00",
                    "assignedUntil", "2026-12-20T15:00:00", "historyFrom", "2026-12-19T15:00:00Z", "historyUntil", "2026-12-20T15:00:00Z"));
            assertThat(normalized(sql(id,params))).contains("CALLING_ASSIGN M", "_assignmentHistory[*]",
                    "PATH '$.nextCaller'", "TRIM(PREV_ASSIGN.next_caller) <> '' AND ((",
                    "PREV_ASSIGN.started >= ?", "PREV_ASSIGN.ended < ?", "_dailyDeletion");
            if ("selectSheets".equals(id)) assertThat(normalized(sql(id,params))).contains(
                    "JSON_EXISTS(S.SOURCE_ENC, '$.f._assignmentHistory')", "JSON_EXISTS(S.SOURCE_ENC, '$.f._callDetails')");
            params.put("f", Map.of("assignmentActive", true, "callerEmployeeId", "77"));
            assertThat(normalized(sql(id,params))).doesNotContain("_assignmentHistory");
        }
    }

    @Test void assignmentAndIndependentNamesApplyToAllResultShapes() {
        var params=new HashMap<String,Object>();params.put("scopeUnassigned",true);params.put("districts",List.of());
        params.put("limit",25);params.put("offset",0);params.put("column",Map.of("key","targetName"));
        params.put("f",Map.of("assignmentActive",true,"callerEmployeeId","77","mineUserId","session-id",
                "assignedFrom","2026-12-07T15:00:00","assignedUntil","2026-12-08T15:00:00","roundCode","0",
                "targetNameLike","%대상%","introducerNameLike","%인도%"));
        for(String id:List.of("selectSheets","countSheets","selectColumnValues","selectStatsSummary","selectStatsByStatus","selectStatsByDistrict","selectStatsByResult")){
            var bound=sql(id,params);
            assertThat(normalized(bound)).contains("_notionEdits.values.targetName", "_notionEdits.values.introducerName", "LIKE ? ESCAPE '!'",
                "EXISTS (SELECT 1 FROM CALLING_ASSIGN M WHERE M.SHEET_ID=S.SHEET_ID", "M.CALL_SEQ=?",
                "M.CALL_USER_ID=?","M.CALL_EMPL_ID=?","M.SYS_MUSR_DTTM >= ?","M.SYS_MUSR_DTTM < ?");
            assertThat(parameters(bound)).contains("f.targetNameLike","f.introducerNameLike","f.mineUserId","f.callerEmployeeId","f.assignedFrom","f.assignedUntil");
        }
    }

    @Test
    void 찾기일과_콜링자_조회는_노션_수입시각을_기간으로_제한하지_않는다() {
        var params=new HashMap<String,Object>();params.put("scopeUnassigned",true);params.put("districts",List.of());
        params.put("f",Map.of("foundFrom","2026-12-10","foundTo","2026-12-10","assignmentActive",true,"callerEmployeeId","77"));
        params.put("offset",0);params.put("limit",200);params.put("column",SheetColumnFilter.column("targetName").sql());
        for(String statement:List.of("selectSheets","countSheets","selectColumnValues","selectStatsSummary","selectStatsByStatus","selectStatsByDistrict","selectStatsByResult")) {
            var bound=sql(statement,params);
            assertThat(normalized(bound)).contains("S.FIND_DATE >= DATE_FORMAT(?, '%Y%m%d')","S.FIND_DATE <= DATE_FORMAT(?, '%Y%m%d')","M.CALL_EMPL_ID=?")
                    .doesNotContain("M.SYS_MUSR_DTTM >=", "M.SYS_MUSR_DTTM <");
            assertThat(parameters(bound)).contains("f.foundFrom","f.foundTo","f.callerEmployeeId")
                    .doesNotContain("f.assignedFrom","f.assignedUntil");
        }
    }

    @Test void duplicateCheckIsNotLimitedByCurrentPageAndHidesMergedOriginals() {
        var bound = sql("selectAssignmentDuplicates", Map.of("ids",List.of(21L,22L)));
        assertThat(parameters(bound)).hasSize(2);
        assertThat(normalized(bound)).contains("SELECT X.id","S.SHEET_ID != X.id","S.ORG_MSTR_CODE <=> X.ORG_MSTR_CODE",
                "S.ORG_CODE <=> X.ORG_CODE","S.PERSON_ID = X.PERSON_ID","S.FIND_DATE = X.FIND_DATE",
                "X.targetName","X.introducerName","X.last4","_callingMergedInto","duplicateOf",
                "PDEL1_", "_dailyDeletion","_notionEdits.phone.last4").doesNotContain(" LIMIT ","PHONE_ENC");
        var merged = normalized(sql("selectMergedAssignments", Map.of("id",21L,"code","1")));
        assertThat(merged).contains("_callingMergedFrom", "_callingMergedInto", "H.ORG_MSTR_CODE=S.ORG_MSTR_CODE",
                "H.ORG_CODE=S.ORG_CODE", "R.CALL_SEQ=?", "S.SHEET_ID=?").doesNotContain("PHONE_ENC");
    }

    private static BoundSql sql(String name, Map<String, Object> args) {
        return CONFIG.getMappedStatement(NAMESPACE + name).getBoundSql(args);
    }

    private static String normalized(BoundSql sql) {
        return sql.getSql().replaceAll("\\s+", " ").trim();
    }

    private static List<String> parameters(BoundSql sql) {
        return sql.getParameterMappings().stream().map(ParameterMapping::getProperty).toList();
    }

    @Test
    void highestAssignedLinkedOrImportedRoundIsSharedBySearchColumnFiltersSortAndStats() {
        var params = new HashMap<String,Object>();
        params.put("scopeUnassigned",true);
        params.put("districts",List.of());
        params.put("offset",0);
        params.put("limit",50);
        params.put("column", SheetColumnFilter.column("callStatus").sql());
        params.put("f",Map.of("notion",true, "qLike","%검사%", "sort","callStatus",
                "columns",List.of(new SheetColumnFilter("callStatus", null, List.of("NEW"), false).sql())));
        for (String id : List.of("selectSheets","countSheets","selectColumnValues","selectStatsByStatus","selectStatsByResult")) {
            assertThat(normalized(sql(id, params))).contains("MAX(CALL_SEQ) AS assignedRound", "NR.SHEET_ID = S.SHEET_ID", "_notionImport.duplicateOf",
                    "GREATEST(COALESCE(NR.assignedRound,0), COALESCE(HR.linkedRound,0)", "MAX(C.CALL_SEQ) AS linkedRound",
                    "C.CALL_SEQ IN ('1','2','3','4','5')", "HR.ORG_MSTR_CODE <=> S.ORG_MSTR_CODE", "HR.ORG_CODE <=> S.ORG_CODE",
                    "_notionRounds.v", "_notionRounds.r.\"5\"", "BETWEEN 1 AND 100 THEN 1", "'0차'",
                    "_notionEdits.values.consultTopic", "S.CONSULT_TOPIC", "A.CALL_RESULT_RAW", "S.SHEET_MEMO")
                    .doesNotContain("검사");
        }
        params.put("f",Map.of("sort","callStatus"));
        String page = normalized(sql("selectSheets", params));
        assertThat(page.substring(0, page.indexOf("LIMIT ?"))).contains("NR.assignedRound", "HR.linkedRound", "_notionRounds.r.", "당일콜링");
        params.remove("f");
        assertThat(normalized(sql("selectDistinctStatuses", params))).contains("NR ON", "HR ON", "_notionRounds.r.", "추가회차");
        params.put("id", 42L);
        assertThat(normalized(sql("selectSheetById", params))).contains("HR.linkedRound AS linkedRound", "AND L.SHEET_ID=?");
    }
}
