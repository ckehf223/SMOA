package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;

class DailyStageTeacherSqlTest {
    @Test void omittedTeacherIsPreservedAndExplicitChangesBindToTheSameScopedStageUpdate() throws Exception {
        var config=new Configuration();String resource="mapper/dailyevangelism/DailyEvangelismMapper.xml";
        try(var input=getClass().getClassLoader().getResourceAsStream(resource)) {
            new XMLMapperBuilder(input,config,resource,config.getSqlFragments()).parse();
        }
        var params=new HashMap<String,Object>();
        params.put("toStage","CA");params.put("kind","STAGE");params.put("restore",false);
        params.put("preserveStage",false);params.put("preserveLifecycle",false);params.put("firstFinding",false);
        var statement=config.getMappedStatement(DailyEvangelismMapper.class.getName()+".updateTarget",false);
        assertThat(statement.getBoundSql(params).getSql()).doesNotContain("TEACHER_NAME");
        for(String teacher:List.of("가상 새 교사","")) {
            params.put("teacher",teacher);
            var bound=statement.getBoundSql(params);
            assertThat(bound.getSql().replaceAll("\\s+"," ")).contains("STATUS_CODE = ?","TEACHER_NAME = NULLIF(?,''),","WHERE PERSON_ID = ?")
                    .doesNotContain("가상 새 교사");
            assertThat(bound.getParameterMappings()).extracting(p->p.getProperty()).contains("teacher","personId");
        }
    }
}
