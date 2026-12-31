package com.smoa.reference;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.source.MapConfigurationPropertySource;
import com.smoa.access.AccessGrant;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.DistrictCalendar.Change;
import com.smoa.scope.ScopeEnforcer;

class DistrictCalendarTest {
    private final LocalDate after = LocalDate.of(2027,1,4), before = after.minusDays(1);
    private final List<District> base = IntStream.rangeClosed(1,10)
            .mapToObj(n -> new District(new DistrictKey("R","D"+n), n+"구역", true)).toList();
    private final DistrictKey oldEight = base.get(7).key(), newEight = base.get(8).key(), newNine = base.get(9).key();
    private final DistrictCalendar plan = new DistrictCalendar(List.of(
            new Change(after,"R","D8",null,true), new Change(after,"R","D9","8구역",false),
            new Change(after,"R","D10","9구역",false)));

    @Test void dateAndLabelNeverChangeTheStoredIdentity() {
        assertThat(new DistrictCalendar(null).apply(base, after)).isEqualTo(base);
        assertThat(plan.apply(base,before)).containsExactlyElementsOf(base);
        var now = plan.apply(base,after);
        assertThat(now).hasSize(9).endsWith(new District(newEight,"8구역",true),new District(newNine,"9구역",true));
        assertThat(now).extracting(District::key).doesNotContain(oldEight);
        assertThat(plan.apply(base,before)).hasSize(10).contains(new District(oldEight,"8구역",true));
        var other = new DistrictKey("B","D8");
        assertThat(plan.active(Set.of(oldEight,other),after)).containsExactly(other);
        assertThat(plan.active(Set.of(newEight),after)).containsExactly(newEight);
    }

    @Test void permissionsAreNotInheritedByAnotherDistrictWithTheSameLabel() {
        var repo = mock(ReferenceRepository.class);
        when(repo.hasDistrictCalendar()).thenReturn(true);
        for (var day : List.of(before,after)) {
            when(repo.activeDistrictsOn(day)).thenReturn(plan.active(Set.of(oldEight,newEight,newNine),day));
            when(repo.districtsOn(day)).thenReturn(plan.apply(base,day));
        }
        var enforcer = new ScopeEnforcer(repo);
        var grant = new AccessGrant(null,"old","old",true,false,Map.of(),Map.of(),DataScope.org(Set.of(oldEight)));
        assertThat(enforcer.effectiveScope(grant,before).districts()).containsExactly(oldEight);
        assertThat(enforcer.effectiveScope(grant,after).isEmptyAssignment()).isTrue();
        assertThat(enforcer.visibility(grant,after).test(newEight)).isFalse();
        assertThat(enforcer.districtsOn(before)).hasSize(10);
        assertThat(enforcer.districtsOn(after)).hasSize(9);
    }

    @Test void invalidPlansAreRejected() {
        assertThatThrownBy(() -> new DistrictCalendar(List.of(new Change(after,"R","D9","8구역",false)))
                .apply(base,after)).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> new DistrictCalendar(List.of(new Change(after,"R","D8",null,true),
                new Change(after.plusDays(1),"R","D8","8구역",false)))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new DistrictCalendar(List.of(new Change(after,"R","D11",null,true)))
                .apply(base,after)).isInstanceOf(IllegalStateException.class);
    }

    @Test void externalCalendarCanBeBoundWithoutChangingDbRecords() {
        var key = "smoa.organization.changes[0].";
        var config = new MapConfigurationPropertySource(Map.of(key+"from", after.toString(), key+"region-code","R",
                key+"district-code","D8",key+"retired","true"));
        var calendar = new Binder(config).bind("smoa.organization",DistrictCalendar.class).get();
        assertThat(calendar.apply(base,after)).hasSize(9);
        assertThat(calendar.apply(base,before)).containsExactlyElementsOf(base);
    }
}
