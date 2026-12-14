package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.io.ByteArrayInputStream;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.config.SmoaProperties;
import com.smoa.crypto.ContactVault;
import com.smoa.dailyevangelism.DailyEvangelismData.Change;
import com.smoa.dailyevangelism.DailyEvangelismData.Snapshot;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.memory.MemoryReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

class DailyExportContactsTest {
    private static final LocalDate DAY=LocalDate.of(2026,12,14);
    private static final DistrictKey KEY=new DistrictKey("R1","D1");
    private final ContactVault vault;

    DailyExportContactsTest() {
        var environment=new MockEnvironment();environment.setActiveProfiles("local-memory");
        vault=new ContactVault(new SmoaProperties(null,null,null,null,new SmoaProperties.Contact("")),environment);
    }

    @Test void finalizedHistoricalReportOpensScopedContactOnceWithoutChangingItsSnapshot() throws Exception {
        var repo=spy(new MemoryDailyEvangelismRepository());
        var reference=new MemoryReferenceRepository();
        var service=new DailyEvangelismService(repo,reference,new ScopeEnforcer(reference),vault);
        var added=new Change(DAY,"91","가상 연락처 대상자","NEW",null,"CB",null,"가상 인도자","1반",DAY,"GC","노방");
        var detail=new Change(DAY,"91","가상 연락처 대상자","DETAIL",null,"CB",null,"가상 인도자","1반",DAY,"GC","노방");
        var snapshot=new Snapshot(List.of(),List.of(),List.of(),List.of(added,detail),Map.of("91",Map.of("찾기시간","13:41")));
        repo.confirm(KEY,DAY,snapshot,AuditStamp.current());
        doReturn(Map.<String,Object>of("phoneEnc",vault.sealText("01012341234",TargetContacts.aad(91))))
                .when(repo).readTargetForm(KEY,91);
        var admin=grant(true,DataScope.all());
        assertThatThrownBy(()->service.export(admin,DAY.toString(),DAY.toString(),"R1","D1"))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("NO_CONFIRMED_REPORTS");
        verify(repo,never()).readTargetForm(KEY,91);
        repo.setFinalized("R1",DAY,true,AuditStamp.current());
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(service.export(admin,DAY.toString(),DAY.toString(),"R1","D1")))) {
            var sheet=book.getSheet("찾기DB");
            int phoneColumn=-1;
            for(var cell:sheet.getRow(0)) if("연락처".equals(cell.getStringCellValue()))phoneColumn=cell.getColumnIndex();
            assertThat(new DataFormatter().formatCellValue(sheet.getRow(1).getCell(phoneColumn))).isEqualTo("010-1234-1234");
        }
        verify(repo,times(1)).readTargetForm(KEY,91);
        assertThat(repo.snapshots(KEY,DAY,DAY).get(DAY)).isSameAs(snapshot);
        assertThat(snapshot.details().get("91")).containsExactlyEntriesOf(Map.of("찾기시간","13:41"));
        assertThatThrownBy(()->service.export(grant(false,DataScope.org(List.of(KEY))),DAY.toString(),DAY.toString(),"R1","D1"))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_ADMIN_REQUIRED");
        assertThatThrownBy(()->service.export(grant(true,DataScope.org(List.of(KEY))),DAY.toString(),DAY.toString(),"R1","D2"))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("OUT_OF_SCOPE");
        verify(repo,times(1)).readTargetForm(KEY,91);
    }

    @Test void sharedReaderSupportsMigratedLegacyAndUniqueIntakeContactsWithoutMutatingFields() {
        var migrated=Map.<String,Object>of("phoneEnc",vault.sealText("01000001234","SMOA:PERSON_MSTR:MIG:fixture"),"migKey","fixture");
        assertThat(TargetContacts.open(vault,91,migrated)).isEqualTo("01000001234");
        assertThat(migrated).hasSize(2);
        assertThat(TargetContacts.open(vault,91,Map.of("legacyPhone","010-0000-1234"))).isEqualTo("010-0000-1234");
        var intake=Map.<String,Object>of("applicationId","fixture","intakePhone",vault.sealText("01000005678",
                "SMOA:v1:CALLING_SHEET:application:fixture:PHONE_ENC"));
        assertThat(TargetContacts.open(vault,91,intake)).isEqualTo("01000005678");
        assertThat(TargetContacts.open(vault,91,Map.of("phoneLast4","1234"))).isEmpty();
        assertThat(TargetContacts.open(vault,91,null)).isEmpty();
    }

    @Test void contactEnvelopeMustMatchTheScopedRecordInsteadOfFallingBackToAnotherSource() {
        var wrong=Map.<String,Object>of("phoneEnc",vault.sealText("01000001234",TargetContacts.aad(92)),"legacyPhone","01000005678");
        assertThatThrownBy(()->TargetContacts.open(vault,91,wrong)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("CONTACT_UNAVAILABLE");
    }

    private static AccessGrant grant(boolean admin,DataScope scope) {
        return new AccessGrant(new Account("tester","tester","가상 계정","pkg","unused",true,1),"pkg","가상",true,admin,
                Map.of("dailyEvangelism",new ActionPermission(true,true,true,true)),Map.of(),scope);
    }
}
