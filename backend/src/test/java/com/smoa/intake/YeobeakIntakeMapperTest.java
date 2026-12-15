package com.smoa.intake;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

import com.smoa.intake.persistence.YeobeakIntakeMapper;

class YeobeakIntakeMapperTest {
    private final Configuration configuration = new Configuration();

    YeobeakIntakeMapperTest() throws Exception {
        String resource="mapper/intake/YeobeakIntakeMapper.xml";
        try (var stream=getClass().getClassLoader().getResourceAsStream(resource)) {
            new XMLMapperBuilder(stream,configuration,resource,configuration.getSqlFragments()).parse();
        }
    }

    @Test
    void automaticFindingUsesTheOriginalPersonIdForTheSheetConsentAndJournal() {
        var row=Map.<String,Object>of("autoAssigned",true,"personId",77L,"employeeId",88L,
                "regionCode","R1","districtCode","D3","findDate","20261129");
        assertThat(sql("insertSheet",row)).contains("EMPL_ID, EMPL_NAME_HAN, ORG_MSTR_CODE, ORG_CODE, FIND_DATE");
        assertThat(sql("insertPerson",row)).contains("EMPL_ID, FIND_DATE, SEX_CODE, INTRO_ORG_MSTR_CODE, INTRO_ORG_CODE")
                .contains("'CB'").doesNotContain("'NEW'");
        assertThat(sql("insertFinding",row)).contains("INSERT INTO DAILY_EVANGELISM_TARGET_LOG", "'NEW'", "'CB'");
        for (String operation:java.util.List.of("linkPerson","insertConsent","insertFinding")) {
            var bound=configuration.getMappedStatement(YeobeakIntakeMapper.class.getName()+"."+operation).getBoundSql(row);
            assertThat(bound.getParameterMappings()).anyMatch(mapping->mapping.getProperty().equals("personId"));
        }
        assertThat(sql("members",Map.of("date","20261129"))).contains("E.EFF_DATE_FROM <= ?", "E.EFF_DATE_TO >= ?",
                "O.USE_IND='Y' AND D.USE_IND='Y'", "LEFT JOIN ORGDTL D ON D.ORG_MSTR_CODE=E.ORG_MSTR_CODE AND D.ORG_CODE=E.ORG_CODE");
    }

    @Test
    void assignedAndReviewIntakesBothCreateANewSheetLinkedOnceByApplicationId() {
        for (boolean assigned : java.util.List.of(true, false)) {
            var row = Map.<String, Object>of("autoAssigned", assigned);
            assertThat(sql("insertSheet", row)).contains("INSERT INTO CALLING_SHEET (APPLICATION_ID, APPLIED_DTTM",
                    "CALL_STATUS", "'NEW'").doesNotContain("OWNER_USER_ID");
            assertThat(sql("linkPerson", row)).contains("UPDATE CALLING_SHEET SET PERSON_ID = ?",
                    "WHERE APPLICATION_ID = ? AND PERSON_ID IS NULL");
        }
    }

    @Test
    void pendingIntakeKeepsItsOriginalUnassignedState() {
        var row=Map.<String,Object>of("autoAssigned",false);
        assertThat(sql("insertSheet",row)).doesNotContain("EMPL_ID", "ORG_MSTR_CODE", "ORG_CODE", "FIND_DATE");
        assertThat(sql("insertPerson",row)).contains("'NEW'")
                .doesNotContain("'CB'", "EMPL_ID", "FIND_DATE", "INTRO_ORG_MSTR_CODE");
    }

    @Test
    void bothAssignedAndPendingPeopleKeepTheApplicationTimeAndYeobeakClassifications() {
        for (boolean assigned : java.util.List.of(true, false)) {
            var row = Map.<String,Object>of("autoAssigned", assigned, "foundTime", "1109",
                    "type1", "GC", "type2", "노방", "tool", "여백");
            var bound = configuration.getMappedStatement(YeobeakIntakeMapper.class.getName()+".insertPerson").getBoundSql(row);
            assertThat(bound.getSql().replaceAll("\\s+"," ")).contains("FIND_TIME, TYPE1, TYPE2, FIND_TOOL");
            assertThat(bound.getParameterMappings().stream().map(mapping -> mapping.getProperty()).toList())
                    .containsSubsequence("foundTime", "type1", "type2", "tool");
        }
        var bound = configuration.getMappedStatement(YeobeakIntakeMapper.class.getName()+".insertFinding")
                .getBoundSql(Map.of("autoAssigned",true));
        assertThat(bound.getSql().replaceAll("\\s+"," ")).contains("FIND_DATE, TYPE1, TYPE2, TO_STAGE");
        assertThat(bound.getParameterMappings().stream().map(mapping -> mapping.getProperty()).toList())
                .containsSubsequence("findDate", "type1", "type2");
    }

    private String sql(String operation,Map<String,Object> row) {
        return configuration.getMappedStatement(YeobeakIntakeMapper.class.getName()+"."+operation)
                .getBoundSql(row).getSql().replaceAll("\\s+"," ").strip();
    }
}
