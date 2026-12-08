package com.smoa;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import com.smoa.account.Account;
import com.smoa.account.persistence.AccountMapper;
import com.smoa.account.persistence.AccountRow;
import com.smoa.account.persistence.MyBatisAccountRepository;

class PasswordChangePersistenceTest {
    @Test
    void 계정과_변경표식을_함께저장하고_변경완료와_삭제는_표식을제거한다() {
        AccountMapper mapper = mock(AccountMapper.class);
        MyBatisAccountRepository repo = new MyBatisAccountRepository(mapper);
        Account pending = new Account("fixture", "fixture", "가상", "pkg", "hash", true, 2L, true);
        repo.insert(pending);
        var order = inOrder(mapper);
        order.verify(mapper).insertAccount(any());
        ArgumentCaptor<AccountRow> row = ArgumentCaptor.forClass(AccountRow.class);
        order.verify(mapper).savePasswordChangeRequired(row.capture());
        assertThat(row.getValue().credentialVersion).isEqualTo(2L);
        assertThat(row.getValue().passwordChangeRequired).isTrue();

        when(mapper.updateAccount(any())).thenReturn(1);
        repo.update(pending.withDisplayName("수정"));
        verify(mapper, times(2)).savePasswordChangeRequired(any());
        repo.update(pending.withPassword("new-hash"));
        verify(mapper).clearPasswordChangeRequired("fixture");
        when(mapper.deleteAccount("fixture")).thenReturn(1);
        repo.delete("fixture");
        verify(mapper, times(2)).clearPasswordChangeRequired("fixture");

        when(mapper.updateAccount(any())).thenReturn(0);
        assertThatThrownBy(() -> repo.update(pending)).isInstanceOf(IllegalStateException.class);
        verify(mapper, times(2)).savePasswordChangeRequired(any());
    }

    @Test
    void 표식없는_기존계정은_변경불필요_표식있는_계정은_요구상태로_복원한다() {
        AccountMapper mapper = mock(AccountMapper.class);
        MyBatisAccountRepository repo = new MyBatisAccountRepository(mapper);
        AccountRow row = new AccountRow();
        row.id = "fixture"; row.username = "fixture"; row.displayName = "가상"; row.packageId = "pkg";
        row.passwordHash = "hash"; row.active = true; row.credentialVersion = 2L;
        when(mapper.selectAccountById("fixture")).thenReturn(row);
        assertThat(repo.findById("fixture").orElseThrow().passwordChangeRequired()).isFalse();
        row.passwordChangeRequired = true;
        Account pending = repo.findById("fixture").orElseThrow();
        assertThat(pending.passwordChangeRequired()).isTrue();
        assertThat(pending.withActive(false).withBumpedCredentialVersion().withPackageId("next").passwordChangeRequired()).isTrue();
        assertThat(pending.withPassword("new").passwordChangeRequired()).isFalse();
    }
}
