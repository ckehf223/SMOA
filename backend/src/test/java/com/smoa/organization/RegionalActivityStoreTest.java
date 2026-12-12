package com.smoa.organization;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.YearMonth;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.organization.persistence.BusinessMapper;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.District;
import com.smoa.reference.ReferenceRepository;
import com.smoa.reference.Region;
import com.smoa.scope.ScopeEnforcer;
import com.smoa.settings.SystemSettingsService;

class RegionalActivityStoreTest {
    private static final DistrictKey FIRST = new DistrictKey("R1", "D1");
    private static final DistrictKey SECOND = new DistrictKey("R2", "D1");
    private static final String MONTH = "REGIONAL_ACTIVITY_MONTH_202611";
    private final BusinessMapper mapper = mock(BusinessMapper.class);
    private final LibraryContext library = mock(LibraryContext.class);
    private final ReferenceRepository reference = mock(ReferenceRepository.class);
    private final ObjectMapper json = new ObjectMapper();
    private final RegionalActivityStore store = new RegionalActivityStore(mapper, mock(RecordsMapper.class), library,
            reference, new ScopeEnforcer(reference), mock(SystemSettingsService.class), json);

    @BeforeEach
    void commonReference() {
        when(library.id()).thenReturn("TEST");
        when(reference.activeDistricts()).thenReturn(Set.of(FIRST, SECOND));
        when(reference.regions()).thenReturn(List.of(new Region("R1", "지역하나", true), new Region("R2", "지역둘", true)));
        when(reference.districts()).thenReturn(List.of(new District(FIRST, "같은구역", true), new District(SECOND, "같은구역", true)));
    }

    @Test
    void namesAndExclusionsFollowTheCompoundDistrict() throws Exception {
        when(mapper.selectRegionalActivitySetting("TEST", "REGIONAL_ACTIVITY_RULES_V1")).thenReturn(json.writeValueAsString(
                new RegionalActivityStore.RuleView("지역하나/같은구역|별칭", "지역하나/같은구역|원래|별칭", "v1", true)));
        var rules = store.readRules();
        assertThat(rules.displayName(FIRST, "원래")).isEqualTo("별칭");
        assertThat(rules.hides(FIRST, "원래")).isTrue();
        assertThat(rules.displayName(SECOND, "원래")).isEqualTo("원래");
        assertThat(rules.hides(SECOND, "원래")).isFalse();
    }

    @Test
    void allDistrictReadDoesNotAdvertiseOrPermitGlobalRulesWithDistrictOnlyWrite() {
        var grant = new AccessGrant(new Account("account", "user", "검증계정", "pkg", "hash", true, 1),
                "pkg", "패키지", true, false,
                Map.of("regionalActivity", new com.smoa.permission.ActionPermission(true,true,true,false)),
                Map.of(), DataScope.all(), Map.of("regionalActivity",Map.of(
                        com.smoa.program.ProgramAction.READ,DataScope.all(),
                        com.smoa.program.ProgramAction.WRITE,DataScope.org(List.of(FIRST)))));
        assertThat(store.viewRules(grant).writable()).isFalse();
        assertThatThrownBy(() -> store.saveRules(grant,new RegionalActivityStore.RuleInput("","","default")))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("ACTIVITY_RULES_SCOPE");
    }

    @Test
    void monthOnlyRecordKeepsOriginalDistrictAndRejectsAnUnrelatedEditor() throws Exception {
        var stamp = AuditStamp.system();
        var roster = Map.<String, Object>of("regionCode", "R1", "districtCode", "D1", "name", "가상 구성원");
        var month = YearMonth.of(2026, 11);
        assertThat(store.saveMonth(grant(FIRST), month, "123", roster, 2, stamp)).isEqualTo("M202611:123");
        var payload = ArgumentCaptor.forClass(String.class);
        verify(mapper).saveRegionalActivitySetting(eq("TEST"), eq(MONTH), anyString(), payload.capture(), eq(stamp));
        var written = json.readValue(payload.getValue(), RegionalActivityStore.StoredMonth.class).members().get("123");
        when(mapper.selectRegionalActivitySetting("TEST", MONTH)).thenReturn(payload.getValue());
        when(mapper.selectRegionalActivityMonths(anyString(), any(), any()))
                .thenReturn(List.of(Map.of("configCode", MONTH, "configValue", payload.getValue())));
        assertThat(store.monthRows(grant(FIRST), month, month)).singleElement().satisfies(
                row -> assertThat(row).containsEntry("date", null).containsEntry("status", 2).containsEntry("version", written.version()));
        assertThat(store.monthRows(grant(SECOND), month, month)).isEmpty();
        assertThatThrownBy(() -> store.modifyMonth(grant(SECOND), "M202611:123", written.version(), 3, stamp))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> store.modifyMonth(grant(FIRST), "M202611:123", "old", 3, stamp))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("ACTIVITY_WRITE_CONFLICT");
    }

    private static AccessGrant grant(DistrictKey district) {
        return new AccessGrant(new Account("account", "user", "검증계정", "pkg", "hash", true, 1),
                "pkg", "패키지", true, false, Map.of(), Map.of(), DataScope.org(List.of(district)));
    }
}
