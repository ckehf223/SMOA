package com.smoa.intake.qualification;

import static org.assertj.core.api.Assertions.assertThat;
import java.util.*;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;
import com.smoa.intake.persistence.QualificationMapper;

class QualificationSqlContractTest {
    @Test void assignmentUsesBoundValuesAndOnlyAnUnassignedOriginalCanBeLocked() throws Exception {
        var c=new Configuration();String file="mapper/intake/QualificationMapper.xml";
        try(var in=getClass().getClassLoader().getResourceAsStream(file)){new XMLMapperBuilder(in,c,file,c.getSqlFragments()).parse();}
        for(var method:QualificationMapper.class.getDeclaredMethods())assertThat(c.hasStatement(QualificationMapper.class.getName()+'.'+method.getName())).isTrue();
        var params=Map.<String,Object>of("id","00000000-0000-4000-8000-000000000000","employeeName","UNTRUSTED_LITERAL");
        String pending=sql(c,"lockPending",params);
        assertThat(pending).contains("P.EMPL_ID IS NULL","P.STATUS_CODE='NEW'","S.EMPL_ID IS NULL","S.ORG_MSTR_CODE IS NULL","S.ORG_CODE IS NULL","NOT EXISTS","FOR UPDATE","A.APPLICATION_ID=?");
        String person=sql(c,"assignPerson",params),sheet=sql(c,"assignSheet",params),finding=sql(c,"insertFinding",params);
        assertThat(person).contains("STATUS_CODE='CB'","INTRO_CLASS_NAME=?","FIND_DATE=?","EMPL_ID IS NULL").doesNotContain("UNTRUSTED_LITERAL");
        assertThat(sheet).contains("ROW_VERSION=ROW_VERSION+1","FIND_DATE=?","APPLICATION_ID=?","ORG_CODE IS NULL");
        assertThat(finding).contains("'NEW'","'CB'","NOT EXISTS","L.EVENT_KIND='NEW'");
        assertThat(sql(c,"save",params)).contains("LIB_ID,CONFIG_CODE","ON DUPLICATE KEY UPDATE");
        assertThat(person).doesNotContain("AGE=?");assertThat(sheet).doesNotContain("AGE=?");
        var ageParams=new HashMap<String,Object>(params);ageParams.put("age","27");
        assertThat(sql(c,"assignPerson",ageParams)).contains("AGE=?").doesNotContain("AGE=27");
        assertThat(sql(c,"assignSheet",ageParams)).contains("AGE=?").doesNotContain("AGE=27");
    }
    static String sql(Configuration c,String id,Map<String,Object> p){return c.getMappedStatement(QualificationMapper.class.getName()+'.'+id).getBoundSql(p).getSql().replaceAll("\\s+"," ").strip();}
}
