package com.smoa.callingsheet;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.util.Map;
import java.util.Optional;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.account.AccountRepository;
import com.smoa.account.UnitOfWork;
import com.smoa.common.ApiException;
import com.smoa.crypto.ContactVault;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.reference.memory.MemoryReferenceRepository;

class CallingSheetDbDeletionServiceTest {
    private final CallingSheetRepository repository=mock(CallingSheetRepository.class);
    private final UnitOfWork unit=new UnitOfWork(){public <T>T execute(Supplier<T> work){return work.get();}};
    private final CallingSheetService service=new CallingSheetService(repository,new MemoryReferenceRepository(),
            mock(AccountRepository.class),mock(ContactVault.class),unit);
    @Test void productionAssignmentModeSupportsVersionedDeleteRestoreAndAuthorizedTrashDetail() {
        when(repository.assignmentOnly()).thenReturn(true);
        var deleted=mock(SheetRow.class);
        when(deleted.withProgressStatus(false)).thenReturn(deleted);
        when(repository.setDeleted(eq(77L),eq(true),eq(1L),any(),any())).thenReturn(CallingSheetRepository.Result.ok(deleted));
        when(repository.setDeleted(eq(77L),eq(false),eq(2L),any(),any())).thenReturn(CallingSheetRepository.Result.ok(deleted));
        when(repository.find(eq(77L),any(),eq(true))).thenReturn(Optional.of(deleted));
        assertThat(service.delete(grant(true),77L,1L)).isSameAs(deleted);
        assertThat(service.undelete(grant(true),77L,2L)).isSameAs(deleted);
        assertThat(service.get(grant(true),77L,true)).isSameAs(deleted);
        verify(repository,never()).appendAudit(any(),any());
    }
    @Test void missingVersionAndReadOnlyPermissionDoNotReachDeletionWrites() {
        when(repository.assignmentOnly()).thenReturn(true);
        assertThatThrownBy(()->service.delete(grant(true),77L,null)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("ROW_VERSION_REQUIRED");
        assertThatThrownBy(()->service.delete(grant(false),77L,1L)).isInstanceOf(ApiException.class);
        assertThatThrownBy(()->service.get(grant(false),77L,true)).isInstanceOf(ApiException.class);
        verify(repository,never()).setDeleted(anyLong(),anyBoolean(),anyLong(),any(),any());
    }
    private static AccessGrant grant(boolean write){
        var account=new Account("fixture","fixture","가상 계정","pkg","unused",true,1);
        return new AccessGrant(account,"pkg","가상",true,false,
                Map.of("callingSheet",new ActionPermission(true,true,write,true)),Map.of(),DataScope.all());
    }
}
