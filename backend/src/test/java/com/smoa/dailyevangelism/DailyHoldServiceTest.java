package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.config.SmoaProperties;
import com.smoa.crypto.ContactVault;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.memory.MemoryReferenceRepository;
import com.smoa.scope.ScopeEnforcer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

class DailyHoldServiceTest {
    private static final String DAY="2026-11-27";
    private static final DistrictKey PAIR=new DistrictKey("R1","D1");
    private final DailyHoldMapper mapper=mock(DailyHoldMapper.class);
    private final MemoryDailyEvangelismRepository repo=new MemoryDailyEvangelismRepository();
    private final Map<String,String> stored=new HashMap<>();
    private final ObjectMapper json=new ObjectMapper().findAndRegisterModules();
    private DailyEvangelismService daily;
    private DailyReportDraftService drafts;
    private TargetEditorService editor;
    private DailyHoldService service;
    private ContactVault vault;
    private final AccessGrant grant=grant();

    @BeforeEach void setup() {
        var env=new MockEnvironment();env.setActiveProfiles("local-memory");
        vault=new ContactVault(new SmoaProperties(null,null,null,null,new SmoaProperties.Contact("")),env);
        var reference=new MemoryReferenceRepository();
        daily=new DailyEvangelismService(repo,reference,new ScopeEnforcer(reference),vault);
        editor=new TargetEditorService(daily,repo,vault);
        drafts=new DailyReportDraftService(daily,repo,editor,vault);
        var library=mock(LibraryContext.class);when(library.id()).thenReturn("fixture");
        service=new DailyHoldService(mapper,repo,daily,drafts,json,vault,library);
        when(mapper.read(anyMap())).thenAnswer(c->stored.get(c.<Map<String,Object>>getArgument(0).get("code")));
        when(mapper.lock(anyMap())).thenAnswer(c->stored.get(c.<Map<String,Object>>getArgument(0).get("code")));
        when(mapper.insert(anyMap())).thenAnswer(c->{var p=c.<Map<String,Object>>getArgument(0);stored.put(p.get("code").toString(),p.get("value").toString());return 1;});
        when(mapper.update(anyMap())).thenAnswer(c->{var p=c.<Map<String,Object>>getArgument(0);stored.put(p.get("code").toString(),p.get("value").toString());return 1;});
        when(mapper.conflicts(anyMap())).thenReturn(Map.of("progressions",0L,"calls",0L,"sheetProgress",0L,"otherDrafts",0L,"otherConfirmedReports",0L));
        when(mapper.applications(anyMap())).thenReturn(List.of());
        when(mapper.applicationSheets(anyMap())).thenReturn(List.of());
        when(mapper.list(anyMap())).thenAnswer(c->stored.entrySet().stream().filter(e->e.getValue().contains("\"state\":\"HELD\""))
                .map(e->Map.<String,Object>of("code",e.getKey(),"value",e.getValue())).toList());
    }

    @Test void approvalWaitsAreVisibleButNeverRestoreableThroughDistrictHoldEndpoints() {
        String id="9c3187bd-60ff-44fb-82dd-d0286a7610bd";
        when(mapper.pendingApplications(anyMap())).thenReturn(List.of(Map.of("applicationId",id,"personId","77","name","가상 승인대기","date",DAY,"revision","pending-revision")));
        var item=service.list(grant,"R1","D1").items().getFirst();
        assertThat(item.kind()).isEqualTo("QUALIFICATION_PENDING");assertThat(item.canResubmit()).isFalse();
        assertThat(item.reason()).isEqualTo("관리자승인 대기중");
        assertThatThrownBy(()->service.sourceForResubmit(grant,item.holdId())).isInstanceOf(ApiException.class);
        assertThatThrownBy(()->service.lockForResubmit(grant,item.holdId(),item.revision())).isInstanceOf(ApiException.class);
        assertThatThrownBy(()->service.delete(grant,item.holdId(),new DailyHoldData.Delete(item.revision()))).isInstanceOf(ApiException.class);
        verify(mapper,never()).insert(anyMap());verify(mapper,never()).update(anyMap());
        verify(mapper).pendingApplications(argThat(p->p.get("storageKey").equals("fixture")&&p.get("regionCode").equals("R1")&&p.get("districtCode").equals("D1")));
    }
    @Test void negativeDraftIsSealedThenMovedWithoutCreatingOrDeletingAPersonAndRetriesAreIdempotent() throws Exception {
        var form=form("가상 보류");form.put("phone","010-0000-0123");
        String id=drafts.saveForm(grant,null,form);
        var request=request(id);
        var item=service.hold(grant,id,request);
        assertThat(item.holdId()).isEqualTo("HLD1_DRAFT_"+request.requestId());
        assertThat(repo.draft(PAIR,LocalDate.parse(DAY))).isEmpty();
        assertThat(repo.targets(PAIR,LocalDate.parse(DAY))).noneMatch(p->p.name().equals("가상 보류"));
        assertThat(stored.get(item.holdId())).doesNotContain("가상 보류","전화로 다시 확인","010-0000-0123");
        var source=service.sourceForResubmit(grant,item.holdId());
        assertThat(source.form()).containsEntry("phone","010-0000-0123").containsEntry("name","가상 보류");
        assertThat(source.toString()).doesNotContain("가상 보류","010-0000-0123");
        assertThat(service.list(grant,"R1","D1").items()).containsExactly(item);
        assertThat(service.hold(grant,id,request)).isEqualTo(item);
        verify(mapper,times(1)).insert(anyMap());
    }
    @Test void deleteChecksRevisionAndKeepsOriginalSuppressedWithoutRestore() throws Exception {
        String id=editor.save(grant,"people",null,form("가상 삭제"));
        var item=service.hold(grant,id,request(id));
        var key=item.holdId();
        assertThatThrownBy(()->service.delete(grant,key,new DailyHoldData.Delete("stale"))).isInstanceOf(ApiException.class);
        var denied=new AccessGrant(grant.account(),"pkg","test",true,false,grant.permissions(),Map.of(),DataScope.all(),
                Map.of("dailyEvangelism",Map.of(com.smoa.program.ProgramAction.WRITE,DataScope.none())));
        assertThatThrownBy(()->service.delete(denied,key,new DailyHoldData.Delete(item.revision()))).isInstanceOf(ApiException.class);
        service.delete(grant,key,new DailyHoldData.Delete(item.revision()));
        assertThat(service.list(grant,"R1","D1").items()).isEmpty();
        var head=json.readValue(stored.get(key),DailyHoldData.Header.class);
        assertThat(head.suppressOriginalFinding()).isTrue();
        assertThat(head.state()).isEqualTo("DELETED");
        assertThatThrownBy(()->service.sourceForResubmit(grant,key)).isInstanceOf(ApiException.class);
        assertThatThrownBy(()->service.lockForResubmit(grant,key,head.revision())).isInstanceOf(ApiException.class);
        verify(mapper).update(anyMap());
    }
    @Test void aDistrictHoldAcceptsABlankReason(){
        String id=drafts.saveForm(grant,null,form("가상 선택사유"));
        var old=request(id);
        var item=service.hold(grant,id,new DailyHoldData.Submit(old.date(),old.regionCode(),old.districtCode(),old.revision(),"",old.requestId()));
        assertThat(item.reason()).isEmpty();assertThat(service.list(grant,"R1","D1").items()).containsExactly(item);
    }
    @Test void olderHoldHeadersWithoutSheetIdsRemainReadable() throws Exception {
        String id=drafts.saveForm(grant,null,form("가상 이전 보류"));
        var item=service.hold(grant,id,request(id));
        var header=(com.fasterxml.jackson.databind.node.ObjectNode)json.readTree(stored.get(item.holdId()));
        header.remove("sheetIds");stored.put(item.holdId(),json.writeValueAsString(header));
        assertThat(service.sourceForResubmit(grant,item.holdId()).header().sheetIds()).isEmpty();
        assertThat(service.list(grant,"R1","D1").items()).containsExactly(item);
    }

    @Test void positiveHoldPreservesOriginalPersonAndNewLogWhileRemovingOnlyThePendingEdit() {
        String id=editor.save(grant,"people",null,form("가상 원본"));
        var fields=new HashMap<String,String>(form("가상 원본"));
        fields.put("place","천호역");fields.put("revision",editor.read(grant,"people","R1","D1",Long.parseLong(id)).get("revision").toString());
        drafts.saveForm(grant,Long.parseLong(id),fields);
        var before=editor.read(grant,"people","R1","D1",Long.parseLong(id));
        var changes=repo.changes(PAIR,LocalDate.parse(DAY),LocalDate.parse(DAY));
        var item=service.hold(grant,id,request(id));
        assertThat(item.holdId()).isEqualTo("HLD1_"+id);
        assertThat(editor.read(grant,"people","R1","D1",Long.parseLong(id))).isEqualTo(before);
        assertThat(repo.changes(PAIR,LocalDate.parse(DAY),LocalDate.parse(DAY))).isEqualTo(changes);
        assertThat(repo.draft(PAIR,LocalDate.parse(DAY))).isEmpty();
        assertThat(service.sourceForResubmit(grant,item.holdId()).form()).containsEntry("place","천호역");
    }

    @Test void confirmedDaysProgressAndCallsBlockHoldBeforeAnyMetadataOrDraftRemoval() {
        String id=editor.save(grant,"people",null,form("가상 통화"));
        var request=request(id);
        when(mapper.conflicts(anyMap())).thenReturn(Map.of("calls",1L));
        assertThatThrownBy(()->service.hold(grant,id,request)).isInstanceOf(ApiException.class).extracting("code").isEqualTo("HOLD_TARGET_PROGRESS");
        assertThat(stored).isEmpty();
        daily.confirm(grant,new DailyEvangelismData.ConfirmRequest(DAY,"R1","D1"));
        assertThatThrownBy(()->service.hold(grant,id,request)).isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_CONFIRMED");
        verify(mapper,never()).insert(anyMap());
    }
    @Test void anotherConfirmedDayContainingTheSameNewFindingAsKeepBlocksHoldAndPreservesBothReportsAndTheDraft() {
        String id=editor.save(grant,"people",null,form("가상 다른 확정일보"));
        var edited=form("가상 다른 확정일보");edited.put("place","천호역");
        edited.put("revision",editor.read(grant,"people","R1","D1",Long.parseLong(id)).get("revision").toString());
        drafts.saveForm(grant,Long.parseLong(id),edited);
        var request=request(id);
        String later=LocalDate.parse(DAY).plusDays(1).toString();
        var original=editor.read(grant,"people","R1","D1",Long.parseLong(id));
        var pending=repo.draft(PAIR,LocalDate.parse(DAY));
        when(mapper.conflicts(anyMap())).thenReturn(Map.of("otherConfirmedReports",1L));
        assertThatThrownBy(()->service.hold(grant,id,request)).isInstanceOfSatisfying(ApiException.class,error->{
            assertThat(error.code()).isEqualTo("HOLD_OTHER_CONFIRMED_REPORT");
            assertThat(error.getMessage()).contains("확정을 먼저 취소");
        });
        var frozen=daily.confirm(grant,new DailyEvangelismData.ConfirmRequest(later,"R1","D1"));
        assertThat(frozen.targets()).anySatisfy(t->{assertThat(t.personId()).isEqualTo(id);assertThat(t.reportGroup()).isEqualTo("KEEP");});
        assertThat(daily.context(grant,DAY,"R1","D1").confirmed()).isFalse();
        assertThatThrownBy(()->service.hold(grant,id,request)).isInstanceOfSatisfying(ApiException.class,error->
                assertThat(error.code()).isEqualTo("REPORT_BEFORE_LATEST_CONFIRMATION"));
        assertThat(daily.context(grant,later,"R1","D1")).isEqualTo(frozen);
        assertThat(editor.read(grant,"people","R1","D1",Long.parseLong(id))).isEqualTo(original);
        assertThat(repo.draft(PAIR,LocalDate.parse(DAY))).isEqualTo(pending).isNotEmpty();
        assertThat(stored).isEmpty();verify(mapper,never()).insert(anyMap());
        verify(mapper).conflicts(argThat(p->p.get("confirmedCode").equals("DR1_"+p.get("draftCode").toString().substring(4))));
    }

    @Test void resubmissionChangesOnlyTheHoldStateAndKeepsOriginalSuppressionAndSnapshot() throws Exception {
        String id=drafts.saveForm(grant,null,form("가상 재상신"));
        var item=service.hold(grant,id,request(id));
        var source=service.lockForResubmit(grant,item.holdId(),item.revision());
        service.markResubmitted(source,UUID.randomUUID().toString(),"987","재확인 후 재상신",AuditStamp.system());
        var header=json.readValue(stored.get(item.holdId()),DailyHoldData.Header.class);
        assertThat(header.state()).isEqualTo("RESUBMITTED");
        assertThat(header.suppressOriginalFinding()).isTrue();
        assertThat(header.personId()).isEqualTo(id);
        assertThat(service.sourceForResubmit(grant,item.holdId()).form()).isEqualTo(source.form());
        assertThat(service.list(grant,"R1","D1").items()).isEmpty();
        assertThatThrownBy(()->service.lockForResubmit(grant,item.holdId(),header.revision())).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("HOLD_ALREADY_RESUBMITTED");
        assertThatThrownBy(()->service.markResubmitted(source,UUID.randomUUID().toString(),"988","중복 시도",AuditStamp.system()))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("HOLD_CHANGED");
    }

    @Test void changedRevisionOrOutsideDistrictCannotRevealOrMoveTheSource() {
        String id=drafts.saveForm(grant,null,form("가상 권한"));
        var request=request(id);
        var bad=new DailyHoldData.Submit(DAY,"R1","D1","stale",request.reason(),request.requestId());
        assertThatThrownBy(()->service.hold(grant,id,bad)).isInstanceOf(ApiException.class).extracting("code").isEqualTo("TARGET_CHANGED");
        assertThat(repo.draft(PAIR,LocalDate.parse(DAY))).isNotEmpty();
        var item=service.hold(grant,id,request);
        var outside=new AccessGrant(grant.account(),"pkg","test",true,false,grant.permissions(),Map.of(),DataScope.org(List.of(new DistrictKey("R1","D2"))));
        assertThatThrownBy(()->service.sourceForResubmit(outside,item.holdId())).isInstanceOf(ApiException.class).extracting("code").isEqualTo("OUT_OF_SCOPE");
        assertThatThrownBy(()->service.list(outside,"R1","D1")).isInstanceOf(ApiException.class).extracting("code").isEqualTo("OUT_OF_SCOPE");
    }

    @Test void aDraftBasedOnAnOlderCanonicalRevisionCannotBeArchivedAsIfItWereCurrent() {
        String id=editor.save(grant,"people",null,form("가상 동시 수정"));
        var old=form("가상 동시 수정");old.put("place","천호역");
        old.put("revision",editor.read(grant,"people","R1","D1",Long.parseLong(id)).get("revision").toString());
        drafts.saveForm(grant,Long.parseLong(id),old);
        var staleDraft=repo.draft(PAIR,LocalDate.parse(DAY));
        var request=request(id);
        var changed=form("가상 동시 수정");changed.put("place","강동역");changed.put("revision",old.get("revision"));
        editor.save(grant,"people",Long.parseLong(id),changed);
        assertThat(repo.draft(PAIR,LocalDate.parse(DAY))).isEmpty();
        assertThatThrownBy(()->service.hold(grant,id,request)).isInstanceOf(ApiException.class).extracting("code").isEqualTo("TARGET_CHANGED");
        assertThat(drafts.readForm(grant,DAY,"R1","D1",Long.parseLong(id))).containsEntry("place","강동역");
        // 배포 전부터 남아 있던 구버전 초안도 원본처럼 보류함에 들어가면 안 된다.
        repo.saveDraft(PAIR,LocalDate.parse(DAY),staleDraft,AuditStamp.system());
        assertThatThrownBy(()->service.hold(grant,id,request)).isInstanceOf(ApiException.class).extracting("code").isEqualTo("TARGET_CHANGED");
        assertThat(stored).isEmpty();
        assertThat(repo.draft(PAIR,LocalDate.parse(DAY))).isNotEmpty();
    }

    @Test void aResubmittedChildKeepsItsOriginalApplicationLineageRegardlessOfTheRegistrationActor() throws Exception {
        String id=editor.save(grant,"people",null,form("가상 자식"));
        String cycle=UUID.randomUUID().toString(),origin=UUID.randomUUID().toString();
        String detail=vault.sealText(json.writeValueAsString(Map.of("_resubmission",Map.of("originApplicationId",origin,"source",origin))),
                "SMOA:v1:CALLING_SHEET:application:"+cycle+":APPLICATION_DETAIL_ENC");
        when(mapper.applicationSheets(anyMap())).thenReturn(List.of(Map.of("applicationId",cycle,"detail",detail)));
        when(mapper.applicationExists(anyMap())).thenReturn(true);
        var item=service.hold(grant,id,request(id));
        assertThat(item.applicationId()).isEqualTo(origin);
        assertThat(service.sourceForResubmit(grant,item.holdId()).header().applicationId()).isEqualTo(origin);
    }

    @Test void aManualResubmittedChildKeepsTheSamePrivateHoldLedgerSource() throws Exception {
        String id=editor.save(grant,"people",null,form("가상 수기 자식"));
        String cycle=UUID.randomUUID().toString();
        String detail=vault.sealText(json.writeValueAsString(Map.of("_resubmission",Map.of("source","HOLD_HLD1_77"))),
                "SMOA:v1:CALLING_SHEET:application:"+cycle+":APPLICATION_DETAIL_ENC");
        when(mapper.applicationSheets(anyMap())).thenReturn(List.of(Map.of("applicationId",cycle,"detail",detail)));
        var item=service.hold(grant,id,request(id));
        assertThat(item.applicationId()).isNull();
        assertThat(service.sourceForResubmit(grant,item.holdId()).form()).containsEntry("_resubmissionSource","HOLD_HLD1_77");
        assertThat(stored.get(item.holdId())).doesNotContain("HOLD_HLD1_77");
    }

    @Test void applicationReviewPermissionAloneCannotOpenOrLockManualHoldsButCanUseLinkedApplications() {
        var permit=new ActionPermission(true,true,true,true);
        var appOnly=new AccessGrant(grant.account(),"pkg","test",true,false,Map.of("applicationReview",permit),Map.of(),grant.scope());
        String manual=drafts.saveForm(grant,null,form("가상 수기 권한"));
        var held=service.hold(grant,manual,request(manual));
        assertThatThrownBy(()->service.sourceForResubmit(appOnly,held.holdId())).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("RESUBMIT_ACCESS_DENIED");
        assertThatThrownBy(()->service.lockForResubmit(appOnly,held.holdId(),held.revision())).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("RESUBMIT_ACCESS_DENIED");
        String linked=editor.save(grant,"people",null,form("가상 신청 권한"));
        String origin=UUID.randomUUID().toString();
        when(mapper.applications(anyMap())).thenReturn(List.of(origin));
        var application=service.hold(grant,linked,request(linked));
        assertThat(service.sourceForResubmit(appOnly,application.holdId()).header().applicationId()).isEqualTo(origin);
        assertThat(service.lockForResubmit(appOnly,application.holdId(),application.revision()).header().applicationId()).isEqualTo(origin);
    }

    @Test void readAllDoesNotAdvertiseOrRevealAManualHoldOutsideTheDailyWriteScope() {
        String id=drafts.saveForm(grant,null,form("가상 보류 쓰기 범위"));
        var held=service.hold(grant,id,request(id));
        var other=DataScope.org(List.of(new DistrictKey("R1","D2")));
        var mixed=new AccessGrant(grant.account(),"pkg","가상 복수",true,false,grant.permissions(),Map.of(),DataScope.all(),
                Map.of("dailyEvangelism",Map.of(com.smoa.program.ProgramAction.READ,DataScope.all(),com.smoa.program.ProgramAction.WRITE,other)));
        assertThat(service.list(mixed,"R1","D1").items()).singleElement().satisfies(item->assertThat(item.canResubmit()).isFalse());
        assertThatThrownBy(()->service.sourceForResubmit(mixed,held.holdId()))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("RESUBMIT_ACCESS_DENIED");
        assertThatThrownBy(()->service.lockForResubmit(mixed,held.holdId(),held.revision()))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("RESUBMIT_ACCESS_DENIED");
    }

    @Test void linkedHoldRestoreUsesTheWriteScopeOfTheProgramThatGrantsTheAction() {
        String id=editor.save(grant,"people",null,form("가상 신청 복귀 범위"));
        when(mapper.applications(anyMap())).thenReturn(List.of(UUID.randomUUID().toString()));
        var held=service.hold(grant,id,request(id));
        var other=DataScope.org(List.of(new DistrictKey("R1","D2")));
        var permit=new ActionPermission(true,true,true,true);
        for(boolean appAllowed:List.of(false,true)) {
            var mixed=new AccessGrant(grant.account(),"pkg","가상 복수",true,false,
                    Map.of("dailyEvangelism",permit,"applicationReview",permit),Map.of(),DataScope.all(),Map.of(
                        "dailyEvangelism",Map.of(com.smoa.program.ProgramAction.READ,DataScope.all(),com.smoa.program.ProgramAction.WRITE,other),
                        "applicationReview",Map.of(com.smoa.program.ProgramAction.WRITE,appAllowed?DataScope.org(List.of(PAIR)):other)));
            assertThat(service.list(mixed,"R1","D1").items()).singleElement().satisfies(item->assertThat(item.canResubmit()).isEqualTo(appAllowed));
            if(appAllowed) assertThat(service.sourceForResubmit(mixed,held.holdId()).header().personId()).isEqualTo(id);
            else assertThatThrownBy(()->service.sourceForResubmit(mixed,held.holdId()))
                    .isInstanceOf(ApiException.class).extracting("code").isEqualTo("RESUBMIT_ACCESS_DENIED");
        }
    }

    @Test void verifiedLegacySheetsAreSuppressedTogetherWhileSameLastFourOnlyIsRetained() {
        var initial=form("가상 미연결 대상자");initial.put("phone","010-0000-1234");
        String id=editor.save(grant,"people",null,initial);
        var edited=new HashMap<>(initial);edited.put("place","천호역");
        edited.put("revision",editor.read(grant,"people","R1","D1",Long.parseLong(id)).get("revision").toString());
        drafts.saveForm(grant,Long.parseLong(id),edited);
        var request=request(id);var before=editor.read(grant,"people","R1","D1",Long.parseLong(id));
        var deletion=mock(DailyDeletionMapper.class);
        var library=mock(LibraryContext.class);when(library.id()).thenReturn("fixture");
        when(deletion.person(anyMap())).thenReturn(List.of(Map.of("PERSON_ID",Long.parseLong(id),
                "PHONE_ENC",vault.sealText("010-0000-1234","SMOA:v1:PERSON_MSTR:"+id+":PHONE_ENC"))));
        var same=Map.<String,Object>of("SHEET_ID",91L,"PHONE_ENC",vault.sealText("01000001234",com.smoa.callingsheet.CallingSheetAad.phone("SYSTEM",91)));
        var different=Map.<String,Object>of("SHEET_ID",92L,"PHONE_ENC",vault.sealText("01099991234",com.smoa.callingsheet.CallingSheetAad.phone("SYSTEM",92)));
        when(deletion.unlinkedSheets(anyMap())).thenReturn(List.of(same,different));
        var actualCheck=new MyBatisDailyEvangelismRepository(mock(DailyEvangelismMapper.class),library,
                mock(com.smoa.reference.ReferenceRepository.class),mock(com.smoa.module.mapper.RecordsMapper.class),deletion,vault,event -> {});
        var checkedRecords=mock(DailyEvangelismRepository.class,org.mockito.AdditionalAnswers.delegatesTo(repo));
        doAnswer(c->actualCheck.verifiedUnlinkedSheetIds(c.getArgument(0))).when(checkedRecords).verifiedUnlinkedSheetIds(anyLong());
        var checkedService=new DailyHoldService(mapper,checkedRecords,daily,drafts,json,vault,library);
        var held=checkedService.hold(grant,id,request);
        assertThat(held.personId()).isEqualTo(id);
        assertThat(checkedService.sourceForResubmit(grant,held.holdId()).header().sheetIds()).containsExactly("91");
        assertThat(repo.draft(PAIR,LocalDate.parse(DAY))).isEmpty();
        assertThat(editor.read(grant,"people","R1","D1",Long.parseLong(id))).isEqualTo(before);
        var source=checkedService.lockForResubmit(grant,held.holdId(),held.revision());
        checkedService.markResubmitted(source,UUID.randomUUID().toString(),"987","보류함 복귀",AuditStamp.system());
        assertThat(checkedService.sourceForResubmit(grant,held.holdId()).header().sheetIds()).containsExactly("91");
        verify(mapper,times(1)).insert(anyMap());
        verify(deletion,never()).deleteSheets(anyMap());verify(deletion,never()).deletePerson(anyMap());verify(deletion,never()).deleteEvents(anyMap());
    }

    private DailyHoldData.Submit request(String id) {
        String revision=drafts.readForm(grant,DAY,"R1","D1",Long.parseLong(id)).get("revision").toString();
        return new DailyHoldData.Submit(DAY,"R1","D1",revision,"전화로 다시 확인",UUID.randomUUID().toString());
    }
    private static Map<String,String> form(String name) {
        return new HashMap<>(Map.of("date",DAY,"regionCode","R1","districtCode","D1","name",name,"employeeId","101","stageCode","CB","findDate",DAY));
    }
    private static AccessGrant grant() {
        var account=new Account("actor","user","가상 담당자","pkg","hash",true,1);
        var permit=new ActionPermission(true,true,true,true);
        return new AccessGrant(account,"pkg","test",true,false,Map.of("people",permit,"dailyEvangelism",permit),Map.of(),DataScope.org(List.of(PAIR)));
    }
}
