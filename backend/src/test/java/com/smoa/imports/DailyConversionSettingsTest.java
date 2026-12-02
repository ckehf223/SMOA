package com.smoa.imports;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.config.LibraryContext;
import com.smoa.dailyevangelism.DailyWorkbookImport;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.organization.persistence.BusinessMapper;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class DailyConversionSettingsTest {
    @Test void onlyPermittedRosterIsVisibleToScopedDailyAccounts() throws Exception {
        var mapper=mock(BusinessMapper.class); var library=mock(LibraryContext.class);
        var importer=mock(DailyWorkbookImport.class); var reports=mock(ReportWorkbookService.class);
        var json=new ObjectMapper();var store=new DailyConversionSettings(mapper,mock(RecordsMapper.class),library,json,importer,reports);
        var access=mock(AccessGrant.class);var date=LocalDate.of(2026,12,2);
        when(access.scope()).thenReturn(DataScope.org(Set.of(new DistrictKey("R","1"))));
        when(library.id()).thenReturn("TEST");
        var order=new DailyConversionSettings.Order("3지역","1구역","1","가상활동");
        var excluded=new DailyConversionSettings.Order("3지역","2구역","1","같은이름");
        var options=new DailyConversionSettings.Options(Map.of("찾B",List.of("name","date","reason")),List.of(excluded,order),"v1");
        when(mapper.selectRegionalActivitySetting(eq("TEST"),anyString())).thenReturn(json.writeValueAsString(options));
        when(reports.districts(access)).thenReturn(List.of(new ReportWorkbookService.DistrictOption("R","1","3지역","1구역")));
        when(importer.members(access,date,"R")).thenReturn(List.of(new DailyWorkbookImport.Member("id","가상활동A","1반","R","1","1구역",1)));
        assertThat(store.get(access).order()).isEmpty();
        assertThat(store.get(access).layouts()).isEqualTo(options.layouts());
        assertThat(store.order(access,"R",date)).containsExactly(order);
        assertThatThrownBy(()->store.save(access,options)).hasMessageContaining("전체 구역");
        verify(mapper,never()).saveRegionalActivitySetting(any(),any(),any(),any(),any());
    }
    @Test void validatesDesktopLayoutFieldsAndOrder() {
        var stage=Map.of("찾B",List.of("date","name","reason"));
        var member=new DailyConversionSettings.Order("","","","가상활동");
        assertThatCode(()->DailyConversionSettings.validate(new DailyConversionSettings.Options(stage,List.of(member),"v1"))).doesNotThrowAnyException();
        assertThatThrownBy(()->DailyConversionSettings.validate(new DailyConversionSettings.Options(Map.of("찾B",List.of("name","reason")),List.of(),"")))
            .hasMessageContaining("날짜");
        assertThatThrownBy(()->DailyConversionSettings.validate(new DailyConversionSettings.Options(stage,List.of(member,member),"")))
            .hasMessageContaining("중복");
    }
}
