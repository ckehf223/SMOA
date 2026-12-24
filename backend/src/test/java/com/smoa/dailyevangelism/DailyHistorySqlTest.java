package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.*;
import java.util.HashMap;
import java.util.Map;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;
import com.smoa.audit.AuditStamp;

class DailyHistorySqlTest {
    private Configuration configuration() throws Exception {
        var configuration=new Configuration();
        for(String resource:new String[]{"mapper/module/RecordsMapper.xml","mapper/dailyevangelism/DailyEvangelismMapper.xml"}) {
            try(var input=getClass().getClassLoader().getResourceAsStream(resource)) {
                new XMLMapperBuilder(input,configuration,resource,configuration.getSqlFragments()).parse();
            }
        }
        return configuration;
    }
    @Test void qualificationQueryLimitsBothDistrictKeysAndTheVisiblePersonIds() throws Exception {
        var query=Map.of("regionCode","R1","districtCode","D1","storageKey","TEST","personIds",java.util.List.of(1L,2L));
        var sql=configuration().getMappedStatement(DailyEvangelismMapper.class.getName()+".qualificationDecisions",false)
                .getBoundSql(query).getSql().replaceAll("\\s+"," ");
        assertThat(sql).contains("q.LIB_ID=?","s.ORG_MSTR_CODE=?","s.ORG_CODE=?","s.PERSON_ID IN",
                "CONCAT('QAPP_',s.APPLICATION_ID)","$.finalDecision","$.automaticDecision","HAVING COUNT(*)=1")
                .doesNotContain("$.detail","PHONE","PERSON_NAME");
    }
    @Test void backwardStageWritesOnlyExplicitlyClearedMilestonesWithoutReplacingThePriorArrivalDateOrRemovingHistory() throws Exception {
        var query=new HashMap<String,Object>();query.put("toStage","HB");query.put("restore",false);query.put("kind","STAGE");
        query.put("preserveStage",false);query.put("preserveLifecycle",false);query.put("firstFinding",false);query.put("personId",1L);
        query.put("date","20261213");query.put("teacher",null);query.put("stamp",AuditStamp.system());
        query.put("clearedMilestones",Map.of("habADate",""));
        var statement=configuration().getMappedStatement(DailyEvangelismMapper.class.getName()+".updateTarget",false);
        String sql=statement.getBoundSql(query).getSql().replaceAll("\\s+"," ");
        assertThat(sql).contains("STATUS_CODE = ?","HB_DATE = COALESCE","HA_DATE = NULL")
                .containsPattern("NULLIF\\(\\s*HB_DATE\\s*,\\s*''\\)\\s*,\\s*\\?")
                .doesNotContain("DELETE","DROP TABLE","MP_DATE = NULL","CA_DATE = NULL","HB_DATE = NULL","TEACHER_NAME");
        query.put("clearedMilestones",Map.of());
        assertThat(statement.getBoundSql(query).getSql()).doesNotContain("HA_DATE = NULL");
    }
    @Test void journalAndTargetProjectionExposeAuthoritativeMilestoneMetadataEvenWhenSqlNullKeysAreOmittedByMyBatis() throws Exception {
        var configuration=configuration();
        var query=Map.<String,Object>of("regionCode","L3","districtCode","G1","from","20261213","to","20261213",
                "intakeAvailable",false,"journalAvailable",true,"introducerCodes",false,"introducerNames",false,"introducerEmployeeName",false);
        for(String name:new String[]{"targets","listChanges"}) {
            String sql=configuration.getMappedStatement(DailyEvangelismMapper.class.getName()+"."+name,false).getBoundSql(query).getSql().replaceAll("\\s+"," ");
            assertThat(sql).contains("authoritativeStageDates","p.HB_DATE AS habBDate","p.HA_DATE AS habADate","p.SC_DATE AS cardReceivedDate","p.SD_DATE AS centerRegisteredDate");
        }
    }
}
