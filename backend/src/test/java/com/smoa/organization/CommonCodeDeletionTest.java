package com.smoa.organization;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.anyMap;
import java.util.Map;
import org.junit.jupiter.api.Test;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.organization.persistence.BusinessMapper;
import com.smoa.permission.*;

class CommonCodeDeletionTest {
    private static final String VERSION = "a".repeat(64);
    private final BusinessMapper mapper = mock(BusinessMapper.class);
    private final RecordsMapper records = mock(RecordsMapper.class);
    private final LibraryContext library = mock(LibraryContext.class);
    private final BusinessWriteService service = new BusinessWriteService(mapper, null, records, null, library, null, null);

    private AccessGrant grant(boolean write, boolean all) {
        return new AccessGrant(new Account("test", "test", "가상 관리자", "pkg", "hash", true, 1),
            "pkg", "가상", true, false, Map.of("codes",new ActionPermission(true,true,write,false)), Map.of(),
            all ? DataScope.all() : DataScope.none());
    }
    private void current(String version) { when(mapper.selectCodeForUpdate(anyMap())).thenReturn(Map.of("name","가상 코드","version",version)); }
    private void fails(String code, Runnable work) {
        assertThatThrownBy(work::run).isInstanceOfSatisfying(ApiException.class,e->assertThat(e.code()).isEqualTo(code));
        verify(mapper,never()).deleteCode(anyMap());
    }
    @Test void onlyFullScopeCodeEditorsCanDelete() {
        fails("CODE_DELETE_SCOPE",()->service.deleteCode(grant(false,true),"CA01","6",VERSION));
        fails("CODE_DELETE_SCOPE",()->service.deleteCode(grant(true,false),"CA01","6",VERSION));
        verifyNoInteractions(mapper,records);
    }
    @Test void staleAndMissingVersionsNeverDelete() {
        fails("INVALID_CODE",()->service.deleteCode(grant(true,true),"CA01","6",null));
        current("b".repeat(64));
        fails("WRITE_CONFLICT",()->service.deleteCode(grant(true,true),"CA01","6",VERSION));
        verify(mapper,never()).countCodeReferences(anyMap());
    }
    @Test void referencesAndRequiredRoundsAreProtected() {
        current(VERSION);
        when(mapper.countCodeReferences(anyMap())).thenReturn(2L);
        fails("CODE_IN_USE",()->service.deleteCode(grant(true,true),"CA01","6",VERSION));
        fails("REQUIRED_CODE",()->service.deleteCode(grant(true,true),"ca01","001",VERSION));
    }
    @Test void unusedCodeDeletesWithItsExactKeyAndRevisionUnderWriteLock() {
        current(VERSION); when(mapper.deleteCode(anyMap())).thenReturn(1);
        assertThat(service.deleteCode(grant(true,true),"CA01","6",VERSION)).containsEntry("code","6");
        var order=inOrder(records,mapper);
        order.verify(records).lockBusinessWrites(any(),any());
        order.verify(mapper).selectCodeForUpdate(argThat(p->p.get("group").equals("CA01")&&p.get("code").equals("6")));
        order.verify(mapper).countCodeReferences(anyMap());
        order.verify(mapper).deleteCode(argThat(p->p.get("version").equals(VERSION)&&p.get("code").equals("6")));
    }
    @Test void duplicateSameDayCodeCannotBeReintroduced() {
        fails("SAME_DAY_CODE_REQUIRED",()->service.saveCode("CA01","6",new BusinessWriteService.CodeInput("CA01","6","당일콜링",7,null),false));
        fails("SAME_DAY_CODE_REQUIRED",()->service.saveCode("ca01","6",new BusinessWriteService.CodeInput("ca01","6","당일콜링",7,null),false));
        fails("SAME_DAY_CODE_REQUIRED",()->service.saveCode("CA01","OTHER",new BusinessWriteService.CodeInput("CA01","OTHER","당일콜링",7,null),false));
        verify(mapper,never()).insertCode(anyMap());
    }
}
