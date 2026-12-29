package com.smoa.callingsheet;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import com.smoa.access.AccessGrant;
import com.smoa.config.SmoaProperties;
import com.smoa.crypto.ContactVault;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.ReferenceRepository;

class CallingSheetWorksheetTest {
    @Test
    void confirmedResultPreservesOriginalWithoutCreatingExtraRounds() {
        var row = fixture(50L);
        when(row.sourceEnc()).thenReturn("""
                {"f":{"_callingMergedFrom":"51","_notionRounds":{"v":1,
                    "r":{"1":"부재","2":"부재"},"confirmed":{"1":"부재","2":"거절","5":"거절"}}}}
                """);
        var item = CallingSheetService.view(row);
        assertThat(item.get("roundMigrated")).isEqualTo(Map.of("1","부재","2","거절"));
        assertThat(item.get("roundBeforeMerge")).isEqualTo(Map.of("2","부재"));
        assertThat(item).doesNotContainKeys("sourceEnc","_callingMergedFrom","roundResults");
        assertThat(MigratedRoundResults.read(row.sourceEnc())).isEqualTo(item.get("roundMigrated"));
        assertThat(CallingSheetService.view(fixture(52L))).doesNotContainKey("roundBeforeMerge");
    }

    @Test
    void 시트는_일반_연락처와_이관_원문의_완전한_번호만_행과_구역을_확인해_보여준다() {
        var repository = mock(CallingSheetRepository.class);
        var reference = mock(ReferenceRepository.class);
        var key = new DistrictKey("R1", "D1");
        var scope = new ScopeSpec(false, Set.of(key));
        var grant = new AccessGrant(null, "fixture", "가상", true, false,
                Map.of("callingSheet", new ActionPermission(true, true, false, false)), Map.of(), DataScope.org(Set.of(key)));
        var vault = new ContactVault(new SmoaProperties(List.of(), null, null, null, new SmoaProperties.Contact("")),
                new MockEnvironment().withProperty("spring.profiles.active", "local-memory"));
        var service = new CallingSheetService(repository, reference, null, vault, null);
        String original = """
                {"fields":{"연락처":"친구 010-0000-1234 / 본인 010-0000-5678", "특이사항":"010-0000-9999"},
                 "otherFields":{"전화번호":"01000005678"}}
                """;
        String incomplete = """
                {"fields":{"연락처":"일부 9876", "특이사항":"010-0000-9999"}}
                """;
        when(reference.activeDistricts()).thenReturn(Set.of(key));
        when(repository.libraryId()).thenReturn("SYSTEM");
        var fixtures = List.of(fixture(38L), fixture(39L), fixture(40L), fixture(41L));
        when(repository.search(any(), eq(scope))).thenReturn(new CallingSheetRepository.Page(fixtures, fixtures.size()));
        when(repository.worksheetSecrets(List.of(38L, 39L, 40L, 41L), scope)).thenReturn(Map.of(
                38L, new CallingSheetRepository.WorksheetSecret(vault.seal("010-0000-2468", CallingSheetAad.phone("SYSTEM", 38L)).envelope(), null, null, null),
                39L, new CallingSheetRepository.WorksheetSecret(null, null, null, vault.sealText(original, CallingSheetAad.notionSource("SYSTEM", 39L))),
                40L, new CallingSheetRepository.WorksheetSecret(null, null, null, vault.sealText(incomplete, CallingSheetAad.notionSource("SYSTEM", 40L))),
                41L, new CallingSheetRepository.WorksheetSecret(null, null, null, vault.sealText(original, CallingSheetAad.notionSource("SYSTEM", 42L)))));

        List<?> rows = (List<?>) service.worksheet(grant, Map.of()).get("items");
        assertThat(((Map<?, ?>) rows.get(0)).get("phone")).isEqualTo("010-0000-2468");
        assertThat(((Map<?, ?>) rows.get(1)).get("phone")).isEqualTo("010-0000-1234 / 010-0000-5678");
        assertThat(((Map<?, ?>) rows.get(2)).get("phone")).isNull();
        assertThat(((Map<?, ?>) rows.get(3)).get("phone")).isNull();
        assertThat(((Map<?, ?>) rows.get(3)).get("phoneUnavailable")).isEqualTo(true);
        assertThat(rows.toString()).doesNotContain("010-0000-9999", "notionSourceEnc", "phoneEnc");
        assertThat(CallingSheetService.view(fixture(38L))).doesNotContainKeys("phone", "notionSourceEnc", "phoneEnc");
        verify(repository).worksheetSecrets(List.of(38L, 39L, 40L, 41L), scope);
    }

    private static SheetRow fixture(long id) {
        var row = mock(SheetRow.class);
        when(row.id()).thenReturn(id);
        when(row.rounds()).thenReturn(List.of());
        return row;
    }
}
