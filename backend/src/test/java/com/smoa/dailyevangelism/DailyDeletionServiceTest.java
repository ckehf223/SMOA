package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import java.time.LocalDate;
import java.util.HashMap;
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
import com.smoa.reference.memory.MemoryReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

class DailyDeletionServiceTest {
    private static final String DAY="2026-12-04";
    private static final DistrictKey KEY=new DistrictKey("R1","D1");
    private final MemoryDailyEvangelismRepository repo=new MemoryDailyEvangelismRepository();
    private final DailyEvangelismService daily;
    private final DailyReportDraftService drafts;
    private final DailyDeletionService service;
    private final AccessGrant admin=grant("admin",true,DataScope.all(),true);
    private final AccessGrant user=grant("district",false,DataScope.org(List.of(KEY)),true);
    DailyDeletionServiceTest(){
        var reference=new MemoryReferenceRepository();var env=new MockEnvironment();env.setActiveProfiles("local-memory");
        var vault=new ContactVault(new SmoaProperties(null,null,null,null,new SmoaProperties.Contact("")),env);
        daily=new DailyEvangelismService(repo,reference,new ScopeEnforcer(reference),vault);
        drafts=new DailyReportDraftService(daily,repo,new TargetEditorService(daily,repo,vault),vault);
        service=new DailyDeletionService(repo,daily,drafts);
    }
    @Test void districtWriterDeletesOnlyNewFindingBAndRetainsKeepAndOtherStages(){
        var target=daily.create(user,new DailyEvangelismData.NewTargetRequest(DAY,"R1","D1","가상 직접삭제","101","CB",DAY,"GC","노방"));
        var nextDay=LocalDate.parse(DAY).plusDays(1).toString();
        var keep=drafts.context(user,nextDay,"R1","D1").targets().stream().filter(t->t.personId().equals(target.personId())).findFirst().orElseThrow();
        assertThat(keep.reportGroup()).isNotEqualTo("NEW");
        assertThatThrownBy(()->service.delete(user,target.personId(),new DailyDeletionData.Submit(nextDay,"R1","D1","",keep.revision())))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("ONLY_NEW_FIND_B");
        assertThat(repo.targets(KEY,LocalDate.parse(nextDay))).anyMatch(p->p.id()==Long.parseLong(target.personId()));
        var fresh=context().stream().filter(t->t.personId().equals(target.personId())).findFirst().orElseThrow();
        var result=service.delete(user,target.personId(),new DailyDeletionData.Submit(DAY,"R1","D1","",fresh.revision()));
        assertThat(result.status()).isEqualTo("APPROVED");assertThat(result.reason()).isEmpty();
        assertThat(repo.targets(KEY,LocalDate.parse(nextDay))).noneMatch(p->p.id()==Long.parseLong(target.personId()));
        var progressed=daily.create(user,new DailyEvangelismData.NewTargetRequest(DAY,"R1","D1","가상 단계보존","101","MP",DAY,"GC","노방"));
        assertThatThrownBy(()->service.delete(user,progressed.personId(),input())).isInstanceOf(ApiException.class).extracting("code").isEqualTo("ONLY_NEW_FIND_B");
    }
    @Test void directDeletionChecksRevisionDistrictWritePermissionAndReportFinalization(){
        var target=daily.create(user,new DailyEvangelismData.NewTargetRequest(DAY,"R1","D1","가상 삭제검증","101","CB",DAY,"GC","노방"));
        assertThatThrownBy(()->service.delete(user,target.personId(),new DailyDeletionData.Submit(DAY,"R1","D1","","old")))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("TARGET_CHANGED");
        var reader=grant("reader",false,DataScope.org(List.of(KEY)),false);
        assertThatThrownBy(()->service.delete(reader,target.personId(),input())).isInstanceOf(ApiException.class);
        var other=grant("other",false,DataScope.org(List.of(new DistrictKey("R1","D2"))),true);
        assertThatThrownBy(()->service.delete(other,target.personId(),input())).isInstanceOf(ApiException.class);
        drafts.confirm(user,scope());
        assertThatThrownBy(()->service.delete(user,target.personId(),input())).isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_CONFIRMED");
    }
    @Test void submissionRetainsTheDraftAndRequiresAdminApprovalBeforeAnyDeletion(){
        var id=drafts.saveForm(user,null,fields("가상 신규"));
        var r=submit(id);
        assertThat(service.list(admin,"PENDING")).extracting(DailyDeletionData.View::id).containsExactly(r.id());
        assertThatThrownBy(()->service.list(user,"PENDING")).isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_ADMIN_REQUIRED");
        assertThatThrownBy(()->service.submit(user,id,input())).isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_ADMIN_REQUIRED");
        assertThat(context()).extracting(DailyEvangelismData.Target::personId).contains(id);
        assertThatThrownBy(()->drafts.confirm(user,scope())).isInstanceOf(ApiException.class).extracting("code").isEqualTo("DELETE_REQUEST_PENDING");
        assertThatThrownBy(()->service.review(user,r.id(),new DailyDeletionData.Review("APPROVE","")))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("FINAL_ADMIN_REQUIRED");
        var otherSuper=grant("other-admin",true,DataScope.all(),true);
        assertThatThrownBy(()->service.review(otherSuper,r.id(),new DailyDeletionData.Review("APPROVE","")))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("FINAL_ADMIN_REQUIRED");
        assertThatThrownBy(()->drafts.discard(user,id,scope())).isInstanceOf(ApiException.class).extracting("code").isEqualTo("DELETE_APPROVAL_REQUIRED");
        drafts.saveForm(user,null,fields("가상 관련없는 신규"));
        var confirmed=drafts.confirm(admin,scope());
        assertThat(confirmed.confirmed()).isTrue();
        assertThat(confirmed.pendingChanges()).containsExactly(id);
        assertThat(repo.draft(KEY,LocalDate.parse(DAY))).extracting(DailyEvangelismData.DraftEdit::id).containsExactly(Long.parseLong(id));
        assertThat(repo.targets(KEY,LocalDate.parse(DAY))).anyMatch(person->person.name().equals("가상 관련없는 신규"));
        assertThat(service.list(admin,"PENDING")).extracting(DailyDeletionData.View::id).containsExactly(r.id());
        new DailyFinalizationService(repo,daily,drafts).finalizeRegion(admin,new DailyFinalizationService.Request(DAY,"R1"),true);
        assertThat(repo.isFinalized("R1",LocalDate.parse(DAY))).isTrue();
        assertThat(drafts.context(admin,DAY,"R1","D1").pendingChanges()).containsExactly(id);
        assertThat(repo.snapshots(KEY,LocalDate.parse(DAY),LocalDate.parse(DAY)).get(LocalDate.parse(DAY)).targets())
                .extracting(DailyEvangelismData.Target::personId).doesNotContain(id);
        assertThat(service.detail(admin,r.id()).canApprove()).isTrue();
        service.review(admin,r.id(),new DailyDeletionData.Review("APPROVE","중복 신규 확인"));
        assertThat(context()).extracting(DailyEvangelismData.Target::personId).doesNotContain(id);
        var done=service.list(admin,"APPROVED").getFirst();
        assertThat(done.reviewerName()).isEqualTo("가상 admin");assertThat(done.reviewedAt()).isNotNull();
        assertThatThrownBy(()->service.review(admin,r.id(),new DailyDeletionData.Review("APPROVE","")))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("DELETE_REQUEST_PROCESSED");
    }
    @Test void adminCanDeleteFromAConfirmedReportWithoutReopeningAndOtherPeopleAreRetained() throws Exception {
        var fresh=daily.create(user,new DailyEvangelismData.NewTargetRequest(DAY,"R1","D1","가상 실제 신규","101","CB",DAY,"GC","노방"));
        var other=daily.create(user,new DailyEvangelismData.NewTargetRequest(DAY,"R1","D1","가상 보존 신규","102","CB",DAY,"GC","노방"));
        drafts.confirm(admin,scope());
        assertThatThrownBy(()->service.delete(user,fresh.personId(),input())).isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_CONFIRMED");
        var r=submit(fresh.personId());
        assertThat(repo.targets(KEY,LocalDate.parse(DAY))).extracting(DailyEvangelismData.Person::id).contains(Long.parseLong(fresh.personId()));
        assertThat(service.detail(admin,r.id()).impact()).containsEntry("people",1L);
        service.review(admin,r.id(),new DailyDeletionData.Review("APPROVE","오기입 확인"));
        assertThat(repo.isConfirmed(KEY,LocalDate.parse(DAY))).isTrue();
        assertThat(repo.snapshots(KEY,LocalDate.parse(DAY),LocalDate.parse(DAY)).get(LocalDate.parse(DAY)).targets())
                .extracting(DailyEvangelismData.Target::personId).doesNotContain(fresh.personId()).contains(other.personId());
        assertThat(context()).extracting(DailyEvangelismData.Target::personId).doesNotContain(fresh.personId()).contains(other.personId());
        assertThat(repo.targets(KEY,LocalDate.parse(DAY))).extracting(DailyEvangelismData.Person::id).doesNotContain(Long.parseLong(fresh.personId()));
        assertThat(repo.changes(KEY,LocalDate.parse(DAY),LocalDate.parse(DAY))).extracting(DailyEvangelismData.Change::personId).doesNotContain(fresh.personId()).contains(other.personId());
        drafts.confirm(user,scope());
        var snapshot=repo.snapshots(KEY,LocalDate.parse(DAY),LocalDate.parse(DAY)).get(LocalDate.parse(DAY));
        assertThat(snapshot.changes()).extracting(DailyEvangelismData.Change::personId).doesNotContain(fresh.personId()).contains(other.personId());
        assertThat(snapshot.details()).doesNotContainKey(fresh.personId());
        assertThatThrownBy(()->daily.export(admin,DAY,DAY,"R1","D1")).isInstanceOf(ApiException.class).extracting("code").isEqualTo("NO_CONFIRMED_REPORTS");
    }
    @Test void duplicateSubmissionIsRejectedAndRejectingKeepsDataAndAllowsAReasonedResubmission(){
        var id=drafts.saveForm(user,null,fields("가상 반려"));var r=submit(id);
        assertThatThrownBy(()->submit(id)).isInstanceOf(ApiException.class).extracting("code").isEqualTo("DELETE_REQUEST_PENDING");
        assertThatThrownBy(()->service.review(admin,r.id(),new DailyDeletionData.Review("REJECT"," ")))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("INVALID_DELETE_REASON");
        service.review(admin,r.id(),new DailyDeletionData.Review("REJECT","실제 신규로 확인"));
        assertThat(context()).extracting(DailyEvangelismData.Target::personId).contains(id);
        assertThat(service.list(admin,"REJECTED")).hasSize(1);assertThat(submit(id).id()).isNotEqualTo(r.id());
    }
    @Test void changedDataCannotBeApprovedAndReadOnlyOrOtherDistrictAccountsCannotRequestOrReadIt(){
        var id=drafts.saveForm(user,null,fields("가상 변경"));var r=submit(id);
        var edit=fields("가상 변경 이후");
        edit.put("revision",drafts.readForm(user,DAY,"R1","D1",Long.parseLong(id)).get("revision").toString());
        drafts.saveForm(user,Long.parseLong(id),edit);
        assertThat(service.detail(admin,r.id()).canApprove()).isFalse();
        assertThatThrownBy(()->service.review(admin,r.id(),new DailyDeletionData.Review("APPROVE","")))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("DELETE_TARGET_CHANGED");
        var other=grant("other",true,DataScope.org(List.of(new DistrictKey("R1","D2"))),true);
        assertThat(service.list(other,"ALL")).isEmpty();
        assertThatThrownBy(()->service.detail(other,r.id())).isInstanceOf(ApiException.class).extracting("code").isEqualTo("OUT_OF_SCOPE");
        var reader=grant("reader",true,DataScope.org(List.of(KEY)),false);
        assertThatThrownBy(()->service.submit(reader,id,input())).isInstanceOf(ApiException.class);
        assertThat(context()).extracting(DailyEvangelismData.Target::name).contains("가상 변경 이후");
    }
    @Test void onlyNewActiveFindBRowsAreEligible(){
        assertThatThrownBy(()->submit("1")).isInstanceOf(ApiException.class).extracting("code").isEqualTo("ONLY_NEW_FIND_B");
        var fields=fields("가상 만픽");fields.put("stageCode","MP");var id=drafts.saveForm(user,null,fields);
        assertThatThrownBy(()->submit(id)).isInstanceOf(ApiException.class).extracting("code").isEqualTo("ONLY_NEW_FIND_B");
        assertThatThrownBy(()->service.submit(admin,id,new DailyDeletionData.Submit(DAY,"R1","D1"," ")))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("INVALID_DELETE_REASON");
    }
    @Test void stagingAStageChangeCannotTurnAnExistingKeepTargetIntoADeletableNewFinding(){
        var original=context().stream().filter(t->t.personId().equals("1")).findFirst().orElseThrow();
        assertThat(original.reportGroup()).isEqualTo("KEEP");
        var changed=drafts.change(user,"1",new DailyEvangelismData.UpdateTargetRequest(DAY,"R1","D1","MP",null,original.revision()),false);
        var restored=drafts.change(user,"1",new DailyEvangelismData.UpdateTargetRequest(DAY,"R1","D1","CB",null,changed.revision()),false);
        assertThat(restored.reportGroup()).isEqualTo("KEEP");
        assertThatThrownBy(()->submit("1")).isInstanceOf(ApiException.class).extracting("code").isEqualTo("ONLY_NEW_FIND_B");
        assertThatThrownBy(()->service.delete(user,"1",input())).isInstanceOf(ApiException.class).extracting("code").isEqualTo("ONLY_NEW_FIND_B");
        assertThat(repo.targets(KEY,LocalDate.parse(DAY))).extracting(DailyEvangelismData.Person::id).contains(1L);
    }
    private DailyDeletionData.View submit(String id){return service.submit(admin,id,input());}
    private DailyDeletionData.Submit input(){return new DailyDeletionData.Submit(DAY,"R1","D1","가상 오기입 확인 요청");}
    private DailyEvangelismData.ConfirmRequest scope(){return new DailyEvangelismData.ConfirmRequest(DAY,"R1","D1");}
    private List<DailyEvangelismData.Target> context(){return drafts.context(user,DAY,"R1","D1").targets();}
    private Map<String,String> fields(String name){return new HashMap<>(Map.of("date",DAY,"regionCode","R1","districtCode","D1","name",name,"employeeId","101","stageCode","CB","findDate",DAY,"type1","GC","type2","노방"));}
    private static AccessGrant grant(String username,boolean admin,DataScope scope,boolean write){
        var account=new Account(username,username,"가상 "+username,"pkg","unused",true,1);
        return new AccessGrant(account,"pkg","가상",true,admin,Map.of("dailyEvangelism",new ActionPermission(true,true,write,true)),Map.of(),scope);
    }
}
