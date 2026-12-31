package com.smoa.analytics;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.io.ByteArrayInputStream;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import com.smoa.access.AccessGrant;
import com.smoa.analysis.PerformanceParticipation;
import com.smoa.common.ApiException;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.District;
import com.smoa.reference.ReferenceRepository;
import com.smoa.scope.ScopeEnforcer;
import com.smoa.security.CurrentAccount;
import com.smoa.settings.SystemSettingsService;

class ClassReportServiceTest {
    private static final DistrictKey FIRST=new DistrictKey("R1","D1"),PEER=new DistrictKey("R1","D3"),OTHER=new DistrictKey("R1","D4");
    private final AnalyticsMapper mapper=mock(AnalyticsMapper.class);
    private final AnalyticsService analytics=mock(AnalyticsService.class);
    private final ReferenceRepository reference=mock(ReferenceRepository.class);
    private final PerformanceParticipation participation=mock(PerformanceParticipation.class);
    private final AccessGrant grant=new AccessGrant(null,"fixture","가상",true,false,
            Map.of("classData",new ActionPermission(true,true,false,true)),Map.of(),DataScope.org(Set.of(FIRST)));
    private final ClassReportScope scopes=new ClassReportScope(mapper,reference,new ScopeEnforcer(reference));
    private final PerformanceService service=new PerformanceService(analytics,mapper,participation,scopes,mock(SystemSettingsService.class));

    ClassReportServiceTest(){
        when(reference.activeDistricts()).thenReturn(Set.of(FIRST,PEER,OTHER));
        when(reference.districts()).thenReturn(List.of(new District(FIRST,"1구역",true),new District(PEER,"3구역",true),new District(OTHER,"4구역",true)));
        when(reference.displayCodes("PS02")).thenReturn(Map.of("1B","1반","2B","2반"));
        when(analytics.classNames()).thenReturn(Map.of("1B","1반","2B","2반"));
        when(analytics.districtNames(any(), any())).thenAnswer(call->{DataScope scope=call.getArgument(0);
            var names=new java.util.LinkedHashMap<DistrictKey,String>();
            for(var d:reference.districts())if(scope.covers(d.key()))names.put(d.key(),d.name());return names;});
        when(mapper.currentDistrictClasses(anyString())).thenReturn(List.of(
                row("D1","1B",0),row("D3","1B",0),row("D4","2B",0)));
        when(mapper.dashboardSchema()).thenReturn(Map.of());
        when(mapper.selectPerformancePeople(anyMap(),any(),anyList(),anyBoolean())).thenReturn(List.of(
                row("D1","1B",2),row("D3","1B",3),row("D3","2B",100),row("D4","1B",200)));
        when(participation.read(any(),any(),any(),nullable(String.class),anyMap())).thenReturn(PerformanceParticipation.Summary.empty());
    }
    @Test
    void summaryAndWorkbookIncludePeersButExcludeOtherClassesAndDistricts() throws Exception {
        var result=service.overview(grant,"classData","2026-11-01","2026-11-30",null,null,"1반",null);
        assertThat(result.rows()).singleElement().satisfies(r->{assertThat(r.group()).isEqualTo("1반");assertThat(r.values().get("findings")).isEqualTo(5);});
        assertThat(result.total().get("findings")).isEqualTo(5);
        verify(mapper).selectPerformancePeople(anyMap(),argThat(f->f.className().equals("1B")&&f.classScope().size()==1),
                argThat(keys->Set.copyOf(keys).equals(Set.of(FIRST,PEER))),eq(false));
        var controller=new PerformanceController(analytics,service,scopes);
        try(var account=mockStatic(CurrentAccount.class)){
            account.when(CurrentAccount::require).thenReturn(grant);
            byte[] bytes=controller.export("classData","2026-11-01","2026-11-30",null,null,null,null,null,null,false,null,null,false).getBody();
            try(var book=new XSSFWorkbook(new ByteArrayInputStream(bytes))){
                assertThat(book.getSheet("기간별 실적").getPhysicalNumberOfRows()).isEqualTo(2);
                assertThat(book.getSheet("기간별 실적").getRow(1).getCell(2).getNumericCellValue()).isEqualTo(5);
            }
        }
        assertThat(grant.scope().districts()).containsExactly(FIRST);
    }
    @Test
    void growthChecksPeerClassAccessInBothPeriodsWithoutLoadingActivityDetails() {
        var result = service.growth(grant, "classData", "month", "2024-03-31", null, null,
                "1반", null, null, null, null, null, false);
        assertThat(result.anchor()).isEqualTo("2024-03-31");
        assertThat(result.current().to()).isEqualTo("2024-03-29");
        assertThat(result.previous().to()).isEqualTo("2024-02-29");
        for (var window : List.of(result.current(), result.previous())) {
            assertThat(window.rows()).singleElement().satisfies(r -> {
                assertThat(r.selection()).isEqualTo("1B");
                assertThat(r.group()).isEqualTo("1반");
            });
            assertThat(window.total()).hasSize(9).containsEntry("findings", 5L);
        }
        verify(mapper).currentDistrictClasses(anyString());
        verify(mapper, times(2)).selectPerformancePeople(anyMap(),
                argThat(f -> f.stagesOnly() && f.className().equals("1B") && f.classScope().size() == 1),
                argThat(keys -> Set.copyOf(keys).equals(Set.of(FIRST, PEER))), eq(false));
        verifyNoInteractions(participation);
        assertThatThrownBy(() -> service.growth(grant, "classData", "month", "2024-03-31", null, null,
                "2B", null, null, null, null, null, false))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo("OUT_OF_CLASS_SCOPE"));
    }

    @Test
    void growthMergesAuthorizedNumericAliasesWithClassCodesAndLabelsAcrossWindows() {
        when(mapper.currentDistrictClasses(anyString())).thenReturn(List.of(
                row("D1", "1", 0), row("D3", "1B", 0), row("D4", "2", 0)));
        when(mapper.selectPerformancePeople(anyMap(), any(), anyList(), anyBoolean()))
                .thenReturn(List.of(row("D1", "1", 2), row("D3", "1B", 3), row("D3", "2", 100)))
                .thenReturn(List.of(row("D3", "1반", 4), row("D4", "1", 100)));
        var result = service.growth(grant, "classData", "month", "2024-03-12", null, null,
                "1", null, null, null, null, null, false);
        for (var window : List.of(result.current(), result.previous())) {
            assertThat(window.rows()).extracting(PerformanceService.Line::selection).containsExactly("1B");
            assertThat(window.rows().getFirst().group()).isEqualTo("1반");
        }
        assertThat(result.current().total()).containsEntry("findings", 5L);
        assertThat(result.previous().total()).containsEntry("findings", 4L);
        verify(mapper, times(2)).selectPerformancePeople(anyMap(),
                argThat(f -> "1B".equals(f.className()) && "1".equals(f.classScope().getFirst().alias())),
                argThat(keys -> Set.copyOf(keys).equals(Set.of(FIRST, PEER))), eq(false));
    }

    @Test
    void explicitOtherClassAndUnrelatedDistrictAreRejectedBeforeFacts() {
        assertThatThrownBy(()->service.overview(grant,"classData",null,null,null,null,"2B",null))
                .isInstanceOfSatisfying(ApiException.class,e->assertThat(e.code()).isEqualTo("OUT_OF_CLASS_SCOPE"));
        assertThatThrownBy(()->service.overview(grant,"classData",null,null,"R1","D4",null,null))
                .isInstanceOfSatisfying(ApiException.class,e->assertThat(e.code()).isEqualTo("OUT_OF_SCOPE"));
        verify(mapper,never()).selectPerformancePeople(anyMap(),any(),anyList(),anyBoolean());
    }
    @Test
    void optionsShowOnlyAuthorizedClassAndPeersWhileOtherProgramsKeepOwnDistrict() {
        var settings=mock(SystemSettingsService.class,RETURNS_DEEP_STUBS);
        when(mapper.performanceOptions(anyMap(),any(),anyList(),anyBoolean(),eq(false)))
                .thenReturn(List.of(row("D1","1B",0),row("D3","2B",0)));
        var choices=new ReportFilterOptions(mapper,reference,settings,scopes);
        var controller=new PerformanceController(analytics,service,scopes);
        try(var account=mockStatic(CurrentAccount.class)){
            account.when(CurrentAccount::require).thenReturn(grant);
            assertThat(choices.choices("classData").classes()).extracting(ReportFilterOptions.Option::value).containsExactly("1B");
            assertThat(controller.options("classData")).extracting(AnalyticsService.DistrictOption::districtCode).containsExactly("D1","D3");
            assertThat(controller.options("memberData")).extracting(AnalyticsService.DistrictOption::districtCode).containsExactly("D1");
        }
    }
    private static Map<String,Object> row(String district,String cls,long findings){
        return Map.of("regionCode","R1","districtCode",district,"className",cls,"groupKey",cls,"findings",findings);
    }
}
