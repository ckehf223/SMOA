package com.smoa.intake;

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
import com.smoa.dailyevangelism.*;
import com.smoa.intake.persistence.*;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.permission.*;
import com.smoa.reference.*;
import com.smoa.intake.ApplicationResubmissionService.*;

class ApplicationResubmissionServiceTest {
    static final String ID="44bf4703-92bc-4b58-891e-264207e40ae7",REQUEST="0258dca8-6930-4936-9319-c540cb07cf10";
    static final DistrictKey DISTRICT=new DistrictKey("R1","D1");
    final ApplicationResubmissionMapper store=mock(ApplicationResubmissionMapper.class);
    final YeobeakIntakeMapper intake=mock(YeobeakIntakeMapper.class);
    final RecordsMapper locks=mock(RecordsMapper.class);
    final YeobeakApplicationService applications=mock(YeobeakApplicationService.class);
    final DailyEvangelismService daily=mock(DailyEvangelismService.class);
    final DailyHoldService holds=mock(DailyHoldService.class);
    final ReferenceRepository reference=mock(ReferenceRepository.class);
    final ObjectMapper json=new ObjectMapper().findAndRegisterModules();
    final Map<String,String> configs=new HashMap<>();
    final Map<Long,Map<String,Object>> people=new HashMap<>();
    final Map<String,Object> original=new HashMap<>();
    final List<Map<String,Object>> inserted=new ArrayList<>();
    ContactVault vault;ApplicationResubmissionService service;LocalDate today;
    AccessGrant grant(boolean write){return new AccessGrant(null,"test","test",true,false,
            Map.of("applicationReview",new ActionPermission(true,true,write,false),"dailyEvangelism",new ActionPermission(true,true,write,false)),Map.of(),DataScope.all());}
    @BeforeEach void setup() throws Exception {
        var env=new MockEnvironment();env.setActiveProfiles("local-memory");
        vault=new ContactVault(new SmoaProperties(null,null,null,null,new SmoaProperties.Contact("")),env);
        var library=mock(LibraryContext.class);when(library.id()).thenReturn("SYSTEM");
        service=new ApplicationResubmissionService(store,intake,locks,applications,daily,holds,reference,vault,json,new MemoryUnitOfWork(),library);
        today=LocalDate.now(ZoneId.of("Asia/Seoul"));
        when(reference.activeDistricts()).thenReturn(Set.of(DISTRICT));
        when(reference.districts()).thenReturn(List.of(new District(DISTRICT,"가상 구역",true)));
        when(daily.lockUnconfirmedDay(any(),any(),any())).thenReturn(true);
        when(intake.members(anyString())).thenReturn(List.of(Map.of("memberId",88L,"name","가상 인도자","assignable","Y",
                "regionCode","R1","districtCode","D1","regionName","가상 지역","districtName","가상 구역","className","1B")));
        original.put("applicationId",ID);original.put("originPersonId",77L);original.put("submittedAt",today.minusYears(1)+"T00:00:00Z");
        original.put("gender","FM");original.put("consentInd","Y");original.put("consentVersion","original-v1");
        original.put("consentedAt",today.minusYears(1)+"T00:00:00Z");original.put("place","천호");original.put("type1","GC");original.put("type2","노방");
        original.put("detail",vault.sealText(json.writeValueAsString(Map.of("name","가상 원신청자","birthDate","21세","residence","가상 거주지",
                "field","원래 학과 응답","occupation","학생","notes","원래 응답 메모")),YeobeakIntakeService.aad(ID,"APPLICATION_DETAIL_ENC")));
        original.put("phone",vault.sealText("010-0000-1111",YeobeakIntakeService.aad(ID,"PHONE_ENC")));
        when(store.application(ID)).thenReturn(original);
        var originalPerson=person(77,"NEW",null);originalPerson.put("qualificationStatus","PENDING");people.put(77L,originalPerson);
        when(store.person(anyLong(),eq("SYSTEM"),anyBoolean())).thenAnswer(c->people.get(c.getArgument(0)));
        when(store.read(eq("SYSTEM"),anyString())).thenAnswer(c->configs.get(c.getArgument(1)));
        when(store.lock(eq("SYSTEM"),anyString())).thenAnswer(c->configs.get(c.getArgument(1)));
        when(store.save(eq("SYSTEM"),anyString(),anyString(),any())).thenAnswer(c->{configs.put(c.getArgument(1),c.getArgument(2));return 1;});
        when(store.insertPerson(anyMap())).thenAnswer(c->{Map<String,Object> row=c.getArgument(0);long id=900L+inserted.size();row.put("personId",id);
            inserted.add(new HashMap<>(row));var p=person(id,"CB",88L);p.put("regionCode","R1");p.put("districtCode","D1");people.put(id,p);return 1;});
        when(store.setPersonPhone(anyMap())).thenReturn(1);when(store.insertSheet(anyMap())).thenReturn(1);when(store.insertFinding(anyMap())).thenReturn(1);
    }
    Map<String,Object> person(long id,String stage,Long employee){var p=new HashMap<String,Object>();p.put("personId",id);p.put("stageCode",stage);p.put("employeeId",employee);p.put("revision","original-"+id);return p;}
    Request request(String revision){return new Request(REQUEST,revision,today.toString(),"R1","D1","88","현재 조건으로 다시 진행");}
    Request request(String id,String revision){return new Request(id,revision,today.toString(),"R1","D1","88","다시 진행");}
    @Test void aNewCyclePreservesOriginalAndConsentAndReencryptsEveryContactForItsActualOwner() throws Exception {
        var view=service.view(grant(true),ID);assertThat(view.canResubmit()).isTrue();
        var result=service.resubmit(grant(true),ID,request(view.revision()));
        assertThat(result.personId()).isEqualTo("900");assertThat(result.applicationId()).isEqualTo(ID);assertThat(result.cycleId()).isNotEqualTo(ID);
        verify(store).insertSheet(argThat(row->row.get("cycleId").equals(result.cycleId())&&row.get("personId").equals(900L)
                &&row.get("age").equals("22")&&row.get("date").equals(today.toString().replace("-",""))
                &&row.get("consentVersion").equals("original-v1")
                &&row.get("consentedAt").equals(LocalDateTime.ofInstant(Instant.parse(original.get("consentedAt").toString()),ZoneOffset.UTC))));
        verify(store).insertFinding(argThat(row->row.get("date").equals(today.toString().replace("-",""))&&row.get("personId").equals(900L)));
        verify(store).setPersonPhone(argThat(row->vault.openText(row.get("personPhoneEnvelope").toString(),"SMOA:v1:PERSON_MSTR:900:PHONE_ENC").equals("010-0000-1111")));
        verify(store).insertSheet(argThat(row->{String text=vault.openText(row.get("applicationDetail").toString(),YeobeakIntakeService.aad(result.cycleId(),"APPLICATION_DETAIL_ENC"));
            return text.contains("원래 학과 응답")&&text.contains("21세")&&text.contains(ID)
                &&vault.openText(row.get("phoneEnvelope").toString(),YeobeakIntakeService.aad(result.cycleId(),"PHONE_ENC")).equals("010-0000-1111");}));
        assertThat(people.get(77L)).containsEntry("stageCode","NEW").containsEntry("qualificationStatus","PENDING");
        verify(intake,never()).insertConsent(anyMap());verify(intake,never()).archiveApplication(anyString());
        String ledger=configs.get("YRS1_"+ID);assertThat(ledger).doesNotContain("가상 원신청자","현재 조건으로","010-0000-1111","원래 학과");
        assertThat(service.view(grant(true),ID).history()).hasSize(1);
    }
    @Test void repeatingAnIdenticalRequestReturnsItsFirstResultButChangingThePayloadCannotReuseTheRequestId(){
        var input=request(service.view(grant(true),ID).revision());var first=service.resubmit(grant(true),ID,input);
        assertThat(service.resubmit(grant(true),ID,input)).isEqualTo(first);verify(store,times(1)).insertPerson(anyMap());
        var changed=new Request(input.requestId(),input.revision(),input.date(),"R1","D1","88","다른 사유");
        assertCode(()->service.resubmit(grant(true),ID,changed),"RESUBMIT_REQUEST_REUSED");
    }
    @Test void assignedProgressedAndLatestActiveApplicationsCanEachStartANewCycleWithoutChangingPriorPeople(){
        people.get(77L).put("stageCode","HA");people.get(77L).put("employeeId",88L);people.get(77L).put("qualificationStatus","ASSIGNED");
        var originalBefore=new HashMap<>(people.get(77L));var applicationBefore=new HashMap<>(original);
        var view=service.view(grant(true),ID);assertThat(view.canResubmit()).isTrue();
        var first=service.resubmit(grant(true),ID,request(view.revision()));
        var firstPerson=people.get(Long.parseLong(first.personId()));firstPerson.put("stageCode","CA");
        var firstBefore=new HashMap<>(firstPerson);var latest=service.view(grant(true),ID);assertThat(latest.canResubmit()).isTrue();
        var second=service.resubmit(grant(true),ID,request(UUID.randomUUID().toString(),latest.revision()));
        assertThat(second.personId()).isNotEqualTo(first.personId());assertThat(second.cycleId()).isNotEqualTo(first.cycleId());
        assertThat(people.get(77L)).isEqualTo(originalBefore);assertThat(firstPerson).isEqualTo(firstBefore);assertThat(original).isEqualTo(applicationBefore);
        verify(store,times(2)).insertPerson(anyMap());verify(store,times(2)).insertSheet(anyMap());verify(store,times(2)).insertFinding(anyMap());
        assertThat(service.view(grant(true),ID).history()).hasSize(2);
    }
    @Test void droppingAfterProgressAndReconnectingRepeatedlyKeepsEveryPreviousDrop(){
        people.get(77L).put("stageCode","HA");people.get(77L).put("employeeId",88L);people.get(77L).put("qualificationStatus","ASSIGNED");
        people.get(77L).put("failDate",today.minusDays(1).toString().replace("-",""));
        var originalBefore=new HashMap<>(people.get(77L));
        var first=service.resubmit(grant(true),ID,request(service.view(grant(true),ID).revision()));
        people.get(Long.parseLong(first.personId())).put("stageCode","CA");
        people.get(Long.parseLong(first.personId())).put("failDate",today.toString().replace("-",""));
        var firstBefore=new HashMap<>(people.get(Long.parseLong(first.personId())));
        var second=service.resubmit(grant(true),ID,request(UUID.randomUUID().toString(),service.view(grant(true),ID).revision()));
        assertThat(second.personId()).isNotEqualTo(first.personId());assertThat(people.get(77L)).isEqualTo(originalBefore);
        assertThat(people.get(Long.parseLong(first.personId()))).isEqualTo(firstBefore);
        assertThat(service.view(grant(true),ID).history()).hasSize(2);
    }
    @Test void cancelledApplicationsCanStillStartANewCycle(){
        people.get(77L).put("qualificationStatus","CANCELLED");var before=new HashMap<>(people.get(77L));
        var view=service.view(grant(true),ID);assertThat(view.canResubmit()).isTrue();
        service.resubmit(grant(true),ID,request(view.revision()));assertThat(people.get(77L)).isEqualTo(before);
    }
    @Test void distinctRequestsUsingTheSameRevisionCannotCreateTwoCycles(){
        String revision=service.view(grant(true),ID).revision();service.resubmit(grant(true),ID,request(revision));
        assertCode(()->service.resubmit(grant(true),ID,request(UUID.randomUUID().toString(),revision)),"RESUBMISSION_CHANGED");
        verify(store,times(1)).insertPerson(anyMap());
    }
    @Test void staleConfirmedUnassignableAndPendingDeletionRequestsStopBeforeAnyInsert(){
        assertCode(()->service.resubmit(grant(true),ID,request("stale")),"RESUBMISSION_CHANGED");
        String revision=service.view(grant(true),ID).revision();when(daily.lockUnconfirmedDay(any(),any(),any())).thenReturn(false);
        assertCode(()->service.resubmit(grant(true),ID,request(revision)),"REPORT_CONFIRMED");
        when(daily.lockUnconfirmedDay(any(),any(),any())).thenReturn(true);when(intake.members(anyString())).thenReturn(List.of());
        assertCode(()->service.resubmit(grant(true),ID,request(revision)),"INVALID_INTRODUCER");
        people.get(77L).put("deletionPending",1);var changed=service.view(grant(true),ID);
        assertCode(()->service.resubmit(grant(true),ID,request(changed.revision())),"APPLICATION_NOT_RESUBMITTABLE");
        verify(store,never()).insertPerson(anyMap());verify(store,never()).insertSheet(anyMap());
    }
    @Test void aHeldManualSourceCreatesANewFindingWithoutClaimingANewConsent(){
        var head=new DailyHoldData.Header("HELD","77",today.toString(),"R1","D1",null,"hold-revision",true,"protected");
        var source=new DailyHoldService.Source("HLD1_77","HLD1_77",head,Map.of("name","가상 수동대상","age","25","phone","010-0000-2222","residence","가상 동네"));
        when(holds.sourceForResubmit(any(),eq("HLD1_77"))).thenReturn(source);when(holds.lockForResubmit(any(),eq("HLD1_77"),eq("hold-revision"))).thenReturn(source);
        var input=request("hold-revision");var result=service.resubmitHold(grant(true),"HLD1_77",input);
        assertThat(result.applicationId()).isNull();assertThat(configs).containsKey("YRS1_HOLD_HLD1_77");
        verify(store).insertSheet(argThat(row->row.get("consentInd").equals("N")&&row.get("consentedAt")==null&&row.get("age").equals("25")));
        verify(holds).markResubmitted(eq(source),eq(result.cycleId()),eq(result.personId()),anyString(),any());
        assertThat(service.resubmitHold(grant(true),"HLD1_77",input)).isEqualTo(result);verify(store,times(1)).insertPerson(anyMap());
        verifyNoInteractions(applications);
    }
    @Test void heldFindingsCannotBeRestoredOrResubmittedIntoAnOlderReport() {
        var previous=today.minusDays(1);
        var head=new DailyHoldData.Header("HELD","77",previous.toString(),"R1","D1",null,"hold-revision",true,"protected");
        var held=new DailyHoldService.Source("HLD1_77","HLD1_77",head,Map.of("name","가상 보류","employeeId","88"));
        when(holds.sourceForResubmit(any(),eq(held.holdId()))).thenReturn(held);
        when(holds.lockForResubmit(any(),eq(held.holdId()),eq(head.revision()))).thenReturn(held);
        var locked=ApiException.conflict("REPORT_BEFORE_LATEST_CONFIRMATION","가상 이전 일보");
        doThrow(locked).when(daily).requireCurrentReport(DISTRICT,previous);
        assertCode(()->service.resubmitHold(grant(true),held.holdId(),new Request(
                REQUEST,head.revision(),previous.toString(),"R1","D1","88","가상 재상신")),"REPORT_BEFORE_LATEST_CONFIRMATION");
        assertCode(()->service.resubmitHold(grant(true),held.holdId(),new Request(
                REQUEST,head.revision(),today.toString(),"R1","D1","88","가상 재상신",
                Map.of("findDate",previous.toString()))),"REPORT_BEFORE_LATEST_CONFIRMATION");
        doThrow(locked).when(daily).requireCurrentReport(DISTRICT,today);
        assertCode(()->service.restoreHold(grant(true),held.holdId(),new Restore(
                REQUEST,head.revision())),"REPORT_BEFORE_LATEST_CONFIRMATION");
        verify(store,never()).insertPerson(anyMap());
        verify(store,never()).insertFinding(anyMap());
        verify(holds,never()).markResubmitted(any(),anyString(),anyString(),anyString(),any());
    }

    @Test void deletedOriginalPersonCanBeResubmittedFromThePreservedApplicationButReadOnlyCannotWrite(){
        assertCode(()->service.resubmit(grant(false),ID,request("unused")),"RESUBMISSION_DENIED");
        people.remove(77L);var view=service.view(grant(true),ID);assertThat(view.canResubmit()).isTrue();
        assertThat(service.resubmit(grant(true),ID,request(view.revision())).applicationId()).isEqualTo(ID);
        verify(intake,never()).insertConsent(anyMap());verify(intake,never()).archiveApplication(anyString());
    }

    @Test void editedTargetFieldsAndSelectedStageReachTheNewPersonSheetAndReportOnly(){
        var before=new HashMap<>(original);var personBefore=new HashMap<>(people.get(77L));
        var view=service.view(grant(true),ID);
        assertThat(view.form()).containsEntry("name","가상 원신청자").containsEntry("phone","010-0000-1111");
        var edits=Map.of("name","수정된 가상 이름","phone","010-0000-2222","stageCode","HA","findDate",today.toString(),
                "age","23","residence","새 거주지","teacher","가상 교사","habADate",today.toString());
        var result=service.resubmit(grant(true),ID,new Request(REQUEST,view.revision(),today.toString(),"R1","D1","88","가상 재상신",edits));
        assertThat(inserted.getFirst()).containsEntry("name","수정된 가상 이름").containsEntry("stageCode","HA")
                .containsEntry("age","23").containsEntry("habADate",today.toString().replace("-",""));
        verify(store).insertFinding(argThat(row->"HA".equals(row.get("stageCode"))));
        verify(store).setPersonPhone(argThat(row->vault.openText(row.get("personPhoneEnvelope").toString(),"SMOA:v1:PERSON_MSTR:"+result.personId()+":PHONE_ENC").equals("010-0000-2222")));
        assertThat(original).isEqualTo(before);assertThat(people.get(77L)).isEqualTo(personBefore);
    }

    @Test void invalidStageAndMilestoneDatesCannotCreateRows(){
        String revision=service.view(grant(true),ID).revision();
        for(var form:List.of(Map.of("stageCode","INVALID"),Map.of("manpikDate",today.plusDays(1).toString()),
                Map.of("findDate",today.toString(),"habADate",today.minusDays(1).toString())))
            assertCode(()->service.resubmit(grant(true),ID,new Request(REQUEST,revision,today.toString(),"R1","D1","88","재상신",form)),"INVALID_RESUBMISSION");
        verify(store,never()).insertPerson(anyMap());
    }

    @Test void anInitialDropAndPeopleOnlyStageAreStoredWithTheirOwnReportEvent(){
        when(store.insertDrop(anyMap())).thenReturn(1);
        String date=today.toString(),dbDate=date.replace("-","");
        var edits=Map.of("stageCode","SC","failDate",date,"dropReason","가상 탈락 사유");
        var result=service.resubmit(grant(true),ID,new Request(REQUEST,service.view(grant(true),ID).revision(),date,"R1","D1","88","재상신",edits));
        assertThat(inserted.getFirst()).containsEntry("stageCode","SC").containsEntry("cardReceivedDate",dbDate).containsEntry("failDate",dbDate);
        verify(store).insertDrop(argThat(row->row.get("personId").toString().equals(result.personId())&&row.get("dropReason").equals("가상 탈락 사유")));
    }
    @Test void allProductionBokStageCodesSetTheSharedMilestoneDate(){
        when(reference.displayCodes("JD01")).thenReturn(Map.of("CB","찾B","BC","복C","BB","복B","BA","복A"));
        for(String stage:List.of("BC","BB","BA")){
            var input=new Request(UUID.randomUUID().toString(),service.view(grant(true),ID).revision(),today.toString(),"R1","D1","88","재상신",Map.of("stageCode",stage));
            service.resubmit(grant(true),ID,input);
            assertThat(inserted.getLast()).containsEntry("stageCode",stage).containsEntry("bokshinDate",today.toString().replace("-",""));
        }
    }

    @Test void districtRestoreUsesTodayAndSavedIntroducerWithoutApplicationReviewPermissionAndIsIdempotent(){
        var day=today.minusDays(1);
        var head=new DailyHoldData.Header("HELD","77",day.toString(),"R1","D1",ID,"restore-v1",true,"protected");
        var held=new DailyHoldService.Source("HLD1_77","HLD1_77",head,Map.of("name","가상 보류","employeeId","88","findDate",day.toString()));
        when(holds.sourceForResubmit(any(),eq(held.holdId()))).thenReturn(held);
        when(holds.lockForResubmit(any(),eq(held.holdId()),eq(head.revision()))).thenReturn(held);
        var districtOnly=new AccessGrant(null,"district","district",true,false,Map.of("dailyEvangelism",new ActionPermission(true,true,true,false)),Map.of(),DataScope.org(List.of(DISTRICT)));
        var input=new Restore(REQUEST,head.revision());var result=service.restoreHold(districtOnly,held.holdId(),input);
        assertThat(result.date()).isEqualTo(today.toString());
        assertThat(inserted.getFirst()).containsEntry("stageCode","CB").containsEntry("findDate",today.toString().replace("-",""))
                .containsEntry("employeeId",88L).containsEntry("name","가상 보류");
        assertThat(service.restoreHold(districtOnly,held.holdId(),input)).isEqualTo(result);verify(store,times(1)).insertPerson(anyMap());
        assertCode(()->service.restoreHold(grant(false),held.holdId(),input),"HOLD_RESTORE_DENIED");
        verifyNoInteractions(applications);
    }
    @Test void manualChildrenKeepTheRootHoldLedgerAcrossSeparateCycles(){
        var head=new DailyHoldData.Header("HELD","77",today.toString(),"R1","D1",null,"first-hold",true,"protected");
        var firstSource=new DailyHoldService.Source("HLD1_77","HLD1_77",head,Map.of("name","가상 대상","age","25"));
        when(holds.sourceForResubmit(any(),eq("HLD1_77"))).thenReturn(firstSource);when(holds.lockForResubmit(any(),eq("HLD1_77"),eq("first-hold"))).thenReturn(firstSource);
        var first=service.resubmitHold(grant(true),"HLD1_77",request("first-hold"));
        var p=people.get(Long.parseLong(first.personId()));p.put("holdState","HELD");p.put("holdDate",today.toString());
        var childHead=new DailyHoldData.Header("HELD",first.personId(),today.toString(),"R1","D1",null,"child-hold",true,"protected");
        var child=new DailyHoldService.Source("HLD1_900","HLD1_900",childHead,Map.of("name","가상 대상","age","25","_resubmissionSource","HOLD_HLD1_77"));
        when(holds.sourceForResubmit(any(),eq("HLD1_900"))).thenReturn(child);when(holds.lockForResubmit(any(),eq("HLD1_900"),eq("child-hold"))).thenReturn(child);
        var second=service.resubmitHold(grant(true),"HLD1_900",request(UUID.randomUUID().toString(),"child-hold"));
        assertThat(second.personId()).isEqualTo("901");
        assertThat(configs).containsKey("YRS1_HOLD_HLD1_77").doesNotContainKey("YRS1_HOLD_HLD1_900");
    }
    @Test void aResubmissionCannotBeBackdatedBeforeTheDropOrHeldSourceDate(){
        people.get(77L).put("failDate",today.toString().replace("-",""));
        var request=new Request(REQUEST,service.view(grant(true),ID).revision(),today.minusDays(1).toString(),"R1","D1","88","재상신");
        assertCode(()->service.resubmit(grant(true),ID,request),"INVALID_RESUBMISSION");
        people.get(77L).remove("failDate");
        var head=new DailyHoldData.Header("HELD","77",today.toString(),"R1","D1",ID,"held-today",true,"protected");
        var held=new DailyHoldService.Source("HLD1_77","HLD1_77",head,Map.of("name","가상 대상"));
        when(holds.sourceForResubmit(any(),eq("HLD1_77"))).thenReturn(held);when(holds.lockForResubmit(any(),eq("HLD1_77"),eq("held-today"))).thenReturn(held);
        var beforeHold=new Request(UUID.randomUUID().toString(),"held-today",today.minusDays(1).toString(),"R1","D1","88","재상신");
        assertCode(()->service.resubmitHold(grant(true),"HLD1_77",beforeHold),"INVALID_RESUBMISSION");
        verify(store,never()).insertPerson(anyMap());verify(store,never()).save(anyString(),anyString(),anyString(),any());
    }
    @Test void aLinkedHoldUsesItsSavedCurrentFieldsAndHoldYearAgeWhilePreservingOriginalAnswersAndConsent() throws Exception {
        original.put("submittedAt",today.minusYears(3)+"T00:00:00Z");
        var answers=json.readValue(vault.openText(original.get("detail").toString(),YeobeakIntakeService.aad(ID,"APPLICATION_DETAIL_ENC")),
                new com.fasterxml.jackson.core.type.TypeReference<LinkedHashMap<String,Object>>(){});
        answers.put("referral","원추천인");answers.put("additionalAnswer","그대로 보관할 추가 응답");
        original.put("detail",vault.sealText(json.writeValueAsString(answers),YeobeakIntakeService.aad(ID,"APPLICATION_DETAIL_ENC")));
        var originalBefore=new HashMap<>(original);var personBefore=new HashMap<>(people.get(77L));
        var held=linkedHold("77",today.minusYears(1));
        when(holds.sourceForResubmit(any(),eq(held.holdId()))).thenReturn(held);
        when(holds.lockForResubmit(any(),eq(held.holdId()),eq(held.header().revision()))).thenReturn(held);
        var result=service.resubmitHold(grant(true),held.holdId(),request(held.header().revision()));
        assertProjected(inserted.getFirst(),"26");
        verify(store).insertSheet(argThat(row->row.get("name").equals("가상 최신 이름")&&row.get("age").equals("26")
                &&row.get("consentVersion").equals("original-v1")&&row.get("referral").equals("원추천인")
                &&vault.openText(row.get("phoneEnvelope").toString(),YeobeakIntakeService.aad(result.cycleId(),"PHONE_ENC")).equals("010-0000-3333")));
        verify(store).setPersonPhone(argThat(row->vault.openText(row.get("personPhoneEnvelope").toString(),"SMOA:v1:PERSON_MSTR:900:PHONE_ENC").equals("010-0000-3333")));
        String archived=vault.openText(inserted.getFirst().get("applicationDetail").toString(),YeobeakIntakeService.aad(result.cycleId(),"APPLICATION_DETAIL_ENC"));
        assertThat(archived).contains("가상 원신청자","원래 학과 응답","그대로 보관할 추가 응답","원추천인","21세");
        assertThat(original).isEqualTo(originalBefore);assertThat(people.get(77L)).isEqualTo(personBefore);
        verify(holds).markResubmitted(eq(held),eq(result.cycleId()),eq(result.personId()),anyString(),any());
    }
    @Test void theApplicationScreenUsesTheLatestHeldChildSnapshotBeforeCreatingAnotherPerson() {
        var first=service.resubmit(grant(true),ID,request(service.view(grant(true),ID).revision()));
        var child=people.get(Long.parseLong(first.personId()));child.put("holdState","HELD");child.put("holdRevision","projected-hold");child.put("holdDate",today.toString());
        var held=linkedHold(first.personId(),today);
        when(holds.lockForResubmit(any(),eq(held.holdId()),eq(held.header().revision()))).thenReturn(held);
        var originalBefore=new HashMap<>(original);var childBefore=new HashMap<>(child);
        var next=service.resubmit(grant(true),ID,request(UUID.randomUUID().toString(),service.view(grant(true),ID).revision()));
        assertThat(next.personId()).isEqualTo("901");
        assertProjected(inserted.getLast(),"25");
        assertThat(original).isEqualTo(originalBefore);assertThat(child).isEqualTo(childBefore);
        verify(holds).lockForResubmit(any(),eq(held.holdId()),eq("projected-hold"));
        verify(holds).markResubmitted(eq(held),eq(next.cycleId()),eq(next.personId()),anyString(),any());
    }
    private DailyHoldService.Source linkedHold(String personId,LocalDate heldDay) {
        var form=Map.ofEntries(Map.entry("name","가상 최신 이름"),Map.entry("age","25"),Map.entry("residence","수정한 거주지"),
                Map.entry("place","천호역"),Map.entry("foundTime","10:30"),Map.entry("type1","수정분류"),Map.entry("type2","온라인"),
                Map.entry("tool","수정도구"),Map.entry("teacher","가상 상담사"),Map.entry("notes","수정 메모"),Map.entry("gender","MM"),Map.entry("phone","010-0000-3333"));
        var head=new DailyHoldData.Header("HELD",personId,heldDay.toString(),"R1","D1",ID,"projected-hold",true,"protected");
        return new DailyHoldService.Source("HLD1_"+personId,"HLD1_"+personId,head,form);
    }
    private static void assertProjected(Map<String,Object> row,String age) {
        assertThat(row).containsEntry("name","가상 최신 이름").containsEntry("age",age).containsEntry("residence","수정한 거주지")
                .containsEntry("foundPlace","천호역").containsEntry("foundTime","1030").containsEntry("type1","수정분류").containsEntry("type2","온라인")
                .containsEntry("tool","수정도구").containsEntry("teacher","가상 상담사").containsEntry("notes","수정 메모").containsEntry("gender","MM");
    }
    static void assertCode(org.assertj.core.api.ThrowableAssert.ThrowingCallable task,String code){assertThatThrownBy(task).isInstanceOfSatisfying(ApiException.class,e->assertThat(e.code()).isEqualTo(code));}
}
