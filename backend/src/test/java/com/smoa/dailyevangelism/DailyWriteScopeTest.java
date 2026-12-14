package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.common.ApiException;
import com.smoa.config.SmoaProperties;
import com.smoa.crypto.ContactVault;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.program.ProgramAction;
import com.smoa.reference.memory.MemoryReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

class DailyWriteScopeTest {
    private static final String PROGRAM="dailyEvangelism",DAY="2026-12-11";
    private static final DistrictKey FIRST=new DistrictKey("R1","D1"),SECOND=new DistrictKey("R1","D2");
    private final MemoryDailyEvangelismRepository records=new MemoryDailyEvangelismRepository();
    private final MemoryReferenceRepository reference=new MemoryReferenceRepository();
    private final DailyEvangelismService daily=new DailyEvangelismService(records,reference,new ScopeEnforcer(reference),org.mockito.Mockito.mock(com.smoa.crypto.ContactVault.class));
    private final DailyReportDraftService drafts;
    private final DailyFinalizationService finalization;
    private final AccessGrant admin=grant(true,DataScope.all());

    DailyWriteScopeTest() {
        var environment=new MockEnvironment();environment.setActiveProfiles("local-memory");
        var vault=new ContactVault(new SmoaProperties(null,null,null,null,new SmoaProperties.Contact("")),environment);
        drafts=new DailyReportDraftService(daily,records,new TargetEditorService(daily,records,vault),vault);
        finalization=new DailyFinalizationService(records,daily,drafts);
    }

    @Test void readAllContextDoesNotMakeOtherDistrictsWritableIncludingDraftAndFrozenViews() {
        var mixed=grant(false,DataScope.org(List.of(FIRST)));
        assertThat(daily.context(mixed,DAY,null,null).writable()).isFalse();
        assertThat(daily.context(mixed,DAY,"R1","D1").writable()).isTrue();
        assertThat(daily.context(mixed,DAY,"R1","D2").members()).isNotEmpty();
        assertThat(daily.context(mixed,DAY,"R1","D2").writable()).isFalse();
        assertThat(daily.context(mixed,DAY,"R2","D1").writable()).isFalse();
        drafts.saveForm(admin,null,Map.of("date",DAY,"regionCode","R1","districtCode","D2",
                "name","가상 조회 초안","employeeId","201","stageCode","CB","findDate",DAY));
        var projected=drafts.context(mixed,DAY,"R1","D2");
        assertThat(projected.pendingChanges()).hasSize(1);assertThat(projected.writable()).isFalse();
        drafts.confirm(admin,scope("D2"));daily.confirm(admin,scope("D1"));
        assertThat(drafts.context(mixed,DAY,"R1","D2").confirmed()).isTrue();
        assertThat(drafts.context(mixed,DAY,"R1","D2").writable()).isFalse();
        assertThat(drafts.context(mixed,DAY,"R1","D1").writable()).isTrue();
    }

    @Test void confirmationFlagsUseWriteScopeAndRequireAnAdminWithWriteAllForRegionFinalization() {
        var mixed=grant(true,DataScope.org(List.of(FIRST)));
        var status=finalization.status(mixed,DAY);
        var region=status.regions().stream().filter(r->r.regionCode().equals("R1")).findFirst().orElseThrow();
        assertThat(region.writable()).isFalse();
        assertThat(region.districts()).filteredOn(d->d.districtCode().equals("D1")).singleElement().satisfies(d->assertThat(d.writable()).isTrue());
        assertThat(region.districts()).filteredOn(d->d.districtCode().equals("D2")).singleElement().satisfies(d->assertThat(d.writable()).isFalse());
        assertThat(finalization.status(admin,DAY).regions()).allSatisfy(r->assertThat(r.writable()).isTrue());
        assertThat(finalization.status(grant(false,DataScope.all()),DAY).regions()).allSatisfy(r->assertThat(r.writable()).isFalse());
        assertThat(daily.context(grant(false,DataScope.none()),DAY,"R1","D1").writable()).isFalse();
    }

    @Test void readProjectedGrantCannotCancelAnotherDistrictOrFinalizeTheRegion() {
        var mixed=grant(true,DataScope.org(List.of(FIRST)));
        daily.confirm(admin,scope("D1"));daily.confirm(admin,scope("D2"));
        assertThatThrownBy(()->finalization.cancelDistrict(mixed,scope("D2")))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("OUT_OF_SCOPE");
        assertThat(records.isConfirmed(SECOND,LocalDate.parse(DAY))).isTrue();
        finalization.cancelDistrict(mixed,scope("D1"));
        assertThat(records.isConfirmed(FIRST,LocalDate.parse(DAY))).isFalse();
        assertThatThrownBy(()->finalization.finalizeRegion(mixed,new DailyFinalizationService.Request(DAY,"R1"),true))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_REGION_SCOPE");
        assertThat(records.isFinalized("R1",LocalDate.parse(DAY))).isFalse();
    }

    private static DailyEvangelismData.ConfirmRequest scope(String district) {return new DailyEvangelismData.ConfirmRequest(DAY,"R1",district);}
    private static AccessGrant grant(boolean admin,DataScope write) {
        var account=new Account("fixture-mixed","fixture","가상 복수 권한","pkg","unused",true,1);
        return new AccessGrant(account,"pkg","가상",true,admin,Map.of(PROGRAM,new ActionPermission(true,true,true,true)),Map.of(),DataScope.all(),
                Map.of(PROGRAM,Map.of(ProgramAction.ACCESS,DataScope.all(),ProgramAction.READ,DataScope.all(),ProgramAction.WRITE,write)))
                .forProgram(PROGRAM,ProgramAction.READ);
    }
}
