package com.smoa.records;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import com.smoa.permission.DistrictKey;

class PersonDeletionSqlTest {
    Configuration configuration()throws Exception{
        var c=new Configuration();for(String file:List.of("mapper/module/RecordsMapper.xml","mapper/module/AnalyticsMapper.xml","mapper/module/PersonDeletionMapper.xml","mapper/dailyevangelism/DailyEvangelismMapper.xml","mapper/callingsheet/CallingSheetMapper.xml"))
            try(var in=getClass().getClassLoader().getResourceAsStream(file)){new XMLMapperBuilder(in,c,file,c.getSqlFragments()).parse();}return c;
    }
    @Test void currentListCountAndExportFilterDeletionWhileDetailAndIncludeDeletedAllowRecovery()throws Exception{
        var c=configuration();var f=new HashMap<String,Object>();f.put("includeDeleted",false);f.put("limit",20);f.put("offset",0);
        var p=new HashMap<String,Object>();p.put("f",f);p.put("shape",Map.of());p.put("libraryId","L");p.put("scopeAll",false);p.put("unassigned",false);p.put("districts",List.of(new DistrictKey("R","D")));p.put("id","101");
        for(String name:List.of("selectCanonicalPeople","countCanonicalPeople")){
            var sql=c.getMappedStatement("com.smoa.module.mapper.RecordsMapper."+name).getBoundSql(p).getSql().replaceAll("\\s+"," ");
            assertThat(sql).contains("PDEL1_","T.deleted=0","T.ORG_MSTR_CODE = ? AND T.ORG_CODE = ?").doesNotContain("${");
            f.put("includeDeleted",true);assertThat(c.getMappedStatement("com.smoa.module.mapper.RecordsMapper."+name).getBoundSql(p).getSql()).doesNotContain("T.deleted=0");f.put("includeDeleted",false);
        }
        assertThat(c.getMappedStatement("com.smoa.module.mapper.RecordsMapper.selectCanonicalPerson").getBoundSql(p).getSql()).contains("AS deleted").doesNotContain("T.deleted=0");
        var target=new HashMap<>(p);target.put("personId",101L);target.put("regionCode","R");target.put("districtCode","D");target.put("lockTarget",false);
        assertThat(c.getMappedStatement("com.smoa.dailyevangelism.DailyEvangelismMapper.targetForm").getBoundSql(target).getSql()).contains("CONCAT('PDEL1_',p.PERSON_ID)").doesNotContain("${");
    }
    @Test void metadataAndDraftCheckUseBoundIdentifiersAndDoNotRewriteBusinessTables()throws Exception{
        var c=configuration();var p=Map.of("libraryId","L","code","PDEL1_101","personId","101","value","{}","stamp",com.smoa.audit.AuditStamp.system());
        var save=c.getMappedStatement(PersonDeletionMapper.class.getName()+".save").getBoundSql(p);
        assertThat(save.getSql()).contains("INSERT INTO SYSCFG").doesNotContain("DELETE ","UPDATE PERSON_MSTR","DAILY_EVANGELISM_TARGET_LOG");
        assertThat(save.getParameterMappings()).extracting(x->x.getProperty()).contains("libraryId","code","value");
        assertThat(c.getMappedStatement(PersonDeletionMapper.class.getName()+".pendingDrafts").getBoundSql(p).getSql()).contains("E.personId=CAST(? AS CHAR)");
    }
}
