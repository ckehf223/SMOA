package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.Map;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DuplicateKeyException;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;

class DailyCreateRetrySqlTest {
    @Test void ledgerReadsAndWritesBindTheLibraryAndExactKeyAndNeverReplaceAnExistingReceipt() throws Exception {
        var config=new Configuration();String resource="mapper/dailyevangelism/DailyEvangelismMapper.xml";
        try(var input=getClass().getClassLoader().getResourceAsStream(resource)) {
            new XMLMapperBuilder(input,config,resource,config.getSqlFragments()).parse();
        }
        var params=Map.of("storageKey","fixture","fromKey","DC1_"+"a".repeat(64),
                "snapshot","{}","stamp",AuditStamp.system());
        var read=config.getMappedStatement(DailyEvangelismMapper.class.getName()+".selectDraft",false).getBoundSql(params);
        assertThat(read.getSql().replaceAll("\\s+"," ")).contains("LIB_ID=? AND CONFIG_CODE=?")
                .doesNotContain("LIKE","BETWEEN","fixture");
        assertThat(read.getParameterMappings()).extracting(p->p.getProperty()).containsExactly("storageKey","fromKey");
        var write=config.getMappedStatement(DailyEvangelismMapper.class.getName()+".insertCreateRequest",false).getBoundSql(params);
        assertThat(write.getSql().replaceAll("\\s+"," ")).contains("INSERT INTO SYSCFG")
                .doesNotContain("ON DUPLICATE","UPDATE","DELETE","${","fixture");
        assertThat(write.getParameterMappings()).extracting(p->p.getProperty()).startsWith("storageKey","fromKey","snapshot");
    }

    @Test void aDuplicateInsertIsAnErrorSoTheEnclosingDraftTransactionCanRollBack() {
        var mapper=mock(DailyEvangelismMapper.class);var library=mock(LibraryContext.class);
        when(library.id()).thenReturn("fixture");
        when(mapper.insertCreateRequest(anyMap())).thenThrow(new DuplicateKeyException("fixture duplicate"));
        var repo=new MyBatisDailyEvangelismRepository(mapper,library,null,null,null,null,event -> {});
        assertThatThrownBy(()->repo.recordCreateRequest("DC1_"+"a".repeat(64),"{}",AuditStamp.system()))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_CREATE_REQUEST_CONFLICT");
    }
}
