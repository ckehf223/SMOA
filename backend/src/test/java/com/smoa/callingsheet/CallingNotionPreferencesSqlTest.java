package com.smoa.callingsheet;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;
import java.util.HashMap;
import java.util.Map;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import com.smoa.account.UnitOfWork;
import com.smoa.audit.AuditStamp;
import com.smoa.callingsheet.persistence.CallingNotionPreferencesMapper;
import com.smoa.callingsheet.persistence.MyBatisNotionPreferenceRepository;
import com.smoa.config.LibraryContext;
import com.smoa.module.mapper.RecordsMapper;

class CallingNotionPreferencesSqlTest {
    @Test void mapperBindsLibraryAndConfigurationValuesWithoutSqlInterpolation() throws Exception {
        var config=new Configuration();var resource=new ClassPathResource("mapper/callingsheet/CallingNotionPreferencesMapper.xml");
        try(var stream=resource.getInputStream()){new XMLMapperBuilder(stream,config,resource.toString(),config.getSqlFragments()).parse();}
        var parameters=Map.of("libId","LIB-A","code",CallingNotionPreferencesService.VIEWS,"value","[]","stamp",AuditStamp.system());
        for(String operation:java.util.List.of("select","save")) {
            var bound=config.getMappedStatement(CallingNotionPreferencesMapper.class.getName()+"."+operation).getBoundSql(parameters);
            assertThat(bound.getSql()).contains("SYSCFG").doesNotContain("LIB-A");
            assertThat(bound.getParameterMappings()).extracting(p->p.getProperty()).contains("libId","code");
        }
    }
    @Test void repositoriesUseOnlyTheirConfiguredLibraryAndOneSharedWriteLock() {
        var mapper=mock(CallingNotionPreferencesMapper.class);var records=mock(RecordsMapper.class);
        var storage=new HashMap<String,String>();
        when(mapper.select(anyString(),anyString())).thenAnswer(call->storage.get(call.getArgument(0)+"|"+call.getArgument(1)));
        when(mapper.save(anyString(),anyString(),anyString(),any())).thenAnswer(call->{storage.put(call.getArgument(0)+"|"+call.getArgument(1),call.getArgument(2));return 1;});
        UnitOfWork work=new UnitOfWork(){public <T>T execute(java.util.function.Supplier<T> action){return action.get();}};
        var a=mock(LibraryContext.class);when(a.id()).thenReturn("LIB-A");var b=mock(LibraryContext.class);when(b.id()).thenReturn("LIB-B");
        var first=new MyBatisNotionPreferenceRepository(mapper,records,work,a);var second=new MyBatisNotionPreferenceRepository(mapper,records,work,b);
        first.serialized(()->{first.save(CallingNotionPreferencesService.VIEWS,"[]",AuditStamp.system());return null;});
        assertThat(first.read(CallingNotionPreferencesService.VIEWS)).isEqualTo("[]");
        assertThat(second.read(CallingNotionPreferencesService.VIEWS)).isNull();
        verify(records).lockBusinessWrites(eq("LIB-A"),any());verify(records,never()).lockBusinessWrites(eq("LIB-B"),any());
    }
}
