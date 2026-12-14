package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.*;
import java.io.ByteArrayInputStream;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.common.ApiException;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.memory.MemoryReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

class DailyFinalizationServiceTest {
    private static final String DAY="2026-12-04";
    private final MemoryDailyEvangelismRepository repo=new MemoryDailyEvangelismRepository();
    private final MemoryReferenceRepository reference=new MemoryReferenceRepository();
    private final DailyEvangelismService daily=new DailyEvangelismService(repo,reference,new ScopeEnforcer(reference),org.mockito.Mockito.mock(com.smoa.crypto.ContactVault.class));
    private final DailyFinalizationService finalization=new DailyFinalizationService(repo,daily,drafts());
    private final AccessGrant admin=grant(true,DataScope.all());
    private final AccessGrant district=grant(false,DataScope.org(List.of(new DistrictKey("R1","D1"))));
    private DailyEvangelismData.ConfirmRequest scope(String district) {return new DailyEvangelismData.ConfirmRequest(DAY,"R1",district);}
    private DailyFinalizationService.Request region() {return new DailyFinalizationService.Request(DAY,"R1");}

    @Test void districtCanConfirmAndCancelOnlyItsOwnDayWhileBusinessRecordsAreRetained() {
        daily.saveActivities(district,new DailyEvangelismData.ActivityRequest(DAY,"R1","D1",List.of(new DailyEvangelismData.ActivityInput("101",1))));
        assertThat(daily.confirm(district,scope("D1")).confirmed()).isTrue();
        assertThatThrownBy(()->daily.saveActivities(district,new DailyEvangelismData.ActivityRequest(DAY,"R1","D1",List.of())))
            .isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_CONFIRMED");
        assertThatThrownBy(()->finalization.cancelDistrict(district,scope("D2"))).isInstanceOf(ApiException.class).extracting("code").isEqualTo("OUT_OF_SCOPE");
        finalization.cancelDistrict(district,scope("D1"));
        var current=daily.context(district,DAY,"R1","D1");assertThat(current.confirmed()).isFalse();
        assertThat(current.members().getFirst().status()).isEqualTo(1);
        assertThat(finalization.status(district,DAY).regions().getFirst().districts()).hasSize(1);
        assertThat(finalization.status(district,DAY).regions()).hasSize(1);
    }
    @Test void districtReceivesDailyReportWithoutWeeklyData() {
        var report=daily.summary(district,DAY,"R1","D1");assertThat(report.day()).isNotNull();assertThat(report.week()).isNull();
        assertThat(report.previousWeek()).isNull();assertThat(report.weeklyComparison()).isNull();
        assertThat(daily.summary(admin,DAY,"R1","D1").week()).isNotNull();
    }
    @Test void anUnconfirmedDistrictCannotChangeAnAlreadyFinalizedDay() {
        repo.setFinalized("R1",LocalDate.parse(DAY),true,com.smoa.audit.AuditStamp.current());
        assertThatThrownBy(()->daily.confirm(district,scope("D1"))).isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_CONFIRMED");
    }
    @Test void adminCanFinalizeIncompleteDistrictsAndDistrictCancellationRemainsLocked() {
        assertThatThrownBy(()->finalization.finalizeRegion(district,region(),true)).isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_ADMIN_REQUIRED");
        daily.confirm(district,scope("D1"));
        finalization.finalizeRegion(admin,region(),true);
        assertThat(repo.isFinalized("R1",LocalDate.parse(DAY))).isTrue();
        assertThat(repo.isConfirmed(new DistrictKey("R1","D2"),LocalDate.parse(DAY))).isTrue();
        assertThat(daily.context(admin,DAY,"R1","D2").members()).allSatisfy(member->assertThat(member.status()).isNull());
        assertThatThrownBy(()->finalization.cancelDistrict(district,scope("D1"))).isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_FINALIZED");
        assertThatThrownBy(()->finalization.cancelDistrict(admin,scope("D1"))).isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_FINALIZED");
        finalization.finalizeRegion(admin,region(),false);
        assertThat(repo.readConfirmation(new DistrictKey("R1","D1"),LocalDate.parse(DAY))).isTrue();
        finalization.cancelDistrict(district,scope("D1"));
        assertThat(repo.readConfirmation(new DistrictKey("R1","D2"),LocalDate.parse(DAY))).isTrue();
    }

    @Test void adminCorrectsFinalizedActivityWhileOrdinaryAndAllScopeNonAdminsCannot() {
        finalization.finalizeRegion(admin,region(),true);
        daily.saveActivities(admin,new DailyEvangelismData.ActivityRequest(DAY,"R1","D1",List.of(new DailyEvangelismData.ActivityInput("101",2))));
        assertThat(daily.context(district,DAY,"R1","D1").members().getFirst().status()).isEqualTo(2);
        assertThat(repo.isFinalized("R1",LocalDate.parse(DAY))).isTrue();
        assertThat(daily.lockUnconfirmedDay(new DistrictKey("R1","D1"),LocalDate.parse(DAY))).isFalse();
        for(var ordinary:List.of(district,grant(false,DataScope.all()))) {
            assertThatThrownBy(()->daily.saveActivities(ordinary,new DailyEvangelismData.ActivityRequest(DAY,"R1","D1",List.of())))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_CONFIRMED");
            assertThatThrownBy(()->finalization.finalizeRegion(ordinary,region(),true))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_ADMIN_REQUIRED");
        }
        assertThatThrownBy(()->finalization.finalizeRegion(grant(true,DataScope.org(List.of(new DistrictKey("R1","D1")))),region(),true))
            .isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_REGION_SCOPE");
    }

    @Test void laterDistrictConfirmationLocksHistoricWritesAndCancelsInThatDistrictOnly() {
        var previous=LocalDate.parse(DAY).minusDays(1).toString();
        var oldReport=new DailyEvangelismData.ConfirmRequest(previous,"R1","D1");
        daily.saveActivities(district,new DailyEvangelismData.ActivityRequest(previous,"R1","D1",
                List.of(new DailyEvangelismData.ActivityInput("101",1))));
        daily.confirm(district,oldReport);
        daily.confirm(district,scope("D1"));

        var history=daily.context(admin,previous,"R1","D1");
        assertThat(history.confirmed()).isTrue();
        assertThat(history.writable()).isFalse();
        assertThat(history.latestConfirmedDate()).isEqualTo(LocalDate.parse(DAY));
        assertThat(history.members().getFirst().status()).isEqualTo(1);
        assertThat(daily.context(admin,previous,"R1","D2").writable()).isTrue();
        for(var writer:List.of(district,admin)) {
            assertHistorical(()->daily.saveActivities(writer,new DailyEvangelismData.ActivityRequest(previous,"R1","D1",List.of())));
            assertHistorical(()->daily.confirm(writer,oldReport));
            assertHistorical(()->finalization.cancelDistrict(writer,oldReport));
        }
        var status=finalization.status(admin,previous).regions().getFirst();
        assertThat(status.writable()).isFalse();
        assertThat(status.latestConfirmedDate()).isEqualTo(LocalDate.parse(DAY));
        assertThat(status.districts()).filteredOn(entry->entry.districtCode().equals("D1"))
                .allSatisfy(entry->assertThat(entry.writable()).isFalse());
        assertHistorical(()->finalization.finalizeRegion(admin,new DailyFinalizationService.Request(previous,"R1"),true));
        assertHistorical(()->finalization.finalizeRegion(admin,new DailyFinalizationService.Request(previous,"R1"),false));
        assertThat(repo.readConfirmation(new DistrictKey("R1","D2"),LocalDate.parse(previous))).isFalse();
        assertThat(daily.context(district,LocalDate.parse(DAY).plusDays(1).toString(),"R1","D1").writable()).isTrue();
        finalization.cancelDistrict(district,scope("D1"));
        assertThat(daily.context(admin,previous,"R1","D1").writable()).isTrue();
    }

    @Test void regionalCutoffOnlyCountsActiveFinalizationsAndDoesNotCrossRegions() {
        var date=LocalDate.parse(DAY);
        var previous=date.minusDays(1).toString();
        repo.setFinalized("R1",date,true,com.smoa.audit.AuditStamp.current());
        repo.setFinalized("R1",date.plusDays(1),false,com.smoa.audit.AuditStamp.current());
        var locked=daily.context(admin,previous,"R1","D2");
        assertThat(locked.confirmed()).isFalse();
        assertThat(locked.writable()).isFalse();
        assertThat(locked.latestConfirmedDate()).isEqualTo(date);
        assertThat(daily.context(admin,previous,"R2","D1").writable()).isTrue();

        finalization.finalizeRegion(admin,region(),false);
        assertThat(daily.context(admin,previous,"R1","D2").writable()).isTrue();
    }

    private static void assertHistorical(org.assertj.core.api.ThrowableAssert.ThrowingCallable operation) {
        assertThatThrownBy(operation).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_BEFORE_LATEST_CONFIRMATION");
    }

    private DailyReportDraftService drafts() {
        var environment=new org.springframework.mock.env.MockEnvironment();environment.setActiveProfiles("local-memory");
        var vault=new com.smoa.crypto.ContactVault(new com.smoa.config.SmoaProperties(null,null,null,null,
                new com.smoa.config.SmoaProperties.Contact("")),environment);
        return new DailyReportDraftService(daily,repo,new TargetEditorService(daily,repo,vault),vault);
    }
    @Test void cumulativeWorkbookCombinesAllDistrictsAndRepeatingTheImportDoesNotDuplicateRows() throws Exception {
        daily.create(admin,new DailyEvangelismData.NewTargetRequest(DAY,"R1","D1","가상 첫구역","101","CB",DAY,"GC","노방"));
        daily.create(admin,new DailyEvangelismData.NewTargetRequest(DAY,"R1","D2","가상 둘째구역","201","CB",DAY,"GC","노방"));
        daily.confirm(admin,scope("D1"));daily.confirm(admin,scope("D2"));
        assertThatThrownBy(()->daily.export(admin,DAY,DAY,"R1",null)).isInstanceOf(ApiException.class).extracting("code").isEqualTo("NO_CONFIRMED_REPORTS");
        finalization.finalizeRegion(admin,region(),true);
        byte[] first=daily.export(admin,DAY,DAY,null,null);
        byte[] again=daily.applyWorkbook(admin,DAY,DAY,null,null,new ByteArrayInputStream(first),null);
        try(var workbook=new XSSFWorkbook(new ByteArrayInputStream(again))) {
            assertThat(workbook.getSheet("찾기DB").getLastRowNum()).isEqualTo(2);
            assertThat(workbook.getSheet("변경내역").getLastRowNum()).isEqualTo(2);
        }
        assertThatThrownBy(()->daily.export(district,DAY,DAY,null,null)).isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_ADMIN_REQUIRED");
    }
    private static AccessGrant grant(boolean admin,DataScope scope) {
        return new AccessGrant(new Account("tester","tester","가상 계정","pkg","unused",true,1),"pkg","가상",true,admin,
            Map.of("dailyEvangelism",new ActionPermission(true,true,true,true)),Map.of(),scope);
    }
}
