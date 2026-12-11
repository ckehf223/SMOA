package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;
import com.smoa.audit.AuditStamp;

class DailyHoldSqlTest {
    @Test void holdWritesOnlySystemMetadataAndProgressChecksBindTheirValues() throws Exception {
        var config=new Configuration();
        String resource="mapper/dailyevangelism/DailyHoldMapper.xml";
        try(var input=getClass().getClassLoader().getResourceAsStream(resource)) {
            new XMLMapperBuilder(input,config,resource,config.getSqlFragments()).parse();
        }
        var values=new HashMap<String,Object>(Map.of("storageKey","fixture","code","HLD1_77","personId",77L,
                "regionCode","R1","districtCode","D1","value","{}","revision","fixture-revision","draftCode","DD1_fixture","stamp",AuditStamp.system()));
        values.put("confirmedCode","DR1_fixture");
        values.put("applicationId","00000000-0000-0000-0000-000000000001");
        for (String id:List.of("read","lock","list","pendingApplications","insert","update","conflicts","applications","applicationSheets","applicationExists")) {
            String sql=config.getMappedStatement(DailyHoldMapper.class.getName()+'.'+id).getBoundSql(values).getSql().replaceAll("\\s+"," ").strip();
            assertThat(sql).doesNotContain("${",";","UPDATE PERSON_MSTR","UPDATE CALLING_SHEET","DELETE FROM","INSERT INTO PERSON_MSTR");
            if (id.equals("pendingApplications")) assertThat(sql).contains("Q.LIB_ID=?","$.regionCode","$.districtCode","$.status","'PENDING'","P.STATUS_CODE='NEW'","S.EMPL_ID IS NULL","NOT EXISTS","YRS1_");
            if (id.equals("insert") || id.equals("update")) assertThat(sql).contains("SYSCFG");
            if (id.equals("update")) assertThat(sql).contains("$.revision","$.state","'HELD'");
            if (id.equals("conflicts")) {
                assertThat(sql).contains("DAILY_EVANGELISM_TARGET_LOG","CALLING_SHEET_CALL","JSON_CONTAINS",
                        "R.LIB_ID=?","R.CONFIG_CODE LIKE 'DR1!_%' ESCAPE '!'","R.CONFIG_CODE<>?",
                        "JSON_OBJECT('personId',CAST(? AS CHAR)),'$.targets'","AS otherConfirmedReports");
                assertThat(config.getMappedStatement(DailyHoldMapper.class.getName()+'.'+id).getBoundSql(values)
                        .getParameterMappings()).extracting(p->p.getProperty()).contains("confirmedCode","personId");
            }
            if (id.equals("applicationSheets")) assertThat(sql).doesNotContain("SYS_RUSR_ID");
        }
    }
}
