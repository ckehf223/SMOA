package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import com.smoa.audit.AuditStamp;
import com.smoa.intake.YeobeakApplicationService;

class DailyDeletionSqlTest {
    @Test void allApprovalStatementsBindIdentifiersAndRetainOriginalApplicationsAndConsents() throws Exception {
        var c=new Configuration();
        for(var resource:List.of("mapper/dailyevangelism/DailyDeletionMapper.xml","mapper/intake/YeobeakApplicationMapper.xml","mapper/account/AccountMapper.xml")) {
            try(var in=getClass().getClassLoader().getResourceAsStream(resource)) {
                new XMLMapperBuilder(in,c,resource,c.getSqlFragments()).parse();
            }
        }
        var params=new LinkedHashMap<String,Object>();
        params.put("storageKey","fixture");params.put("libraryId","fixture");params.put("personId",1L);
        params.put("lock",false);params.put("code","FBDEL1_00000000-0000-0000-0000-000000000001");params.put("value","{}");
        params.put("callIds",List.of(1L));
        params.put("id","00000000-0000-0000-0000-000000000001");
        params.put("stamp",new AuditStamp("fixture-admin","가상 관리자","0.0.0.1",java.time.LocalDateTime.parse("2026-12-04T04:30:00")));
        var queries=new LinkedHashMap<String,Object>();
        for(var id:List.of("requests","insertRequest","updateRequest","person","sheets","calls","callOwners","assignments","sheetCalls","events","documents","updateDocument","archiveApplications","deleteCalls","deleteSheetCalls","deleteAssignments","deleteSheets","deleteEvents","deletePerson")) {
            var compiled=sql(c,DailyDeletionMapper.class.getName()+'.'+id,params);queries.put(id,compiled);
            String sql=compiled.get("sql").toString();
            assertThat(sql).doesNotContain("${",";","DELETE FROM YEOBEAK_APPLICATION","DELETE FROM CONSENTLOG");
            if(id.startsWith("delete")) assertThat(sql).contains(id.equals("deleteCalls")?"CALL_ID IN":"PERSON_ID=?");
        }
        params.put("districts",List.of(Map.of("regionCode","R1","districtCode","D1")));params.put("unassigned",false);
        params.put("f",new YeobeakApplicationService.Filter(null,null,null,null,"all",null,1,25,0));
        for(var id:List.of("page","count","detail")) queries.put("application."+id,sql(c,"com.smoa.intake.persistence.YeobeakApplicationMapper."+id,params));
        params.put("districts",List.of(Map.of("regionCode","R2","districtCode","D1")));
        queries.put("application.otherScope",sql(c,"com.smoa.intake.persistence.YeobeakApplicationMapper.page",params));
        queries.put("account.delete",sql(c,"com.smoa.account.persistence.AccountMapper.deleteAccount",params));
        String out=System.getenv("SMOA_APPROVAL_SQL_EVIDENCE");
        if(out!=null) Files.writeString(Path.of(out),new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(queries));
    }
    private static Map<String,Object> sql(Configuration config,String id,Map<String,Object> params) {
        var bound=config.getMappedStatement(id).getBoundSql(params);var meta=config.newMetaObject(params);
        var names=new java.util.ArrayList<String>();var values=new java.util.ArrayList<Object>();
        for(var p:bound.getParameterMappings()) {
            var name=p.getProperty();names.add(name);
            Object value=bound.hasAdditionalParameter(name)?bound.getAdditionalParameter(name):meta.getValue(name);
            if(value instanceof java.time.temporal.TemporalAccessor) value=value.toString().replace('T',' ');
            values.add(value);
        }
        return Map.of("sql",bound.getSql().replaceAll("\\s+"," ").strip(),"names",names,"parameters",values);
    }
}
