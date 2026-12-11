package com.smoa.organization;

import static org.assertj.core.api.Assertions.assertThat;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.organization.persistence.BusinessMapper;

class CommonCodeSqlTest {
    @Test void deletionBindsExactKeysAndEveryReferenceGroupProducesRunnableReadOnlySql() throws Exception {
        var config=new Configuration(); String resource="mapper/organization/BusinessMapper.xml";
        try(var input=getClass().getClassLoader().getResourceAsStream(resource)) {
            new XMLMapperBuilder(input,config,resource,config.getSqlFragments()).parse();
        }
        var exported=new LinkedHashMap<String,Object>();
        for(String group:List.of("CA01","PS01","PS02","PS03","PS04","AT01","AT02","AT03","AT04","AT05","JD01","CUSTOM")) {
            var params=Map.<String,Object>of("group",group,"code","001","name","당일콜링","version","a".repeat(64));
            var bound=config.getMappedStatement(BusinessMapper.class.getName()+".countCodeReferences").getBoundSql(params);
            var values=new ArrayList<Object>();
            for(var mapping:bound.getParameterMappings()) values.add(params.get(mapping.getProperty()));
            String sql=bound.getSql().replaceAll("\\s+"," ").trim();
            assertThat(sql).startsWith("SELECT").doesNotContain("당일콜링","001");
            exported.put(group,Map.of("sql",sql,"values",values));
        }
        var keys=Map.<String,Object>of("group","CA01","code","6","version","a".repeat(64));
        var deletion=config.getMappedStatement(BusinessMapper.class.getName()+".deleteCode").getBoundSql(keys);
        assertThat(deletion.getSql().replaceAll("\\s+"," ")).contains("WHERE PATTERN_ID=? AND BASE_CODE=?","SHA2(JSON_ARRAY(");
        assertThat(deletion.getParameterMappings()).extracting(x->x.getProperty()).containsExactly("group","code","version");
        assertThat(config.getMappedStatement(BusinessMapper.class.getName()+".selectCodeForUpdate").getBoundSql(keys).getSql()).contains("FOR UPDATE");
        Path output=Path.of("build","common-code-reference-sql.json");Files.createDirectories(output.getParent());
        new ObjectMapper().writerWithDefaultPrettyPrinter().writeValue(output.toFile(),exported);
    }
}
