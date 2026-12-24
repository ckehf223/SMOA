package com.smoa.intake.qualification;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.account.memory.MemoryUnitOfWork;
import com.smoa.common.ApiException;
import com.smoa.config.*;
import com.smoa.crypto.ContactVault;
import com.smoa.dailyevangelism.DailyEvangelismService;
import com.smoa.dailyevangelism.DailyReportDraftService;
import com.smoa.intake.*;
import com.smoa.intake.persistence.*;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.permission.*;
import com.smoa.reference.ReferenceRepository;
import com.smoa.reference.District;
import com.smoa.intake.qualification.QualificationRules.*;
import com.smoa.intake.qualification.QualificationService.*;

class QualificationServiceTest {
    static final String ID="9c3187bd-60ff-44fb-82dd-d0286a7610bd",KEY="QAPP_"+ID;
    static final DistrictKey DISTRICT=new DistrictKey("R1","D1");
    final QualificationMapper store=mock(QualificationMapper.class);
    final RecordsMapper locks=mock(RecordsMapper.class);
    final YeobeakApplicationService apps=mock(YeobeakApplicationService.class);
    final ReferenceRepository refs=mock(ReferenceRepository.class);
    final DailyEvangelismService daily=mock(DailyEvangelismService.class);
    final DailyReportDraftService drafts=mock(DailyReportDraftService.class);
    final YeobeakIntakeMapper intake=mock(YeobeakIntakeMapper.class);
    final ObjectMapper json=new ObjectMapper().findAndRegisterModules();
    final Map<String,String> values=new HashMap<>();
    QualificationService service;ContactVault vault;
    static AccessGrant grant(boolean write,DataScope scope) {
        return new AccessGrant(null,"test","test",true,false,Map.of("applicationReview",new ActionPermission(true,true,write,false),"settings",new ActionPermission(true,true,write,false)),Map.of(),scope);
    }
    static Facts facts(){return QualificationEngineTest.facts("2000","경영학",QualificationEngineTest.mixed());}
    @BeforeEach void setup() {
        var env=new MockEnvironment();env.setActiveProfiles("local-memory");
        vault=new ContactVault(new SmoaProperties(null,null,null,null,new SmoaProperties.Contact("")),env);
        var lib=mock(LibraryContext.class);when(lib.id()).thenReturn("SYSTEM");
        service=new QualificationService(store,locks,lib,json,vault,new MemoryUnitOfWork(),apps,refs,daily,intake,drafts);
        when(store.read(eq("SYSTEM"),anyString())).thenAnswer(c->values.get(c.getArgument(1)));
        when(store.lock(eq("SYSTEM"),anyString())).thenAnswer(c->values.get(c.getArgument(1)));
        when(store.save(eq("SYSTEM"),anyString(),anyString(),any())).thenAnswer(c->{values.put(c.getArgument(1),c.getArgument(2));return 1;});
        when(apps.detail(any(),eq("applicationReview"),eq(ID))).thenReturn(detail(false,false));
        when(refs.activeDistricts()).thenReturn(Set.of(DISTRICT));
        when(refs.districts()).thenReturn(List.of(new District(DISTRICT,"가상 구역",true)));
        when(store.lockPending(ID)).thenReturn(Map.of("personId",77L,"gender","FM"));
        when(intake.members(anyString())).thenReturn(List.of(Map.of("memberId",88L,"name","가상 인도자","assignable","Y","regionCode","R1","districtCode","D1","regionName","가상 지역","districtName","가상 구역","className","1B")));
        when(daily.lockUnconfirmedDay(any(),any(),any())).thenReturn(true);
        when(store.assignPerson(anyMap())).thenReturn(1);when(store.assignSheet(anyMap())).thenReturn(1);when(store.insertFinding(anyMap())).thenReturn(1);
    }
    static YeobeakApplicationService.Detail detail(boolean assigned,boolean cancelled) {
        var s=new YeobeakApplicationService.Summary(ID,"2026-12-06T15:01:00Z","가상 신청자","1234","여",null,null,null,null,null,assigned,"77",cancelled,null,null,null,false,true);
        return new YeobeakApplicationService.Detail(s,"2000",null,"가상역",null,null,"학생","경영학","월수금 가능",null,null,true,"test",null,ApplicationSource.YEOBAEK);
    }
    ReviewRequest request(String action,String revision,String region){return new ReviewRequest(action,revision,"전화로 일정 확인",LocalDate.now(ZoneId.of("Asia/Seoul")).toString(),region,"D1","88");}
    @Test void readOnlyPermissionCannotMutateAndOrganizationScopeCannotEditGlobalSettings() {
        assertThatThrownBy(()->service.review(grant(false,DataScope.all()),ID,request("ASSIGN","none","R1"))).isInstanceOf(ApiException.class);
        assertThatThrownBy(()->service.saveSettings(grant(true,DataScope.org(Set.of(DISTRICT))),QualificationRules.defaults())).isInstanceOf(ApiException.class);
        verifyNoInteractions(store,apps,locks);
    }
    @Test void dailyOpinionUsesSavedChecksWithoutApplicationAnswersOrHistory() throws Exception {
        var g=grant(false,DataScope.org(Set.of(DISTRICT)));
        when(drafts.qualificationApplicationId(g,"2026-12-07","R1","D1","77")).thenReturn(ID);
        var saved=new Result("X",31,List.of(new Check("AGE","FAIL","나이","한국나이 31세"),
                new Check("TRAVEL","PASS","거주지","가상역 30분"),new Check("FIELD","PASS","참고","오전 가능 010-0000-1234"),
                new Check("PRIVATE","UNKNOWN","기타","비공개 항목")),List.of(),"old",LocalDate.of(2026,12,6));
        service.saveInitial(ID,facts(),new Assessment(true,saved),false);
        service.review(grant(true,DataScope.org(Set.of(DISTRICT))),ID,
                request("ASSIGN",jsonValue(values.get(KEY),Envelope.class).revision(),"R1"));
        values.put(QualificationService.CONFIG,"invalid");
        var result=service.dailyOpinion(g,"2026-12-07","R1","D1","77");
        assertThat(result.decision()).isEqualTo("O");
        assertThat(result.finalDecision()).isEqualTo("O");
        assertThat(result.automaticDecision()).isEqualTo("X");
        assertThat(result.referenceDate()).isEqualTo(LocalDate.of(2026,12,6));
        assertThat(result.koreanAge()).isEqualTo(31);
        assertThat(result.checks()).extracting(DailyCheck::code).containsExactly("AGE","TRAVEL","FIELD");
        assertThat(json.writeValueAsString(result)).contains("한국나이 31세","가상역 30분","오전 가능")
                .doesNotContain("010-0000-1234","비공개 항목","전화로 일정 확인","evidence","history","경영학",ID);
    }

    @Test void onlyTheSelectedReportsStoredAssessmentIsRead() {
        var g=grant(false,DataScope.org(Set.of(DISTRICT)));
        when(drafts.qualificationApplicationId(g,"2026-12-07","R1","D1","77")).thenReturn(ID);
        assertThatThrownBy(()->service.dailyOpinion(g,"2026-12-07","R1","D1","77")).isInstanceOf(ApiException.class);
        service.saveInitial(ID,facts(),service.assess(facts(),LocalDate.of(2026,12,7)),true);
        var result=service.dailyOpinion(g,"2026-12-07","R1","D1","77");
        assertThat(result.finalDecision()).isNull();
        assertThat(result.decision()).isEqualTo(result.automaticDecision());
        assertThat(result.checks()).extracting(DailyCheck::code).contains("AGE","TRAVEL","FIELD");
        verifyNoInteractions(apps);
    }

    @Test void manualOverrideLinksPersonSheetAndOneNewFindingWithTheSelectedDate() {
        var g=grant(true,DataScope.org(Set.of(DISTRICT)));
        var v=service.review(g,ID,request("ASSIGN","none","R1"));
        assertThat(v.status()).isEqualTo("ASSIGNED");assertThat(v.finalDecision()).isEqualTo("O");
        verify(daily).lockUnconfirmedDay(eq(g),eq(DISTRICT),any());
        verify(daily).refreshConfirmed(eq(g),eq(DISTRICT),any());
        var order=inOrder(store);order.verify(store).lock("SYSTEM",KEY);order.verify(store).lockPending(ID);
        order.verify(store).assignPerson(argThat(row->row.get("personId").equals(77L)&&row.get("employeeId").equals(88L)&&row.get("className").equals("1B")&&row.get("age").equals("27")));
        order.verify(store).assignSheet(argThat(row->row.get("age").equals("27")));order.verify(store).insertFinding(anyMap());order.verify(store).save(eq("SYSTEM"),eq(KEY),anyString(),any());
        assertThat(values.get(KEY)).doesNotContain("전화로 일정 확인","경영학","가상역");
        var envelope=jsonValue(values.get(KEY),Envelope.class);
        assertThat(vault.openText(envelope.detail(),"SMOA:v1:APPLICATION_QUALIFICATION:"+ID)).contains("전화로 일정 확인");
    }
    @Test void closedDayAndAnOutOfScopeDistrictCannotChangeBusinessRows() {
        when(daily.lockUnconfirmedDay(any(),any(),any())).thenReturn(false);
        var g=grant(true,DataScope.org(Set.of(DISTRICT)));
        assertThatThrownBy(()->service.review(g,ID,request("ASSIGN","none","R1"))).isInstanceOfSatisfying(ApiException.class,e->assertThat(e.code()).isEqualTo("REPORT_CONFIRMED"));
        assertThatThrownBy(()->service.review(g,ID,request("ASSIGN","none","R2"))).isInstanceOfSatisfying(ApiException.class,e->assertThat(e.status().value()).isEqualTo(403));
        verify(store,never()).assignPerson(anyMap());verify(store,never()).save(anyString(),anyString(),anyString(),any());
    }
    @Test void employeeMustBeAssignableInTheSelectedDistrictAndWritesMustAllSucceed() {
        var g=grant(true,DataScope.all());when(intake.members(anyString())).thenReturn(List.of());
        assertThatThrownBy(()->service.review(g,ID,request("ASSIGN","none","R1"))).isInstanceOfSatisfying(ApiException.class,e->assertThat(e.code()).isEqualTo("INVALID_INTRODUCER"));
        verify(store,never()).assignPerson(anyMap());
    }
    @Test void conflictingRevisionAndMissingReasonStopBeforeAssignment() {
        var g=grant(true,DataScope.all());
        assertThatThrownBy(()->service.review(g,ID,request("ASSIGN","stale","R1"))).isInstanceOfSatisfying(ApiException.class,e->assertThat(e.code()).isEqualTo("QUALIFICATION_CHANGED"));
        assertThatThrownBy(()->service.review(g,ID,new ReviewRequest("ASSIGN","none"," ",null,null,null,null))).isInstanceOfSatisfying(ApiException.class,e->assertThat(e.code()).isEqualTo("REVIEW_REASON_REQUIRED"));
        verify(store,never()).assignPerson(anyMap());
    }
    @Test void cancellationAndRestoreRetainOriginalEvidenceAndDoNotWriteBusinessRows() {
        var g=grant(true,DataScope.all());
        var cancelled=service.review(g,ID,request("CANCEL","none","R1"));
        assertThat(cancelled.status()).isEqualTo("CANCELLED");assertThat(cancelled.finalDecision()).isEqualTo("X");
        var restored=service.review(g,ID,request("RESTORE",cancelled.revision(),"R1"));
        assertThat(restored.status()).isEqualTo("PENDING");assertThat(restored.finalDecision()).isNull();
        assertThat(restored.history()).extracting(Event::action).containsExactly("CANCEL","RESTORE");
        verify(store,never()).assignPerson(anyMap());verify(store,never()).assignSheet(anyMap());verify(store,never()).insertFinding(anyMap());
    }
    @Test void aResubmittedOriginalHasAReadOnlyWorkflowOverlayAndCannotBeAssignedRestoredOrReevaluated() {
        var g=grant(true,DataScope.all());values.put("YRS1_"+ID,"{\"latestPersonId\":\"901\"}");
        assertThat(service.view(g,"applicationReview",ID).status()).isEqualTo("RESUBMITTED");
        assertThatThrownBy(()->service.evaluate(g,ID,new EvaluateRequest(facts(),"none","확인")))
                .isInstanceOfSatisfying(ApiException.class,e->assertThat(e.code()).isEqualTo("APPLICATION_RESUBMITTED"));
        for(String action:List.of("ASSIGN","CANCEL","RESTORE"))assertThatThrownBy(()->service.review(g,ID,request(action,"none","R1")))
                .isInstanceOfSatisfying(ApiException.class,e->assertThat(e.code()).isEqualTo("APPLICATION_RESUBMITTED"));
        verify(store,never()).save(anyString(),anyString(),anyString(),any());verify(store,never()).assignPerson(anyMap());
    }
    @Test void assignedAndPreviouslyDeletedApplicationsCannotBeReclassified() {
        var g=grant(true,DataScope.all());
        for(var d:List.of(detail(true,false),detail(false,true))) {
            when(apps.detail(g,"applicationReview",ID)).thenReturn(d);
            assertThatThrownBy(()->service.evaluate(g,ID,new EvaluateRequest(facts(),"none","확인"))).isInstanceOf(ApiException.class);
            assertThatThrownBy(()->service.review(g,ID,request("ASSIGN","none","R1"))).isInstanceOf(ApiException.class);
            assertThatThrownBy(()->service.review(g,ID,request("RESTORE","none","R1"))).isInstanceOf(ApiException.class);
        }
        verify(store,never()).save(anyString(),anyString(),anyString(),any());
    }
    @Test void districtPlacementNeedsNoIntroducerAndKeepsBusinessRowsUntouchedThenApprovalRegistersOneFinding() throws Exception {
        var g=grant(true,DataScope.org(Set.of(DISTRICT)));
        var placed=service.review(g,ID,new ReviewRequest("HOLD","none","구역 지정 후 검토",LocalDate.now(ZoneId.of("Asia/Seoul")).toString(),"R1","D1",null));
        assertThat(placed.status()).isEqualTo("PENDING");assertThat(placed.finalDecision()).isNull();
        var envelope=jsonValue(values.get(KEY),Envelope.class);
        assertThat(envelope.regionCode()).isEqualTo("R1");assertThat(envelope.districtCode()).isEqualTo("D1");
        assertThat(values.get(KEY)).doesNotContain("구역 지정 후 검토");
        verify(store,never()).assignPerson(anyMap());verify(store,never()).insertFinding(anyMap());verifyNoInteractions(daily);
        var evaluated=service.evaluate(g,ID,new EvaluateRequest(facts(),placed.revision(),"확인한 응답"));
        assertThat(jsonValue(values.get(KEY),Envelope.class).districtCode()).isEqualTo("D1");
        var approved=service.review(g,ID,request("ASSIGN",evaluated.revision(),"R1"));
        assertThat(approved.status()).isEqualTo("ASSIGNED");assertThat(jsonValue(values.get(KEY),Envelope.class).districtCode()).isNull();
        verify(store,times(1)).insertFinding(anyMap());
    }
    @Test void districtPlacementChecksWritePermissionDestinationAndRevision() {
        var allowed=grant(true,DataScope.org(Set.of(DISTRICT)));
        assertThatThrownBy(()->service.review(grant(false,DataScope.all()),ID,request("HOLD","none","R1"))).isInstanceOf(ApiException.class);
        assertThatThrownBy(()->service.review(allowed,ID,request("HOLD","none","R2"))).isInstanceOfSatisfying(ApiException.class,e->assertThat(e.status().value()).isEqualTo(403));
        assertThatThrownBy(()->service.review(allowed,ID,request("HOLD","stale","R1"))).isInstanceOfSatisfying(ApiException.class,e->assertThat(e.code()).isEqualTo("QUALIFICATION_CHANGED"));
        verify(store,never()).save(anyString(),anyString(),anyString(),any());verify(store,never()).assignPerson(anyMap());
    }
    @Test void cancelledDistrictWaitCanBeRestoredWithoutLosingItsDestination() {
        var g=grant(true,DataScope.all());
        var placed=service.review(g,ID,request("HOLD","none","R1"));
        var cancelled=service.review(g,ID,request("CANCEL",placed.revision(),"R1"));
        var restored=service.review(g,ID,request("RESTORE",cancelled.revision(),"R1"));
        assertThat(restored.status()).isEqualTo("PENDING");
        assertThat(jsonValue(values.get(KEY),Envelope.class).districtCode()).isEqualTo("D1");
        verify(store,never()).insertFinding(anyMap());
    }
    @Test void mappedAutomaticFailureStoresOnlyRoutingMetadataOutsideEncryption() {
        var assessment=new Assessment(true,new Result("X",40,List.of(),List.of(),"test",LocalDate.of(2026,12,7)));
        service.saveInitial(ID,facts(),assessment,false,new PendingDistrict("R1","D1","88","2026-12-07"));
        var envelope=jsonValue(values.get(KEY),Envelope.class);
        assertThat(envelope.status()).isEqualTo("PENDING");assertThat(envelope.automaticDecision()).isEqualTo("X");
        assertThat(envelope.regionCode()).isEqualTo("R1");assertThat(envelope.districtCode()).isEqualTo("D1");
        assertThat(values.get(KEY)).doesNotContain("employeeId","birthAnswer","availability");
        verify(store,never()).assignPerson(anyMap());verify(store,never()).insertFinding(anyMap());
    }
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource({"O,true","X,true","REVIEW,true","REVIEW,false"})
    void autoAssignmentPreservesItsAdvisoryDecisionWithoutAnAutomaticManualOverride(String decision,boolean enabled) {
        var result=new Result(decision,40,List.of(),List.of(),"test",LocalDate.of(2026,12,7));
        var assessment=new Assessment(enabled,result);
        service.saveInitial(ID,facts(),assessment,true,new PendingDistrict("R1","D1","88","2026-12-07"));
        var envelope=jsonValue(values.get(KEY),Envelope.class);
        assertThat(envelope.status()).isEqualTo("ASSIGNED");assertThat(envelope.automaticDecision()).isEqualTo(decision);
        assertThat(envelope.finalDecision()).isNull();assertThat(envelope.regionCode()).isNull();assertThat(envelope.districtCode()).isNull();
        var stored=jsonValue(vault.openText(envelope.detail(),"SMOA:v1:APPLICATION_QUALIFICATION:"+ID),Stored.class);
        assertThat(stored.automatic()).isEqualTo(result);assertThat(stored.finalDecision()).isNull();assertThat(stored.pendingDistrict()).isNull();
        assertThat(stored.history()).singleElement().satisfies(e->{assertThat(e.action()).isEqualTo("AUTO_ASSIGN");assertThat(e.reason()).contains("추천인","참고용");});
        verify(store,never()).assignPerson(anyMap());verify(store,never()).insertFinding(anyMap());
    }
    private void restoreRules(boolean enabled) throws Exception {
        var d=QualificationRules.defaults();
        var r=new QualificationRules(enabled,d.ages(),45,90,d.blockedStudentFields(),d.blockedJobs(),List.of(),List.of(),
                List.of(QualificationEngineTest.route("near","가상역",30,LocalDate.now(ZoneId.of("Asia/Seoul")))),"current-two-factor");
        values.put(QualificationService.CONFIG,json.writeValueAsString(r));
    }
    private Stored cancelledSnapshot(String birth,String residence) throws Exception {
        var evidence=new Facts(birth,"학생","의예과","원래 일정 응답",residence,Map.of(),null);
        var oldResult=new Result("X",null,List.of(new Check("FIELD","FAIL","전공 제외","의예과")),List.of(),"old-field-policy",LocalDate.of(2026,12,7));
        var stored=new Stored("CANCELLED",oldResult,evidence,"X",List.of(new Event("2026-12-07T00:00:00Z","test","CANCEL","기존 취소 사유")));
        values.put(KEY,json.writeValueAsString(new Envelope("CANCELLED","X","X","cancelled-revision",vault.sealText(json.writeValueAsString(stored),"SMOA:v1:APPLICATION_QUALIFICATION:"+ID))));
        return stored;
    }
    private void noRestoreAssignment(){
        verify(store,never()).lockPending(anyString());verify(store,never()).assignPerson(anyMap());
        verify(store,never()).assignSheet(anyMap());verify(store,never()).insertFinding(anyMap());verifyNoInteractions(daily);
    }
    @Test void restoreReassessesOldFieldFailureWithCurrentAgeAndTravelAndPreservesEvidenceAndHistory() throws Exception {
        restoreRules(true);var before=cancelledSnapshot("2008","가상역");var g=grant(true,DataScope.all());String untouched=values.get(KEY);
        assertThat(service.view(g,"applicationReview",ID).automatic()).isEqualTo(before.automatic());assertThat(values.get(KEY)).isEqualTo(untouched);
        var restored=service.review(g,ID,request("RESTORE","cancelled-revision","R1"));
        assertThat(restored.status()).isEqualTo("PENDING");assertThat(restored.finalDecision()).isNull();
        assertThat(restored.automatic().decision()).isEqualTo("O");assertThat(restored.automatic().koreanAge()).isEqualTo(19);
        assertThat(restored.automatic().referenceDate()).isEqualTo(LocalDate.of(2026,12,7));
        assertThat(restored.automatic().checks()).anySatisfy(c->{assertThat(c.code()).isEqualTo("FIELD");assertThat(c.verdict()).isEqualTo("FAIL");});
        assertThat(restored.evidence()).isEqualTo(before.evidence());assertThat(restored.history().subList(0,before.history().size())).isEqualTo(before.history());
        assertThat(restored.history().getLast().action()).isEqualTo("RESTORE");
        var envelope=jsonValue(values.get(KEY),Envelope.class);assertThat(envelope.automaticDecision()).isEqualTo("O");assertThat(envelope.finalDecision()).isNull();
        noRestoreAssignment();
    }
    @Test void restoreStillRejectsAgeAndKeepsUnresolvedResidenceInReview() throws Exception {
        restoreRules(true);var g=grant(true,DataScope.all());
        for(var row:List.of(List.of("1990","가상역","X"),List.of("2008","불명역","REVIEW"))){
            cancelledSnapshot(row.get(0),row.get(1));var restored=service.review(g,ID,request("RESTORE","cancelled-revision","R1"));
            assertThat(restored.status()).isEqualTo("PENDING");assertThat(restored.automatic().decision()).isEqualTo(row.get(2));assertThat(restored.finalDecision()).isNull();
        }
        noRestoreAssignment();
    }
    @Test void restoreRemainsReviewWhenAutomaticRulesAreDisabledOrUnavailable() throws Exception {
        var g=grant(true,DataScope.all());
        for(String mode:List.of("disabled","unavailable")){
            restoreRules(false);cancelledSnapshot("2008","가상역");if(mode.equals("unavailable"))values.put(QualificationService.CONFIG,"broken");
            var restored=service.review(g,ID,request("RESTORE","cancelled-revision","R1"));
            assertThat(restored.status()).isEqualTo("PENDING");assertThat(restored.automatic().decision()).isEqualTo("REVIEW");assertThat(restored.finalDecision()).isNull();
            assertThat(restored.automatic().checks()).extracting(Check::code).containsExactly(mode.equals("disabled")?"DISABLED":"CONFIG");
            if(mode.equals("unavailable"))assertThat(restored.travelProfiles()).isEmpty();
        }
        noRestoreAssignment();
    }
    @Test void disabledOrCorruptRulesKeepApplicationsInReview() throws Exception {
        var d=QualificationRules.defaults();
        var disabled=new QualificationRules(false,d.ages(),45,90,d.blockedStudentFields(),d.blockedJobs(),List.of(),List.of(),List.of(),d.revision());
        values.put(QualificationService.CONFIG,json.writeValueAsString(disabled));
        assertThat(service.assess(facts(),QualificationEngineTest.DAY).result().decision()).isEqualTo("REVIEW");
        values.put(QualificationService.CONFIG,"broken");
        assertThat(service.assess(facts(),QualificationEngineTest.DAY).result().decision()).isEqualTo("REVIEW");
    }
    @Test void reevaluationStoresEncryptedFactsWithAnOptimisticRevisionAndDoesNotAssign() {
        var g=grant(true,DataScope.all());
        var v=service.evaluate(g,ID,new EvaluateRequest(facts(),"none","수요일 저녁 가능 확인"));
        assertThat(v.status()).isEqualTo("PENDING");assertThat(v.automatic().decision()).isEqualTo("REVIEW");
        assertThat(v.automatic().referenceDate()).isEqualTo(LocalDate.of(2026,12,7));
        var read=service.view(g,"applicationReview",ID);assertThat(read.evidence()).isEqualTo(facts());assertThat(read.revision()).isEqualTo(v.revision());
        assertThatThrownBy(()->service.evaluate(g,ID,new EvaluateRequest(facts(),"none","재시도"))).isInstanceOf(ApiException.class);
        verify(store,never()).assignPerson(anyMap());
    }
    @Test void settingsValidateMapOriginsAndRejectLostUpdates() {
        var g=grant(true,DataScope.all());var d=QualificationRules.defaults();
        var saved=service.saveSettings(g,d);assertThat(saved.rules().revision()).isNotEqualTo(d.revision());
        assertThatThrownBy(()->service.saveSettings(g,d)).isInstanceOfSatisfying(ApiException.class,e->assertThat(e.code()).isEqualTo("QUALIFICATION_CHANGED"));
        var p=new TravelProfile("bad","위조 근거",List.of("가상역"),List.of(new TravelSample("MON_AM",30)),"https://naver.com.evil.invalid/",LocalDate.now(ZoneId.of("Asia/Seoul")));
        var invalid=new QualificationRules(true,d.ages(),45,90,d.blockedStudentFields(),d.blockedJobs(),List.of(),List.of(),List.of(p),saved.rules().revision());
        assertThatThrownBy(()->service.saveSettings(g,invalid)).isInstanceOf(ApiException.class);
    }
    @Test void completePublicBaselineCanBeSavedAndReadAlongsideTheExistingCriteria() throws Exception {
        var d=QualificationRules.defaults();
        var input=new QualificationRules(d.enabled(),d.ages(),45,90,d.blockedStudentFields(),d.blockedJobs(),List.of(),List.of(),TravelBaselineTest.profiles(),d.revision());
        var saved=service.saveSettings(grant(true,DataScope.all()),input);
        assertThat(saved.rules().travelProfiles()).hasSize(1899);
        assertThat(saved.rules().fieldProfiles()).hasSize(QualificationRules.defaults().fieldProfiles().size());
        assertThat(service.rules()).isEqualTo(saved.rules());
    }
    @Test void pendingReadShowsCurrentThreeFactorPreviewWithoutChangingStoredHistoryOrAssignments() throws Exception {
        var g=grant(true,DataScope.all());var d=QualificationRules.defaults();
        var rules=new QualificationRules(true,d.ages(),45,90,d.blockedStudentFields(),d.blockedJobs(),List.of(),List.of(),
                List.of(QualificationEngineTest.route("near","가상역",30,LocalDate.now(ZoneId.of("Asia/Seoul")))),"new-rules");
        values.put(QualificationService.CONFIG,json.writeValueAsString(rules));
        var previous=new Result("REVIEW",27,List.of(new Check("MON","UNKNOWN","월요일 참여·이동","시간 미확인")),List.of(),"old-rules",LocalDate.of(2026,12,7));
        service.saveInitial(ID,facts(),new Assessment(true,previous),false);String original=values.get(KEY);clearInvocations(store);
        var view=service.view(g,"applicationReview",ID);
        assertThat(view.automatic()).isEqualTo(previous);assertThat(view.currentAssessment().decision()).isEqualTo("O");
        assertThat(view.currentAssessment().checks()).extracting(Check::code).containsExactly("AGE","FIELD","TRAVEL");
        assertThat(values.get(KEY)).isEqualTo(original);verify(store,never()).save(anyString(),anyString(),anyString(),any());
        verify(store,never()).assignPerson(anyMap());verify(store,never()).insertFinding(anyMap());
    }
    private static YeobeakApplicationService.Detail withReferral(String referral){
        var d=detail(false,false);return new YeobeakApplicationService.Detail(d.summary(),d.originalBirthDate(),d.age(),d.residence(),d.directing(),d.plans(),d.occupation(),d.field(),d.availability(),referral,d.notes(),d.consented(),d.consentVersion(),d.consentedAt(),d.source());
    }
    @Test void uniqueReferralDefaultsUseSelectedDayRosterAndAreReadOnly() {
        var g=grant(true,DataScope.org(Set.of(DISTRICT)));when(apps.detail(g,"applicationReview",ID)).thenReturn(withReferral("가상 인도자"));
        var options=service.options(g,null,null,"2026-12-07",ID);
        assertThat(options.recommended()).isNotNull();assertThat(options.recommended().regionCode()).isEqualTo("R1");
        assertThat(options.recommended().districtCode()).isEqualTo("D1");assertThat(options.recommended().employeeId()).isEqualTo("88");
        assertThat(options.employees()).extracting(EmployeeOption::id).containsExactly("88");
        verify(intake).members("20261207");verifyNoInteractions(store,daily,locks);
    }
    @Test void ambiguousInactiveMissingAndOutOfScopeReferralsNeverChooseAnIntroducer() {
        var g=grant(true,DataScope.org(Set.of(DISTRICT)));when(apps.detail(g,"applicationReview",ID)).thenReturn(withReferral("가상 인도자"));
        Map<String,Object> valid=Map.of("memberId",88L,"name","가상 인도자","assignable","Y","regionCode","R1","districtCode","D1");
        var duplicate=new HashMap<String,Object>(valid);duplicate.put("memberId",89L);
        var inactive=new HashMap<String,Object>(valid);inactive.put("assignable","N");
        var outside=new HashMap<String,Object>(valid);outside.put("districtCode","D2");
        for(var roster:List.<List<Map<String,Object>>>of(List.of(valid,duplicate),List.of(inactive),List.of(outside),List.of())){
            when(intake.members("20261207")).thenReturn(roster);var options=service.options(g,null,null,"2026-12-07",ID);
            assertThat(options.recommended()).isNull();assertThat(options.employees()).isEmpty();assertThat(options.recommendationMessage()).isNotBlank();
        }
        verifyNoInteractions(store,daily,locks);
    }
    @Test void recommendationDoesNotOverrideAnExplicitlySelectedOtherPermittedDistrict() {
        var other=new DistrictKey("R1","D2");var g=grant(true,DataScope.all());when(refs.activeDistricts()).thenReturn(Set.of(DISTRICT,other));
        when(apps.detail(g,"applicationReview",ID)).thenReturn(withReferral("가상 인도자"));
        when(intake.members("20261207")).thenReturn(List.of(
            Map.of("memberId",88L,"name","가상 인도자","assignable","Y","regionCode","R1","districtCode","D1"),
            Map.of("memberId",99L,"name","다른 인도자","assignable","Y","regionCode","R1","districtCode","D2")));
        var options=service.options(g,"R1","D2","2026-12-07",ID);
        assertThat(options.recommended().employeeId()).isEqualTo("88");assertThat(options.employees()).extracting(EmployeeOption::id).containsExactly("99");
        verifyNoInteractions(store,daily,locks);
    }
    @Test void referralLookupRequiresWriteAndApplicationReadScope() {
        assertThatThrownBy(()->service.options(grant(false,DataScope.all()),null,null,"2026-12-07",ID)).isInstanceOf(ApiException.class);
        var g=grant(true,DataScope.org(Set.of(DISTRICT)));when(apps.detail(g,"applicationReview",ID)).thenThrow(ApiException.forbidden("OUT_OF_SCOPE","범위 밖"));
        assertThatThrownBy(()->service.options(g,null,null,"2026-12-07",ID)).isInstanceOf(ApiException.class);
        verifyNoInteractions(store,daily,locks);
    }
    <T>T jsonValue(String value,Class<T> type){try{return json.readValue(value,type);}catch(Exception e){throw new AssertionError(e);}}
}
