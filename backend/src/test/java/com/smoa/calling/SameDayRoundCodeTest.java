package com.smoa.calling;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.anyMap;
import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.Test;
import com.smoa.callingsheet.RoundEntry;
import com.smoa.config.LibraryContext;
import com.smoa.module.mapper.*;
import com.smoa.permission.DataScope;

class SameDayRoundCodeTest {
    @Test void canonicalAndLegacyLabelsAlwaysResolveToOneSameDayRound() {
        for(String value:List.of("001","6","당일","당일콜링","당일 콜링"))
            assertThat(CallingRules.parseRound(value,false).label()).isEqualTo("당일콜링");
        assertThat(CallingRules.parseRound("1",false).label()).isEqualTo("1차");
        assertThat(RoundEntry.DEFAULT_CODES).contains("001").doesNotContain("6");
    }
    @Test void databaseReadsIgnoreOldSourceLabelsAndNewWritesUse001() {
        var mapper=mock(CallingMapper.class);
        var repository=new MyBatisCallingRepository(mapper,mock(RecordsMapper.class),mock(LibraryContext.class));
        when(mapper.selectCallingOptions(anyMap())).thenReturn(List.of(Map.of("caller","가상","roundCode","001","roundName","당일","result","부재")));
        assertThat(repository.options(DataScope.all())).singleElement().satisfies(row->assertThat(row.round().label()).isEqualTo("당일콜링"));
        when(mapper.insertCallingRecord(anyMap())).thenAnswer(invocation->{Map<String,Object> row=invocation.getArgument(0);row.put("id",1L);return 1;});
        var subject=new CallingRecord.Subject(null,"가상 대상",null,null,null,null,null,false);
        repository.insert(new CallingRecord(null,0,subject,LocalDate.parse("2026-12-11"),null,"가상 콜링자",
            CallingRules.parseRound("당일",false),new CallingRecord.Outcome("부재",null,null),null));
        verify(mapper).insertCallingRecord(argThat(row->row.get("roundCode").equals("001")&&row.get("roundName").equals("당일콜링")));
    }
}
