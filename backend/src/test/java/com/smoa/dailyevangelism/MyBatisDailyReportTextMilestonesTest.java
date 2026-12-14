package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.io.InputStream;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import com.smoa.config.LibraryContext;
import com.smoa.districtreport.DistrictDailyReportMapper;
import com.smoa.permission.DistrictKey;

class MyBatisDailyReportTextMilestonesTest {
    @Test
    void reusesCanonicalEventQueryAndBindsTheReadScopeAndSelectedDay() {
        var reports=mock(DistrictDailyReportMapper.class);
        var names=mock(DailyReportTextMapper.class);
        var library=mock(LibraryContext.class);
        when(library.id()).thenReturn("example");
        when(reports.schema()).thenReturn(Map.of("findA",1,"journal",1,"intakeContact",1,"introducerCodes",1,"introducerNames",1));
        when(reports.selectEvents(anyMap())).thenReturn(List.of(Map.of("regionCode","R1","districtCode","D1","baseDate","20261214","metric","hapB","amount",1L)));
        when(names.hapBArrivals(anyMap())).thenReturn(List.of(Map.of("regionCode","R1","districtCode","D1","personId",99L,"name","가상 대상자")));
        var scope=List.of(new DistrictKey("R1","D1"));
        var data=new MyBatisDailyReportTextMilestones(reports,names,library).read(scope,LocalDate.of(2026,12,12),LocalDate.of(2026,12,18),LocalDate.of(2026,12,14));
        assertThat(data.events()).containsExactly(new DailyReportTextMilestones.Event(scope.getFirst(),LocalDate.of(2026,12,14),"hapB",1));
        assertThat(data.hapB()).containsExactly(new DailyReportTextMilestones.Arrival(scope.getFirst(),"99","가상 대상자"));
        var parameters=ArgumentCaptor.forClass(Map.class);
        verify(names).hapBArrivals(parameters.capture());
        assertThat(parameters.getValue()).containsEntry("districts",scope).containsEntry("day","20261214")
                .containsEntry("from","20261212").containsEntry("through","20261218").containsEntry("libraryId","example")
                .containsEntry("findA",true).containsEntry("intakeContact",true);
    }

    @Test
    void hapBNamesUseTheSameManagedPredicateAndDateAsTheCountWithoutContactColumns() throws Exception {
        var configuration=new Configuration();
        for(var path:List.of("mapper/module/RecordsMapper.xml","mapper/module/AnalyticsMapper.xml",
                "mapper/districtreport/DistrictDailyReportMapper.xml","mapper/dailyevangelism/DailyReportTextMapper.xml")) {
            try(InputStream stream=getClass().getClassLoader().getResourceAsStream(path)) {
                new XMLMapperBuilder(stream,configuration,path,configuration.getSqlFragments()).parse();
            }
        }
        var parameters=new HashMap<String,Object>();
        parameters.put("districts",List.of(new DistrictKey("R1","D1")));
        parameters.put("libraryId","example"); parameters.put("day","20261214");
        for(var flag:List.of("introducerCodes","introducerNames","teacherCodes","teacherNames","intakeContact")) parameters.put(flag,true);
        var statement=configuration.getMappedStatement(DailyReportTextMapper.class.getName()+".hapBArrivals");
        String sql=statement.getBoundSql(parameters).getSql().replaceAll("\\s+"," ");
        assertThat(sql).contains("p.HB_DATE=?", "suppressOriginalFinding", "'DELETED'", "QC.LIB_ID = ?", "('PENDING', 'CANCELLED')",
                "s.ORG_MSTR_CODE = ? AND s.ORG_CODE = ?", "FROM candidates p", "p.INTRO_ORG_MSTR_CODE", "valid.EFF_DATE_FROM <= p.HB_DATE")
                .doesNotContain("PHONE", "DAILY_EVANGELISM_TARGET_LOG", "FAIL_DATE");
        parameters.put("introducerCodes",false); parameters.put("introducerNames",false);
        parameters.put("teacherCodes",false); parameters.put("teacherNames",false); parameters.put("intakeContact",false);
        sql=statement.getBoundSql(parameters).getSql().replaceAll("\\s+"," ");
        assertThat(sql).contains("NULL AS INTRO_ORG_MSTR_CODE", "NULL AS INTRO_ORG_NAME").doesNotContain("CALLING_SHEET");
    }
}
