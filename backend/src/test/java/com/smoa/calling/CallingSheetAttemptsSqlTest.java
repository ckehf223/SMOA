package com.smoa.calling;

import static org.assertj.core.api.Assertions.assertThat;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import com.fasterxml.jackson.databind.ObjectMapper;

class CallingSheetAttemptsSqlTest {
    @Test void scopedCanonicalProjectionAndRequestBindingsCanRunAgainstDisposableTables() throws Exception {
        var config=new Configuration();
        for (String resource:List.of("mapper/module/RecordsMapper.xml","mapper/module/AnalyticsMapper.xml","mapper/module/CallingMapper.xml","mapper/callingsheet/CallingSheetMapper.xml"))
            try(var input=getClass().getClassLoader().getResourceAsStream(resource)) {
                new XMLMapperBuilder(input,config,resource,config.getSqlFragments()).parse();
            }
        var params=new LinkedHashMap<String,Object>();
        params.put("all",false); params.put("unassigned",false); params.put("scopeUnassigned",false);
        params.put("districts",List.of(Map.of("regionCode","R1","districtCode","D1")));
        params.put("sheetIds",List.of(1L)); params.put("offset",0); params.put("limit",25);
        params.put("id",1); params.put("f",Map.of("sort","id","desc",false));
        var statements=new LinkedHashMap<String,Object>();
        for (String name:List.of("selectSheets","countSheets","selectStatsByStatus","selectStatsByResult","selectSheetById"))
            statements.put(name,statement(config,"com.smoa.callingsheet.persistence.CallingSheetMapper."+name,params));
        statements.put("selectSheetCalls",statement(config,"com.smoa.module.mapper.CallingMapper.selectSheetCalls",params));
        var filtered=new LinkedHashMap<>(params);
        filtered.put("f",Map.of("sort","callResult","desc",false,"callResultLike","%만픽%"));
        statements.put("filteredSheets",statement(config,"com.smoa.callingsheet.persistence.CallingSheetMapper.selectSheets",filtered));
        String sql=((Map<?,?>)statements.get("selectSheetCalls")).get("sql").toString();
        assertThat(sql).contains("CALLING_SHEET_CALL","S.ORG_MSTR_CODE = ?","c.ORG_MSTR_CODE = ?",
                "c.ORG_CODE <=> S.ORG_CODE", "c.CALL_EMPL_NAME_HAN AS caller")
                .doesNotContain("L.ACTOR_ID", "AS callerEmployeeId");
        assertThat(((Map<?,?>)statements.get("selectSheets")).get("sql").toString())
                .contains("RPAD(NULLIF(C.CALL_TIME, ''), 6, '0') DESC", "C.CALL_ID DESC",
                        "$.f._manualCallResult.v", "$.f._manualCallResult.calls.\"", "A.ROW_VERSION AS CHAR");
        for (String name : List.of("selectSheets", "selectStatsByResult", "selectSheetById", "filteredSheets"))
            assertThat(((Map<?,?>)statements.get(name)).get("sql").toString()).as(name)
                    .contains("$.f._manualCallResult", "A.ROW_VERSION AS CHAR");
        Path output=Path.of("build","calling-attempt-sql.json");
        Files.createDirectories(output.getParent());
        new ObjectMapper().writerWithDefaultPrettyPrinter().writeValue(output.toFile(),statements);
    }
    private static Map<String,Object> statement(Configuration config,String id,Map<String,Object> params) {
        var bound=config.getMappedStatement(id).getBoundSql(params);
        var values=new ArrayList<Object>();
        for(var mapping:bound.getParameterMappings()) {
            String key=mapping.getProperty();
            values.add(bound.hasAdditionalParameter(key)?bound.getAdditionalParameter(key):config.newMetaObject(params).getValue(key));
        }
        return Map.of("sql",bound.getSql().replaceAll("\\s+"," ").trim(),"values",values);
    }
}
