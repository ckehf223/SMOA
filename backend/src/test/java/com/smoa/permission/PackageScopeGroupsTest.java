package com.smoa.permission;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;

import com.smoa.reference.District;
import com.smoa.reference.ReferenceRepository;
import com.smoa.reference.ReferenceRepository.DistrictClass;
import com.smoa.reference.Region;

class PackageScopeGroupsTest {
    private final DistrictKey first = new DistrictKey("R1", "D1");
    private final DistrictKey second = new DistrictKey("R1", "D2");
    private final DistrictKey otherRegion = new DistrictKey("R2", "D1");
    private final DistrictKey inactive = new DistrictKey("R1", "D0");

    private ReferenceRepository reference() {
        var reference = mock(ReferenceRepository.class);
        when(reference.regions()).thenReturn(List.of(new Region("R2", "지역2", true), new Region("R1", "지역1", true)));
        when(reference.districts()).thenReturn(List.of(new District(second, "2구역", true),
                new District(first, "1구역", true), new District(otherRegion, "1구역", true),
                new District(inactive, "비활성 구역", false)));
        when(reference.activeDistricts()).thenReturn(Set.of(first, second, otherRegion));
        var codes = new LinkedHashMap<String,String>();
        codes.put("0B", "0반"); codes.put("1B", "1반"); codes.put("2B", "2반");
        when(reference.displayCodes("PS02")).thenReturn(codes);
        return reference;
    }

    @Test
    void groupsCurrentClassAliasesWithoutCrossingRegionsOrIncludingInactiveAndUnclassifiedDistricts() {
        var reference = reference();
        when(reference.currentDistrictClasses()).thenReturn(List.of(new DistrictClass(first, "1"),
                new DistrictClass(first, "1반"), new DistrictClass(second, "1B"),
                new DistrictClass(otherRegion, "1반"), new DistrictClass(first, "2B"),
                new DistrictClass(inactive, "1B"), new DistrictClass(first, "0B"),
                new DistrictClass(first, " "), new DistrictClass(first, null)));
        assertThat(new PackageScopeGroups(reference).list()).containsExactly(
                new PackageScopeGroups.Group("R2", "1B", "1반", List.of(otherRegion)),
                new PackageScopeGroups.Group("R1", "1B", "1반", List.of(second, first)),
                new PackageScopeGroups.Group("R1", "2B", "2반", List.of(first)));
    }

    @Test
    void noClassMembershipDoesNotInventAnyDistrictPreset() {
        var reference = reference();
        when(reference.currentDistrictClasses()).thenReturn(List.of());
        assertThat(new PackageScopeGroups(reference).list()).isEmpty();
    }

    @Test
    void nextOptionsReadReflectsRosterChangesWhileStoredDistrictScopeStaysUnchanged() {
        var reference = reference();
        when(reference.currentDistrictClasses()).thenReturn(List.of(new DistrictClass(first, "1B")),
                List.of(new DistrictClass(second, "1B")));
        var stored = DataScope.org(Set.of(first));
        var groups = new PackageScopeGroups(reference);
        assertThat(groups.list().getFirst().districts()).containsExactly(first);
        assertThat(groups.list().getFirst().districts()).containsExactly(second);
        assertThat(stored.districts()).containsExactly(first);
    }
}
