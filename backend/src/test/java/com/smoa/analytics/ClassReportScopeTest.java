package com.smoa.analytics;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import com.smoa.access.AccessGrant;
import com.smoa.common.ApiException;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.ReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

class ClassReportScopeTest {
    private static final DistrictKey FIRST = new DistrictKey("R1", "D1"), PEER = new DistrictKey("R1", "D3"),
            OTHER = new DistrictKey("R1", "D4"), FOREIGN = new DistrictKey("R2", "D1"), INACTIVE = new DistrictKey("R1", "D9");
    private final AnalyticsMapper mapper = mock(AnalyticsMapper.class);
    private final ReferenceRepository reference = mock(ReferenceRepository.class);
    private final ScopeEnforcer original = new ScopeEnforcer(reference);
    private final ClassReportScope service = new ClassReportScope(mapper, reference, original);

    ClassReportScopeTest() {
        when(reference.activeDistricts()).thenReturn(Set.of(FIRST, PEER, OTHER, FOREIGN));
        when(reference.displayCodes("PS02")).thenReturn(Map.of("1B", "1반", "2B", "2반", "0B", "0반"));
    }

    @Test
    void expandsOnlyActivePeersInTheSameRegionAndNeverChangesPackageScope() {
        when(mapper.currentDistrictClasses(anyString())).thenReturn(List.of(row(FIRST,"1B"), row(PEER,"1반"),
                row(OTHER,"2B"), row(FOREIGN,"1B"), row(INACTIVE,"1B")));
        var grant = grant(DataScope.org(Set.of(FIRST)));
        var access = service.resolve(grant, "classData");
        assertThat(access.scope().districts()).containsExactlyInAnyOrder(FIRST, PEER);
        assertThat(access.includes("R1", "1")).isTrue();
        assertThat(access.includes("R1", "2B")).isFalse();
        assertThat(access.includes("R2", "1B")).isFalse();
        assertThat(access.classFilter("1반")).isEqualTo("1B");
        assertThat(access.classFilter("1")).isEqualTo("1B");
        assertThatThrownBy(() -> access.requireClass("2B")).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(e.code()).isEqualTo("OUT_OF_CLASS_SCOPE"));
        assertThat(grant.scope().districts()).containsExactly(FIRST);
        assertThat(original.effectiveScope(grant).districts()).containsExactly(FIRST);
        assertThat(access.readGrant(grant).scope().districts()).containsExactlyInAnyOrder(FIRST, PEER);
        assertThat(access.readGrant(grant).permissions()).isEqualTo(grant.permissions());
        verify(mapper).currentDistrictClasses(LocalDate.now(ZoneId.of("Asia/Seoul")).format(DateTimeFormatter.BASIC_ISO_DATE));
    }

    @Test
    void multipleAssignmentsKeepEachRegionsClassPairsSeparate() {
        var secondPeer = new DistrictKey("R2", "D3");
        when(reference.activeDistricts()).thenReturn(Set.of(FIRST, PEER, OTHER, FOREIGN, secondPeer));
        when(mapper.currentDistrictClasses(anyString())).thenReturn(List.of(row(FIRST,"1B"), row(PEER,"1B"),
                row(OTHER,"2B"), row(FOREIGN,"2B"), row(secondPeer,"2B")));
        var access = service.resolve(grant(DataScope.org(Set.of(FIRST, FOREIGN))), "classData");
        assertThat(access.scope().districts()).containsExactlyInAnyOrder(FIRST, PEER, FOREIGN, secondPeer);
        assertThat(access.includes("R1", "2B")).isFalse();
        assertThat(access.includes("R2", "1B")).isFalse();
    }

    @Test
    void emptyAssignmentsMissingClassesAndZeroClassesDoNotGrantAccess() {
        assertThat(service.resolve(grant(DataScope.none()), "classData").scope().isEmptyAssignment()).isTrue();
        verifyNoInteractions(mapper);
        when(mapper.currentDistrictClasses(anyString())).thenReturn(List.of(row(FIRST,"0B"), row(PEER,"1B")));
        assertThat(service.resolve(grant(DataScope.org(Set.of(FIRST))), "classData").scope().isEmptyAssignment()).isTrue();
        when(mapper.currentDistrictClasses(anyString())).thenReturn(List.of(row(FIRST,""), row(PEER,"1B")));
        assertThat(service.resolve(grant(DataScope.org(Set.of(FIRST))), "classData").scope().isEmptyAssignment()).isTrue();
    }

    @Test
    void allScopeAndOtherProgramsKeepTheirExistingScopeWithoutRosterExpansion() {
        var grant = grant(DataScope.org(Set.of(FIRST)));
        for (String program : List.of("memberData", "regionData", "stagePerformance", "callingSheet")) {
            assertThat(service.resolve(grant, program).scope().districts()).containsExactly(FIRST);
        }
        assertThat(service.resolve(grant(DataScope.all()), "classData").classes()).isNull();
        verifyNoInteractions(mapper);
    }

    @Test
    void rosterChangesAreReflectedOnTheNextRequest() {
        when(mapper.currentDistrictClasses(anyString())).thenReturn(List.of(row(FIRST,"1B"), row(PEER,"1B")))
                .thenReturn(List.of(row(FIRST,"2B"), row(PEER,"1B"), row(OTHER,"2B")));
        var grant = grant(DataScope.org(Set.of(FIRST)));
        assertThat(service.resolve(grant, "classData").scope().districts()).containsExactlyInAnyOrder(FIRST, PEER);
        var changed = service.resolve(grant, "classData");
        assertThat(changed.scope().districts()).containsExactlyInAnyOrder(FIRST, OTHER);
        assertThat(changed.includes("R1", "1B")).isFalse();
    }

    private static Map<String,Object> row(DistrictKey key,String cls) {
        return Map.of("regionCode",key.regionCode(),"districtCode",key.districtCode(),"className",cls);
    }
    private static AccessGrant grant(DataScope scope) {
        return new AccessGrant(null,"fixture","가상",true,false,
                Map.of("classData",new ActionPermission(true,true,false,true)),Map.of(),scope);
    }
}
