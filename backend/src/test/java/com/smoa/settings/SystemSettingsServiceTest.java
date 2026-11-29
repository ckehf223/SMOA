package com.smoa.settings;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.settings.persistence.SystemSettingsMapper;

class SystemSettingsServiceTest {
    private static final String STORAGE_KEY = "fixture-storage";
    private final SystemSettingsMapper mapper = mock(SystemSettingsMapper.class);
    private final LibraryContext library = mock(LibraryContext.class);
    private final RecordsMapper records = mock(RecordsMapper.class);
    private final SystemSettingsService service = new SystemSettingsService(library, mapper, records);

    @Test
    void 지정_구역_계정은_편집_권한이_있어도_주_시작_요일을_저장할_수_없다() {
        var grant = grant(DataScope.org(List.of(new DistrictKey("R1", "D1"))));
        assertThatThrownBy(() -> service.save(grant, 1, "default"))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("SETTING_WRITE_SCOPE");
        verifyNoInteractions(mapper, records);
    }

    @Test
    void 잠금을_잡은_뒤_현재_버전이_일치할_때_변경한다() {
        when(library.id()).thenReturn(STORAGE_KEY);
        var earlier = Map.<String, Object>of("configCode", "weekStart", "weekStart", "\"0\"", "updatedAt", "2026-11-26T01:00:00");
        var changed = Map.<String, Object>of("configCode", "WEEK_START", "weekStart", "1", "updatedAt", "2026-11-26T01:00:01");
        when(mapper.selectWeekStart(STORAGE_KEY)).thenReturn(earlier, earlier, changed);
        var grant = grant(DataScope.all());

        assertThatThrownBy(() -> service.save(grant, 1, "default"))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("SETTING_WRITE_CONFLICT");
        var saved = service.save(grant, 1, "weekStart:2026-11-26T01:00:00");
        assertThat(saved.weekStart()).isEqualTo(1);
        assertThat(saved.revision()).isEqualTo("WEEK_START:2026-11-26T01:00:01");
        var order = inOrder(records, mapper);
        order.verify(records).lockBusinessWrites(eq(STORAGE_KEY), any());
        order.verify(mapper).selectWeekStart(STORAGE_KEY);
        order.verify(records).lockBusinessWrites(eq(STORAGE_KEY), any());
        order.verify(mapper).selectWeekStart(STORAGE_KEY);
        order.verify(mapper).saveWeekStart(eq(STORAGE_KEY), eq("1"), any());
        order.verify(mapper).selectWeekStart(STORAGE_KEY);
        order.verifyNoMoreInteractions();
    }

    @Test
    void 저장된_설정이_없으면_일요일을_표시한다() {
        when(library.id()).thenReturn(STORAGE_KEY);
        assertThat(service.read(grant(DataScope.all()))).isEqualTo(new SystemSettingsService.View(0, "default", true));
    }

    private static AccessGrant grant(DataScope scope) {
        var account = new Account("fixture", "user", "검증계정", "pkg", "hash", true, 1);
        return new AccessGrant(account, "pkg", "패키지", true, false,
                Map.of("settings", new ActionPermission(true, true, true, false)), Map.of(), scope);
    }
}
