package com.smoa.intake;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.account.memory.MemoryUnitOfWork;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.config.SmoaProperties;
import com.smoa.crypto.ContactVault;
import com.smoa.dailyevangelism.DailyEvangelismService;
import com.smoa.intake.persistence.*;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.permission.*;
import com.smoa.reference.ReferenceRepository;

class ApplicationManagementServiceTest {
    static final String ID="155e52e0-251d-4ebe-a74b-4a0a89f695a4",PROGRAM="yeobeakApplications",VERSION="2026-11-26-v4";
    final ApplicationManagementMapper store=mock(ApplicationManagementMapper.class);
    final YeobeakApplicationService applications=mock(YeobeakApplicationService.class);
    final YeobeakIntakeService intake=mock(YeobeakIntakeService.class);
    final YeobeakIntakeMapper roster=mock(YeobeakIntakeMapper.class);
    final ReferenceRepository reference=mock(ReferenceRepository.class);
    final RecordsMapper locks=mock(RecordsMapper.class);
    final DailyEvangelismService daily=mock(DailyEvangelismService.class);
    final com.smoa.callingsheet.CallingSheetService sheets=mock(com.smoa.callingsheet.CallingSheetService.class);
    final com.smoa.dailyevangelism.PersonDeletionService people=mock(com.smoa.dailyevangelism.PersonDeletionService.class);
    final Map<String,String> configs=new HashMap<>();
    final AtomicReference<String> person=new AtomicReference<>();
    final ObjectMapper json=new ObjectMapper().findAndRegisterModules();
    ApplicationManagementService service;ContactVault vault;
    final Instant submitted=Instant.parse("2026-12-01T01:00:00Z");
    final Map<String,Object> member=Map.of("memberId",8L,"assignable","Y","regionCode","R1","districtCode","D1","name","가상 인도자");
    AccessGrant grant(boolean write,DataScope scope){return new AccessGrant(null,"test","test",true,true,
        Map.of(PROGRAM,new ActionPermission(true,true,write,false)),Map.of(),scope);}
    AccessGrant grant(){return grant(true,DataScope.all());}
    YeobeakIntakeRequest.Answers answers(String name){return new YeobeakIntakeRequest.Answers("커리어",
        new YeobeakIntakeRequest.Plans(List.of("없음"),""),name,"여","01000001234","2000","가상동","군자","학생","가상 분야","가상 일정","다른 추천인","가상 비고");}
    ApplicationManagementService.Create request(boolean consent){return new ApplicationManagementService.Create(ID,submitted,answers("가상 신청자"),consent,VERSION,consent?submitted:null,null,null);}
    ApplicationManagementService.Publish publish(String revision){return new ApplicationManagementService.Publish(revision,"2026-12-02","R1","D1","8","ALL");}
    @BeforeEach void setup(){
        var env=new MockEnvironment();env.setActiveProfiles("local-memory");
        vault=new ContactVault(new SmoaProperties(null,null,null,null,new SmoaProperties.Contact("")),env);
        var library=mock(LibraryContext.class);when(library.id()).thenReturn("SYSTEM");
        service=new ApplicationManagementService(store,applications,intake,roster,reference,locks,daily,vault,json,new MemoryUnitOfWork(),library,sheets,people);
        when(store.read(eq("SYSTEM"),anyString())).thenAnswer(c->configs.get(c.getArgument(1)));
        when(store.save(eq("SYSTEM"),anyString(),anyString(),any())).thenAnswer(c->{configs.put(c.getArgument(1),c.getArgument(2));return 1;});
        when(store.business("SYSTEM",ID)).thenReturn(Map.of("cycleId",ID,"consentInd","Y","personId","77","sheetPerson","77","sheetId",42L,"sheetVersion",3L));
        when(store.archivedPerson(ID)).thenAnswer(c->person.get());
        when(reference.activeDistricts()).thenReturn(Set.of(new DistrictKey("R1","D1")));
        when(roster.members("20261202")).thenReturn(List.of(member));
        when(daily.lockUnconfirmedDay(any(),any(),any())).thenReturn(true);
        when(intake.publishManual(any(),anyString(),anyMap(),any(),any())).thenAnswer(c->{
            YeobeakIntakeRequest body=c.getArgument(0);assertThat(body.answers().phone()).isEqualTo("01000001234");
            assertThat(body.answers().referral()).isEqualTo("다른 추천인");person.set("77");return new YeobeakIntakeService.Accepted(ID,true);
        });
    }
    @Test void fullWriteAndScopeDoNotConferSuperAdminEntryRights(){
        var writer=new AccessGrant(null,"regular","관리자",true,false,grant().permissions(),Map.of(),DataScope.all());
        assertThatThrownBy(()->service.options(writer,PROGRAM,null,null,null)).isInstanceOf(ApiException.class);
        assertThatThrownBy(()->service.create(writer,PROGRAM,request(true))).isInstanceOf(ApiException.class);
        assertThatThrownBy(()->service.publish(writer,PROGRAM,ID,publish("archive:"+ID))).isInstanceOf(ApiException.class);
        verifyNoInteractions(store,locks,roster,intake,people,sheets);
        assertThat(service.state(writer,PROGRAM,ID).canApply()).isFalse();
    }

    @Test void restoresBothSoftDeletionsOnWebsiteReceiptWithoutRecreatingHistory(){
        person.set("77");
        var business=new HashMap<>(store.business("SYSTEM",ID));
        business.put("personDeletion","DELETED");business.put("sheetDeletion","TRASHED");
        when(store.business("SYSTEM",ID)).thenReturn(business);
        when(people.preview(any(),eq("77"))).thenReturn(new com.smoa.dailyevangelism.PersonDeletionService.View(true,"v1",Map.of(),0));
        var old=service.state(grant(),PROGRAM,ID);
        assertThat(old.manual()).isFalse();assertThat(old.canApply()).isTrue();
        assertThatThrownBy(()->service.publish(grant(),PROGRAM,ID,new ApplicationManagementService.Publish(old.revision(),null,null,null,null,"CALLING"))).isInstanceOf(ApiException.class);
        verifyNoInteractions(sheets);
        service.publish(grant(),PROGRAM,ID,new ApplicationManagementService.Publish(old.revision(),null,null,null,null,"ALL"));
        var ordered=inOrder(people,sheets);
        ordered.verify(people).change(any(),eq("77"),argThat(r->"v1".equals(r.revision())),eq(true));
        ordered.verify(sheets).undelete(any(),eq(42L),eq(3L));
        business.put("sheetVersion",4L);
        assertThatThrownBy(()->service.publish(grant(),PROGRAM,ID,publish(old.revision()))).isInstanceOf(ApiException.class);
        verifyNoInteractions(intake,daily,roster);verify(store,never()).addSheet(any());
    }

    @Test void repairsOnlyRequestedSideAndUsesLatestCycle(){
        var business=new HashMap<>(store.business("SYSTEM",ID));
        business.put("cycleId",UUID.randomUUID().toString());business.put("sheetDeletion","TRASHED");
        when(store.business("SYSTEM",ID)).thenReturn(business);
        var old=service.state(grant(),PROGRAM,ID);
        service.publish(grant(),PROGRAM,ID,new ApplicationManagementService.Publish(old.revision(),null,null,null,null,"CALLING"));
        verify(sheets).undelete(any(),eq(42L),eq(3L));
        verifyNoInteractions(people,intake,daily,roster);
    }

    @Test void preventsReactivatingDroppedHeldCancelledOrMismatchedRecords(){
        for(var pair:Map.of("failDate","20261201","holdState","HELD","qualification","PENDING","sheetPerson","99",
                "sheetDeletion","APPROVED","consentInd","N").entrySet()){
            var business=new HashMap<>(Map.<String,Object>of("cycleId",ID,"personId","77","sheetPerson","77","sheetId",1,"consentInd","Y"));
            business.put(pair.getKey(),pair.getValue());
            when(store.business("SYSTEM",ID)).thenReturn(business);
            var state=service.state(grant(),PROGRAM,ID);
            assertThat(state.canApply()).isFalse();
            assertThatThrownBy(()->service.publish(grant(),PROGRAM,ID,publish(state.revision()))).isInstanceOf(ApiException.class);
        }
        verifyNoInteractions(people,sheets,intake,daily);
    }

    @Test void dailyOnlyAddsASheetUsingExistingPersonAndNoExtraFinding(){
        var draft=service.create(grant(),PROGRAM,request(true));
        when(store.business("SYSTEM",ID)).thenReturn(Map.of("cycleId",ID,"personId","77","consentInd","Y"));
        var dailyOnly=service.publish(grant(),PROGRAM,ID,new ApplicationManagementService.Publish(draft.revision(),"2026-12-02","R1","D1","8","DAILY"));
        assertThat(dailyOnly.repair().calling()).isEqualTo("MISSING");
        var detail=mock(YeobeakApplicationService.Detail.class,RETURNS_DEEP_STUBS);
        when(applications.detail(any(),eq(PROGRAM),eq(ID))).thenReturn(detail);
        when(store.addSheet(anyMap())).thenReturn(1);
        clearInvocations(daily,roster,intake);
        service.publish(grant(),PROGRAM,ID,new ApplicationManagementService.Publish(dailyOnly.revision(),null,null,null,null,"ALL"));
        verify(store).addSheet(argThat(v->"77".equals(v.get("personId"))&&ID.equals(v.get("id"))));
        verifyNoInteractions(daily,intake,people,roster);
    }

    @Test void addsDailyToExistingStandaloneSheetOnEditableDayOnly(){
        var draft=service.create(grant(),PROGRAM,request(true));
        when(store.business("SYSTEM",ID)).thenReturn(Map.of("cycleId",ID,"sheetId",42L,"sheetVersion",1L));
        var only=service.publish(grant(),PROGRAM,ID,new ApplicationManagementService.Publish(draft.revision(),"2026-12-02","R1","D1","8","CALLING"));
        assertThat(only.repair().daily()).isEqualTo("MISSING");
        when(daily.lockUnconfirmedDay(any(),any(),any())).thenReturn(false,true);
        assertThatThrownBy(()->service.publish(grant(),PROGRAM,ID,publish(only.revision()))).isInstanceOf(ApiException.class);
        verify(intake,never()).attachDaily(any(),any(),any(),any());
        when(intake.attachDaily(any(),any(),any(),any())).thenReturn(new YeobeakIntakeService.Accepted(ID,true));
        var result=service.publish(grant(),PROGRAM,ID,publish(only.revision()));
        assertThat(result.destination()).isEqualTo("ALL");
        verify(intake).attachDaily(any(),any(),eq(member),eq(LocalDate.parse("2026-12-02")));
        verify(store,never()).addSheet(any());
    }

    @Test void reviewWritersCannotCreateOrPublishEvenByDirectRequest(){
        var writer=new AccessGrant(null,"test","test",true,false,Map.of("applicationReview",new ActionPermission(true,true,true,false)),Map.of(),DataScope.all());
        assertThatThrownBy(()->service.create(writer,"applicationReview",request(true))).isInstanceOf(ApiException.class);
        assertThatThrownBy(()->service.publish(writer,"applicationReview",ID,publish("r"))).isInstanceOf(ApiException.class);
        verifyNoInteractions(store,locks,roster,intake);
    }
    @Test void callingOnlyEvenOnConfirmedDayPreservesTheEncryptedOriginalAndIsIdempotent(){
        var first=service.create(grant(),PROGRAM,request(true));
        when(daily.lockUnconfirmedDay(any(),any(),any())).thenReturn(false);
        var input=new ApplicationManagementService.Publish(first.revision(),"2026-12-02","R1","D1","8","CALLING");
        when(store.business("SYSTEM",ID)).thenReturn(Map.of("cycleId",ID,"sheetId",42L,"sheetVersion",1L));
        var applied=service.publish(grant(),PROGRAM,ID,input);
        assertThat(applied.personId()).isNull();
        assertThat(applied.destination()).isEqualTo("CALLING");
        assertThat(configs.get("YAM1_"+ID)).contains("phoneEnvelope","applicationDetail").doesNotContain("01000001234");
        assertThat(service.publish(grant(),PROGRAM,ID,input)).isEqualTo(applied);
        assertThatThrownBy(()->service.publish(grant(),PROGRAM,ID,publish(first.revision()))).isInstanceOf(ApiException.class);
        verifyNoInteractions(daily);
        verify(intake).publishManual(any(),anyString(),anyMap(),any(),eq(ApplicationManagementService.Destination.CALLING));
    }
    @Test void registrationOnlyStoresAnEncryptedReceiptAndDoesNotCreateAnyBusinessRows()throws Exception{
        var state=service.create(grant(),PROGRAM,request(true));
        assertThat(state.applied()).isFalse();assertThat(state.personId()).isNull();assertThat(state.canApply()).isTrue();
        var raw=configs.get("YAM1_"+ID);assertThat(raw).doesNotContain("01000001234","가상 비고","가상동");
        var record=json.readTree(raw);assertThat(record.path("submittedAt").asText()).isEqualTo("2026-12-01T01:00:00.000000Z");
        assertThat(vault.openText(record.path("phoneEnvelope").asText(),YeobeakIntakeService.aad(ID,"PHONE_ENC"))).isEqualTo("01000001234");
        verifyNoInteractions(intake,daily,roster);
    }
    @Test void registrationRetryUsesTheSameReceiptAndRejectsDifferentContentsUnderTheSameId(){
        var first=service.create(grant(),PROGRAM,request(true));
        assertThat(service.create(grant(),PROGRAM,request(true))).isEqualTo(first);
        var changed=new ApplicationManagementService.Create(ID,submitted,answers("수정된 가상 이름"),true,VERSION,submitted,null,null);
        assertThatThrownBy(()->service.create(grant(),PROGRAM,changed)).isInstanceOf(ApiException.class);
        verify(store,times(1)).save(anyString(),anyString(),anyString(),any());
    }
    @Test void readOnlyAndOutOfScopeRegistrationStopBeforeStorage(){
        assertThatThrownBy(()->service.create(grant(false,DataScope.all()),PROGRAM,request(true))).isInstanceOf(ApiException.class);
        assertThatThrownBy(()->service.create(grant(true,DataScope.org(Set.of(new DistrictKey("R1","D1")))),PROGRAM,request(true))).isInstanceOf(ApiException.class);
        verifyNoInteractions(store,intake,daily,locks);
    }
    @Test void explicitPublishingCreatesTheThreeBusinessRecordsOnlyOnceAndDropsTheDuplicateDraftCiphertext(){
        var initial=service.create(grant(),PROGRAM,request(true));var input=publish(initial.revision());
        var result=service.publish(grant(),PROGRAM,ID,input);
        assertThat(result.applied()).isTrue();assertThat(result.personId()).isEqualTo("77");assertThat(result.canApply()).isTrue();
        assertThat(service.publish(grant(),PROGRAM,ID,input)).isEqualTo(result);
        verify(intake,times(1)).publishManual(any(),anyString(),eq(member),eq(LocalDate.parse("2026-12-02")),eq(ApplicationManagementService.Destination.ALL));
        assertThat(configs.get("YAM1_"+ID)).doesNotContain("phoneEnvelope","applicationDetail");
        assertThat(service.publish(grant(),PROGRAM,ID,publish(result.revision()))).isEqualTo(result);
        verifyNoInteractions(people,sheets);verify(store,never()).addSheet(any());
    }
    @Test void invalidOrMissingDestinationCannotImplicitlyCreateEveryRecord(){
        var first=service.create(grant(),PROGRAM,request(true));
        for(String destination:Arrays.asList(null,"","invalid")){
            var input=new ApplicationManagementService.Publish(first.revision(),"2026-12-02","R1","D1","8",destination);
            assertThatThrownBy(()->service.publish(grant(),PROGRAM,ID,input)).isInstanceOf(ApiException.class);
        }
        verifyNoInteractions(intake,daily);
    }
    @Test void unconfirmedConsentCanBeRegisteredAndDeletedButCannotBePublished(){
        var state=service.create(grant(),PROGRAM,request(false));assertThat(state.canApply()).isFalse();
        assertThatThrownBy(()->service.publish(grant(),PROGRAM,ID,publish(state.revision()))).isInstanceOf(ApiException.class);
        service.delete(grant(),PROGRAM,ID,new ApplicationManagementService.Delete(state.revision()));
        assertThat(configs).containsKey("YAD1_"+ID);assertThat(configs.get("YAM1_"+ID)).doesNotContain("phoneEnvelope","applicationDetail");
        verifyNoInteractions(intake,daily);
    }
    @Test void staleStateConfirmedDayAndInvalidAssigneeCannotPublish(){
        var state=service.create(grant(),PROGRAM,request(true));
        assertThatThrownBy(()->service.publish(grant(),PROGRAM,ID,publish("stale"))).isInstanceOf(ApiException.class);
        when(daily.lockUnconfirmedDay(any(),any(),any())).thenReturn(false);
        assertThatThrownBy(()->service.publish(grant(),PROGRAM,ID,publish(state.revision()))).isInstanceOf(ApiException.class);
        assertThatThrownBy(()->service.publish(grant(),PROGRAM,ID,new ApplicationManagementService.Publish(state.revision(),"2026-12-02","R1","D1","99","ALL"))).isInstanceOf(ApiException.class);
        assertThatThrownBy(()->service.publish(grant(),PROGRAM,ID,new ApplicationManagementService.Publish(state.revision(),"2026-12-02","R2","D2","8","ALL"))).isInstanceOf(ApiException.class);
        assertThat(service.state(grant(),PROGRAM,ID).applied()).isFalse();verifyNoInteractions(intake);
    }
    @Test void businessFailureLeavesTheReceiptUnpublished(){
        var state=service.create(grant(),PROGRAM,request(true));
        doThrow(ApiException.conflict("FAILED","가상 실패")).when(intake).publishManual(any(),anyString(),anyMap(),any(),any());
        assertThatThrownBy(()->service.publish(grant(),PROGRAM,ID,publish(state.revision()))).isInstanceOf(ApiException.class);
        assertThat(service.state(grant(),PROGRAM,ID).applied()).isFalse();
    }
    @Test void deletingAnAppliedReceiptDoesNotDeleteBusinessRecordsAndCannotUseAStaleDraftRevision(){
        var first=service.create(grant(),PROGRAM,request(true));var applied=service.publish(grant(),PROGRAM,ID,publish(first.revision()));
        assertThatThrownBy(()->service.delete(grant(),PROGRAM,ID,new ApplicationManagementService.Delete(first.revision()))).isInstanceOf(ApiException.class);
        clearInvocations(intake,daily,roster);
        service.delete(grant(),PROGRAM,ID,new ApplicationManagementService.Delete(service.state(grant(),PROGRAM,ID).revision()));
        service.delete(grant(),PROGRAM,ID,new ApplicationManagementService.Delete(applied.revision()));
        assertThat(person.get()).isEqualTo("77");verifyNoInteractions(intake,daily,roster);
        assertThatThrownBy(()->service.create(grant(),PROGRAM,request(true))).isInstanceOf(ApiException.class);
    }
    @Test void aHiddenApplicationCannotBePublishedOrDeletedByKnowingItsId(){
        var state=service.create(grant(),PROGRAM,request(true));
        when(applications.detail(any(),eq(PROGRAM),eq(ID))).thenThrow(ApiException.notFound("가상 범위 밖"));
        assertThatThrownBy(()->service.publish(grant(),PROGRAM,ID,publish(state.revision()))).isInstanceOf(ApiException.class);
        assertThatThrownBy(()->service.delete(grant(),PROGRAM,ID,new ApplicationManagementService.Delete(state.revision()))).isInstanceOf(ApiException.class);
        assertThat(configs).doesNotContainKey("YAD1_"+ID);verifyNoInteractions(intake);
    }
}
