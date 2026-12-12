package com.smoa.account;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.crypto.password.PasswordEncoder;
import com.smoa.account.persistence.*;
import com.smoa.account.memory.*;
import com.smoa.permission.*;
import com.smoa.permission.memory.MemoryPackageRepository;
import com.smoa.access.AccessGrant;

class MultiPackagePersistenceTest {
    @Test void legacyAccountsFallBackAndMultipleSelectionsSurviveEveryAccountMutation() {
        var mapper=mock(AccountMapper.class);var repository=new MyBatisAccountRepository(mapper);
        var row=new AccountRow();row.id="fixture";row.username="fixture";row.displayName="가상";row.packageId="old";
        row.passwordHash="hash";row.active=true;row.credentialVersion=1L;
        when(mapper.selectAccountById("fixture")).thenReturn(row);
        assertThat(repository.findById("fixture").orElseThrow().packageIds()).containsExactly("old");
        row.packageIdsJson="[\"old\",\"extra\",\"old\"]";
        var account=repository.findById("fixture").orElseThrow();assertThat(account.packageIds()).containsExactly("old","extra");
        assertThat(account.withDisplayName("수정").withActive(false).withBumpedCredentialVersion().withPassword("next").packageIds())
                .containsExactly("old","extra");
        when(mapper.updateAccount(any())).thenReturn(1);repository.update(account);
        var saved=ArgumentCaptor.forClass(AccountRow.class);verify(mapper).saveAccountPackages(saved.capture());
        assertThat(saved.getValue().packageId).isEqualTo("old");assertThat(saved.getValue().packageIdsJson).isEqualTo("[\"old\",\"extra\"]");
        when(mapper.deleteAccount("fixture")).thenReturn(1);repository.delete("fixture");verify(mapper).clearAccountPackages("fixture");
        row.packageIdsJson="not-json";assertThat(repository.findById("fixture").orElseThrow().packageIds()).containsExactly("old");
        row.packageIdsJson="[\"new\",\"extra\"]";
        var repaired=repository.findById("fixture").orElseThrow();
        assertThat(repaired.packageId()).isEqualTo("new");assertThat(repaired.packageIds()).containsExactly("new","extra");
        repository.update(repaired);verify(mapper,times(2)).saveAccountPackages(saved.capture());
        assertThat(saved.getValue().packageId).isEqualTo("new");
    }
    @Test void aSuperAdminInTheSecondPackageStillCountsOnceAndCannotRemoveTheLastAdministrator() {
        var packages=new MemoryPackageRepository();
        packages.insert(new PermissionPackage("regular","일반",true,false,Map.of(),DataScope.none()));
        packages.insert(new PermissionPackage("super","관리자",true,true,Map.of(),DataScope.all()));
        packages.insert(new PermissionPackage("super2","관리자2",true,true,Map.of(),DataScope.all()));
        var accounts=new MemoryAccountRepository(packages);
        var account=new Account("one","fixture","가상","regular","hash",true,1,false,List.of("regular","super","super2"));
        accounts.insert(account);assertThat(accounts.countActiveSuperAdmins()).isEqualTo(1);
        var admin=new AccountAdminService(accounts,packages,mock(PasswordEncoder.class),new AdminMutationLock(new MemoryUnitOfWork(),accounts));
        var grant=new AccessGrant(account,"regular","일반, 관리자",true,true,Map.of(),Map.of(),DataScope.all());
        assertThatThrownBy(()->admin.update(grant,"one",new AccountAdminService.UpdateCommand(null,null,null,List.of("regular"))))
                .isInstanceOfSatisfying(com.smoa.common.ApiException.class,e->assertThat(e.code()).isEqualTo("LAST_SUPER_ADMIN"));
        assertThat(accounts.findById("one").orElseThrow().packageIds()).containsExactly("regular","super","super2");
    }
}
