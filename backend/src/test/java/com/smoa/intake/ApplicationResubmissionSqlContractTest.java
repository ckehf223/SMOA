package com.smoa.intake;

import static org.assertj.core.api.Assertions.assertThat;
import java.util.Map;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;
import com.smoa.intake.persistence.ApplicationResubmissionMapper;

class ApplicationResubmissionSqlContractTest {
    @Test void resubmissionOnlyInsertsANewPersonSheetAndFindingAndNeverChangesOriginalApplicationOrConsent() throws Exception {
        var config=new Configuration();String resource="mapper/intake/ApplicationResubmissionMapper.xml";
        try(var in=getClass().getClassLoader().getResourceAsStream(resource)){new XMLMapperBuilder(in,config,resource,config.getSqlFragments()).parse();}
        for(var method:ApplicationResubmissionMapper.class.getDeclaredMethods())assertThat(config.hasStatement(ApplicationResubmissionMapper.class.getName()+'.'+method.getName())).isTrue();
        var params=Map.<String,Object>of("lock",true,"name","UNTRUSTED_LITERAL");
        assertThat(sql(config,"application",params)).contains("FROM YEOBEAK_APPLICATION A","A.PERSON_ID AS originPersonId");
        assertThat(sql(config,"person",params)).contains("FOR UPDATE","HLD1_","deletionPending");
        assertThat(sql(config,"insertPerson",params)).contains("INSERT INTO PERSON_MSTR","STATUS_CODE","HA_DATE","FAIL_DATE").doesNotContain("UNTRUSTED_LITERAL","'CB'");
        assertThat(sql(config,"insertSheet",params)).contains("INSERT INTO CALLING_SHEET","CONSENT_VERSION","CONSENT_DTTM","APPLICATION_DETAIL_ENC");
        assertThat(sql(config,"insertFinding",params)).contains("INSERT INTO DAILY_EVANGELISM_TARGET_LOG","'NEW'","TO_STAGE").doesNotContain("'CB'");
        for(String operation:new String[]{"insertPerson","insertSheet","insertFinding","setPersonPhone","save"})
            assertThat(sql(config,operation,params)).doesNotContain("UPDATE YEOBEAK_APPLICATION","INSERT INTO YEOBEAK_APPLICATION","UPDATE CONSENTLOG","INSERT INTO CONSENTLOG","DELETE FROM");
    }
    static String sql(Configuration c,String id,Map<String,Object> p){return c.getMappedStatement(ApplicationResubmissionMapper.class.getName()+'.'+id).getBoundSql(p).getSql().replaceAll("\\s+"," ").strip();}
}
