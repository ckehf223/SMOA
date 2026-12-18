package com.smoa.intake;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.mock.env.MockEnvironment;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.account.memory.MemoryUnitOfWork;
import com.smoa.common.ApiException;
import com.smoa.config.SmoaProperties;
import com.smoa.crypto.ContactVault;
import com.smoa.dailyevangelism.DailyEvangelismService;
import com.smoa.intake.persistence.YeobeakIntakeMapper;
import com.smoa.permission.DistrictKey;

class YeobeakIntakeServiceTest {
    static final String ID = "9c3187bd-60ff-44fb-82dd-d0286a7610bd";
    static final String VERSION = "2026-11-26-v4";
    static final String PHONE = "01000001234";
    static final Instant TIME = Instant.parse("2026-11-29T02:00:01.123Z");

    private final YeobeakIntakeMapper mapper = mock(YeobeakIntakeMapper.class);
    private final DailyEvangelismService daily = mock(DailyEvangelismService.class);
    private final AtomicReference<Map<String, Object>> stored = new AtomicReference<>();
    private ContactVault vault;
    private YeobeakIntakeService service;

    @BeforeEach
    void configure() {
        MockEnvironment environment = new MockEnvironment();
        environment.setActiveProfiles("local-memory");
        vault = new ContactVault(new SmoaProperties(null, null, null, null, new SmoaProperties.Contact("")), environment);
        service = new YeobeakIntakeService(mapper, new MemoryUnitOfWork(), vault, new ObjectMapper(), daily);
        when(daily.lockUnconfirmedDay(any(),any())).thenReturn(true);
    }

    private void allowWrites() {
        when(mapper.findConsentDocument(VERSION)).thenReturn(4L);
        when(mapper.insertSheet(anyMap())).thenReturn(1);
        when(mapper.insertPerson(anyMap())).thenAnswer(call -> {
            Map<String, Object> row = call.getArgument(0);
            row.put("personId", 77L);
            return 1;
        });
        when(mapper.linkPerson(anyMap())).thenReturn(1);
        when(mapper.insertFinding(anyMap())).thenReturn(1);
        when(mapper.insertConsent(anyMap())).thenAnswer(call -> {
            stored.set(call.getArgument(0));
            return 1;
        });
        when(mapper.archiveApplication(ID)).thenReturn(1);
    }

    @Test void manualPublishingUsesTheChosenIntroducerAndDateInsteadOfReferralAutoRouting()throws Exception{
        allowWrites();
        var employee=Map.<String,Object>of("memberId",88L,"name","직접 선택한 인도자","assignable","Y","regionCode","R1","districtCode","D1");
        service.publishManual(request(VERSION),"127.0.0.1",employee,LocalDate.of(2026,12,2),ApplicationManagementService.Destination.ALL);
        var row=stored.get();assertThat(row.get("autoAssigned")).isEqualTo(true);assertThat(row.get("employeeId")).isEqualTo(88L);
        assertThat(row.get("findDate")).isEqualTo("20261202");
        assertThat(vault.openText(row.get("applicationDetail").toString(),YeobeakIntakeService.aad(ID,"APPLICATION_DETAIL_ENC"))).contains("MANUAL_APPLICATION");
        verify(mapper).insertFinding(anyMap());verify(mapper,never()).members(anyString());
    }

    @Test void onlyAuthorizedStandAloneReceiptCanLinkNewDailyFindingToExistingSheet(){
        allowWrites();when(mapper.archiveDailyApplication(anyMap())).thenReturn(1);when(mapper.attachPersonPhone(anyMap())).thenReturn(1);
        var employee=Map.<String,Object>of("memberId",88L,"assignable","Y","regionCode","R1","districtCode","D1");
        var date=LocalDate.of(2026,12,2);
        assertThatThrownBy(()->service.attachDaily(request(VERSION),"127.0.0.1",employee,date)).isInstanceOf(ApiException.class);
        when(mapper.callingOnly(ID)).thenReturn(true);when(mapper.findApplication(ID)).thenReturn(ID);
        service.attachDaily(request(VERSION),"127.0.0.1",employee,date);
        verify(mapper,never()).insertSheet(anyMap());verify(mapper).linkPerson(anyMap());
        verify(mapper).insertFinding(anyMap());verify(mapper).archiveDailyApplication(anyMap());
        verify(mapper).attachPersonPhone(anyMap());verify(mapper).insertConsent(anyMap());
    }

    @Test void sheetAloneNeverCreatesAPersonOrFinding(){
        allowWrites();
        var employee=Map.<String,Object>of("memberId",88L,"assignable","Y","regionCode","R1","districtCode","D1");
        service.publishManual(request(VERSION),"127.0.0.1",employee,LocalDate.of(2026,12,2),ApplicationManagementService.Destination.CALLING);
        verify(mapper).insertSheet(anyMap());verify(mapper,never()).insertFinding(anyMap());
        verify(mapper,never()).insertPerson(anyMap());verify(mapper,never()).insertConsent(anyMap());
        verify(mapper,never()).archiveApplication(anyString());
    }
    @Test void dailyAndPersonArchiveWithEncryptedPhoneWithoutASheet(){
        allowWrites();when(mapper.archiveDailyApplication(anyMap())).thenReturn(1);when(mapper.attachPersonPhone(anyMap())).thenReturn(1);
        var employee=Map.<String,Object>of("memberId",88L,"assignable","Y","regionCode","R1","districtCode","D1");
        service.publishManual(request(VERSION),"127.0.0.1",employee,LocalDate.of(2026,12,2),ApplicationManagementService.Destination.DAILY);
        verify(mapper,never()).insertSheet(anyMap());verify(mapper,never()).linkPerson(anyMap());
        verify(mapper).insertFinding(anyMap());verify(mapper).archiveDailyApplication(anyMap());
        assertThat(vault.openText(stored.get().get("personPhoneEnvelope").toString(),"SMOA:v1:PERSON_MSTR:77:PHONE_ENC")).isEqualTo(PHONE);
    }
    @Test void aDeletedReceiptCannotBeRecreatedByAWebsiteRetry(){
        when(mapper.findDeletedApplication(ID)).thenReturn(ID);
        assertThat(service.accept(request(VERSION),"127.0.0.1").created()).isFalse();
        verify(mapper,never()).insertPerson(anyMap());verify(mapper,never()).insertSheet(anyMap());
    }

    @Test
    void canonicalizesReferralButKeepsAnIncompleteRosterEntryPending() throws Exception {
        allowWrites();
        String referral=request(VERSION).answers().referral();
        when(mapper.members("20261129")).thenReturn(List.of(Map.of("memberId",88L,"name",referral+"D")));
        service.accept(request(VERSION),"127.0.0.1");
        Map<String,Object> row=stored.get();
        assertThat(row.get("referral")).isEqualTo(referral+"D");
        var detail=new ObjectMapper().readTree(vault.openForVerification((String)row.get("applicationDetail"),
                List.of(YeobeakIntakeService.aad(ID,"APPLICATION_DETAIL_ENC"))));
        assertThat(detail.path("referral").asText()).isEqualTo(referral+"D");
        assertThat(detail.path("referralOriginal").asText()).isEqualTo(referral);
        assertThat(row).doesNotContainKeys("emplId","orgCode","findDate");
        verifyNoInteractions(daily);
        verify(mapper,never()).insertFinding(anyMap());
    }

    @Test
    void uniqueReferralCreatesOneDistrictFindingAndTheSameLinkedCallingPerson() throws Exception {
        allowWrites();
        String original=request(VERSION).answers().referral();
        when(mapper.members("20261129")).thenReturn(List.of(member(original+"D","Y")));
        assertThat(service.accept(request(VERSION),"127.0.0.1").created()).isTrue();
        var row=stored.get();
        assertThat(row).containsEntry("autoAssigned",true).containsEntry("personId",77L)
                .containsEntry("employeeId",88L).containsEntry("employeeName",original+"D")
                .containsEntry("regionCode","R1").containsEntry("districtCode","D3")
                .containsEntry("className","B2").containsEntry("findDate","20261129")
                .containsEntry("foundTime","1100").containsEntry("type1","GC")
                .containsEntry("type2","노방").containsEntry("tool","여백");
        verify(daily).lockUnconfirmedDay(new DistrictKey("R1","D3"),LocalDate.parse("2026-11-29"));
        var sequence=inOrder(mapper);
        sequence.verify(mapper).insertSheet(row);
        sequence.verify(mapper).insertPerson(row);
        sequence.verify(mapper).linkPerson(row);
        sequence.verify(mapper).insertFinding(row);
        sequence.verify(mapper).insertConsent(row);
        sequence.verify(mapper).archiveApplication(ID);
        var detail=new ObjectMapper().readTree(vault.openText((String)row.get("applicationDetail"),
                YeobeakIntakeService.aad(ID,"APPLICATION_DETAIL_ENC")));
        assertThat(detail.path("referralOriginal").asText()).isEqualTo(original);
    }

    @ParameterizedTest
    @CsvSource({
            "2026-11-28T15:00:00Z, 20261129, 0000",
            "2026-12-03T13:12:24Z, 20261203, 2212",
            "2026-12-04T02:09:38.008Z, 20261204, 1109",
            "2026-12-04T14:59:59Z, 20261204, 2359",
            "2026-12-31T15:05:09Z, 20270101, 0005"
    })
    void findingUsesTheKoreanApplicationDayTimeAndItsEffectiveRoster(String instant, String date, String timeOfDay) {
        allowWrites();
        var original=request(VERSION);
        var time=Instant.parse(instant);
        when(mapper.members(date)).thenReturn(List.of(member(original.answers().referral(),"Y")));
        var input=new YeobeakIntakeRequest(ID,time,new YeobeakIntakeRequest.Consent(VERSION,time),original.answers());
        service.accept(input,"");
        assertThat(stored.get()).containsEntry("findDate",date).containsEntry("foundTime",timeOfDay)
                .containsEntry("type1","GC").containsEntry("type2","노방").containsEntry("tool","여백")
                .containsEntry("appliedAt",LocalDateTime.ofInstant(time,java.time.ZoneOffset.UTC));
        verify(mapper).members(date);
    }

    @Test
    void confirmedDayStillAcceptsTheApplicationAsPendingWithoutChangingTheReport() {
        allowWrites();
        when(mapper.members("20261129")).thenReturn(List.of(member(request(VERSION).answers().referral(),"Y")));
        when(daily.lockUnconfirmedDay(any(),any())).thenReturn(false);
        assertThat(service.accept(request(VERSION),"").created()).isTrue();
        assertThat(stored.get()).containsEntry("autoAssigned",false)
                .containsEntry("foundTime","1100").containsEntry("type1","GC")
                .containsEntry("type2","노방").containsEntry("tool","여백")
                .doesNotContainKeys("employeeId","regionCode","districtCode","findDate");
        verify(mapper,never()).insertFinding(anyMap());
        verify(mapper).insertConsent(anyMap());
    }

    @Test
    void disabledOrMissingDistrictAndInvalidEmployeeStayPending() {
        allowWrites();
        var disabled=member(request(VERSION).answers().referral(),"N");
        var missing=new java.util.HashMap<>(member(request(VERSION).answers().referral(),"Y"));
        missing.remove("districtCode");
        var invalid=new java.util.HashMap<>(member(request(VERSION).answers().referral(),"Y"));
        invalid.put("memberId",0L);
        for (var candidate:List.of(disabled,missing,invalid)) {
            when(mapper.members("20261129")).thenReturn(List.of(candidate));
            assertThat(service.accept(request(VERSION),"").created()).isTrue();
            assertThat(stored.get()).containsEntry("autoAssigned",false).doesNotContainKeys("employeeId","findDate");
        }
        verifyNoInteractions(daily);
        verify(mapper,never()).insertFinding(anyMap());
    }

    @Test
    void exactNameWinsOverTheSuffixAliasButDuplicateExactNamesAreNotAssigned() {
        allowWrites();
        String referral=request(VERSION).answers().referral();
        var exact=member(referral,"Y");
        when(mapper.members("20261129")).thenReturn(List.of(exact,member(referral+"D","Y")));
        service.accept(request(VERSION),"");
        assertThat(stored.get()).containsEntry("employeeName",referral).containsEntry("autoAssigned",true);
        when(mapper.members("20261129")).thenReturn(List.of(exact,exact));
        service.accept(request(VERSION),"");
        assertThat(stored.get()).containsEntry("autoAssigned",false).doesNotContainKeys("employeeId","findDate");
    }

    @Test
    void failedFindingSaveStopsBeforeConsentAndArchive() {
        allowWrites();
        when(mapper.members("20261129")).thenReturn(List.of(member(request(VERSION).answers().referral(),"Y")));
        when(mapper.insertFinding(anyMap())).thenReturn(0);
        assertThatThrownBy(()->service.accept(request(VERSION),"")).isInstanceOfSatisfying(ApiException.class,
                error->assertThat(error.code()).isEqualTo("APPLICATION_SAVE_FAILED"));
        verify(mapper,never()).insertConsent(anyMap());
        verify(mapper,never()).archiveApplication(ID);
    }

    @ParameterizedTest
    @CsvSource({"O,true", "X,true", "REVIEW,true", "O,false", "X,false", "REVIEW,false"})
    void qualificationIsAdvisoryAndUniqueReferralAssignmentArchivesItsAssessment(String decision,boolean enabled) {
        allowWrites();
        var q=mock(com.smoa.intake.qualification.QualificationService.class);
        var result=new com.smoa.intake.qualification.QualificationRules.Result(decision,27,List.of(),List.of(),"test",LocalDate.of(2026,11,29));
        var assessment=new com.smoa.intake.qualification.QualificationService.Assessment(enabled,result);
        when(q.assess(any(),any())).thenReturn(assessment);
        service=new YeobeakIntakeService(mapper,new MemoryUnitOfWork(),vault,new ObjectMapper(),daily,q);
        when(mapper.members("20261129")).thenReturn(List.of(member(request(VERSION).answers().referral(),"Y")));
        service.accept(request(VERSION),"");
        assertThat(stored.get()).containsEntry("autoAssigned",true).containsEntry("personAge","27").containsEntry("callingAge","27")
                .containsEntry("employeeId",88L).containsEntry("findDate","20261129");
        verify(mapper).insertFinding(anyMap());
        verify(daily).lockUnconfirmedDay(new DistrictKey("R1","D3"),LocalDate.of(2026,11,29));
        verify(q).lockWrites();
        verify(q).saveInitial(eqId(),any(),org.mockito.ArgumentMatchers.eq(assessment),org.mockito.ArgumentMatchers.eq(true));
    }
    @Test
    void unavailableQualificationSettingsDoNotBlockAUniqueReferralAssignment() {
        allowWrites();var q=mock(com.smoa.intake.qualification.QualificationService.class);
        var assessment=new com.smoa.intake.qualification.QualificationService.Assessment(true,
                new com.smoa.intake.qualification.QualificationRules.Result("REVIEW",null,List.of(),List.of(),"unavailable",LocalDate.of(2026,11,29)));
        when(q.assess(any(),any())).thenReturn(assessment);
        service=new YeobeakIntakeService(mapper,new MemoryUnitOfWork(),vault,new ObjectMapper(),daily,q);
        when(mapper.members("20261129")).thenReturn(List.of(member(request(VERSION).answers().referral(),"Y")));
        service.accept(request(VERSION),"");
        assertThat(stored.get()).containsEntry("autoAssigned",true).containsEntry("personAge","27");
        verify(mapper).insertFinding(anyMap());verify(q).saveInitial(eqId(),any(),org.mockito.ArgumentMatchers.eq(assessment),org.mockito.ArgumentMatchers.eq(true));
    }
    @Test
    void aConfirmedDayStillKeepsTheMatchedReferralPendingWhenQualificationFails() {
        allowWrites();var q=mock(com.smoa.intake.qualification.QualificationService.class);
        var assessment=new com.smoa.intake.qualification.QualificationService.Assessment(true,
                new com.smoa.intake.qualification.QualificationRules.Result("X",40,List.of(),List.of(),"test",LocalDate.of(2026,11,29)));
        when(q.assess(any(),any())).thenReturn(assessment);
        service=new YeobeakIntakeService(mapper,new MemoryUnitOfWork(),vault,new ObjectMapper(),daily,q);
        when(mapper.members("20261129")).thenReturn(List.of(member(request(VERSION).answers().referral(),"Y")));
        when(daily.lockUnconfirmedDay(any(),any())).thenReturn(false);
        service.accept(request(VERSION),"");
        assertThat(stored.get()).containsEntry("autoAssigned",false).doesNotContainKeys("employeeId","findDate");
        verify(mapper,never()).insertFinding(anyMap());
        verify(q).saveInitial(eqId(),any(),org.mockito.ArgumentMatchers.eq(assessment),org.mockito.ArgumentMatchers.eq(false),
                org.mockito.ArgumentMatchers.argThat(p->p.regionCode().equals("R1")&&p.districtCode().equals("D3")&&p.employeeId().equals("88")&&p.date().equals("2026-11-29")));
    }
    @ParameterizedTest
    @CsvSource({"의예과,FAIL","개발자,UNKNOWN","알수없는분야,UNKNOWN"})
    void advisoryFieldOpinionsDoNotBlockAnAgeAndTravelQualifiedReferralAssignment(String field,String expectedOpinion) throws Exception {
        allowWrites();var q=mock(com.smoa.intake.qualification.QualificationService.class);
        var defaults=com.smoa.intake.qualification.QualificationRules.defaults();var day=LocalDate.of(2026,11,29);
        var travel=new com.smoa.intake.qualification.QualificationRules.TravelProfile("test","가상 출발 역",List.of("테스트동"),
                List.of(new com.smoa.intake.qualification.QualificationRules.TravelSample("MON_AM",30)),"https://map.naver.com/",day);
        var rules=new com.smoa.intake.qualification.QualificationRules(true,defaults.ages(),45,90,defaults.blockedStudentFields(),defaults.blockedJobs(),List.of(),List.of(),List.of(travel),"age-travel-only");
        when(q.assess(any(),any())).thenAnswer(call->{
            var facts=(com.smoa.intake.qualification.QualificationRules.Facts)call.getArgument(0);
            return new com.smoa.intake.qualification.QualificationService.Assessment(true,
                    com.smoa.intake.qualification.QualificationEngine.evaluate(rules,facts,day));
        });
        service=new YeobeakIntakeService(mapper,new MemoryUnitOfWork(),vault,new ObjectMapper(),daily,q);
        var json=new ObjectMapper().findAndRegisterModules();var tree=json.valueToTree(request(VERSION));
        ((com.fasterxml.jackson.databind.node.ObjectNode)tree.get("answers")).put("field",field);
        when(mapper.members("20261129")).thenReturn(List.of(member(request(VERSION).answers().referral(),"Y")));
        assertThat(service.accept(json.treeToValue(tree,YeobeakIntakeRequest.class),"").created()).isTrue();
        assertThat(stored.get()).containsEntry("autoAssigned",true).containsEntry("employeeId",88L);
        verify(mapper).insertFinding(anyMap());
        verify(q).saveInitial(eqId(),any(),org.mockito.ArgumentMatchers.argThat(a->a.result().decision().equals("O")
                &&a.result().checks().stream().anyMatch(c->c.code().equals("FIELD")&&c.verdict().equals(expectedOpinion))),org.mockito.ArgumentMatchers.eq(true));
    }
    @Test void intakeDoesNotRequirePersonalAvailabilityForThreeFactorQualification() throws Exception {
        allowWrites();var json=new ObjectMapper().findAndRegisterModules();
        var tree=json.valueToTree(request(VERSION));((com.fasterxml.jackson.databind.node.ObjectNode)tree.get("answers")).putNull("availability");
        var input=json.treeToValue(tree,YeobeakIntakeRequest.class);
        assertThat(service.accept(input,"").created()).isTrue();
    }

    @ParameterizedTest
    @CsvSource({"O,true", "X,true", "REVIEW,true", "REVIEW,false"})
    void unresolvedOrAmbiguousReferralStaysInTheReviewQueueRegardlessOfQualification(String decision,boolean enabled) {
        allowWrites();var q=mock(com.smoa.intake.qualification.QualificationService.class);
        var assessment=new com.smoa.intake.qualification.QualificationService.Assessment(enabled,
            new com.smoa.intake.qualification.QualificationRules.Result(decision,27,List.of(),List.of(),"test",LocalDate.of(2026,11,29)));
        when(q.assess(any(),any())).thenReturn(assessment);
        service=new YeobeakIntakeService(mapper,new MemoryUnitOfWork(),vault,new ObjectMapper(),daily,q);
        String referral=request(VERSION).answers().referral();
        var candidates=List.of(List.<Map<String,Object>>of(),List.of(member(referral,"Y"),member(referral,"Y")),
                List.of(member(referral+"A","Y"),member(referral+"D","Y")));
        for(var matches:candidates){
            when(mapper.members("20261129")).thenReturn(matches);service.accept(request(VERSION),"");
            assertThat(stored.get()).containsEntry("autoAssigned",false).doesNotContainKeys("employeeId","findDate");
        }
        verify(q,org.mockito.Mockito.times(3)).saveInitial(eqId(),any(),org.mockito.ArgumentMatchers.eq(assessment),org.mockito.ArgumentMatchers.eq(false));
        verifyNoInteractions(daily);verify(mapper,never()).insertFinding(anyMap());
    }

    private static String eqId(){return org.mockito.ArgumentMatchers.eq(ID);}
    private static Map<String,Object> member(String name,String assignable) {
        return Map.of("memberId",88L,"name",name,"regionCode","R1","districtCode","D3","className","B2",
                "regionName","가상 지역","districtName","가상 구역","assignable",assignable);
    }

    @Test
    void ambiguousReferralKeepsTheOriginalName() {
        allowWrites();
        String referral=request(VERSION).answers().referral();
        when(mapper.members("20261129")).thenReturn(List.of(Map.of("memberId",88L,"name",referral+"D"),
                Map.of("memberId",89L,"name",referral+"A")));
        service.accept(request(VERSION),"127.0.0.1");
        assertThat(stored.get().get("referral")).isEqualTo(referral);
        assertThat(stored.get()).containsEntry("autoAssigned",false).doesNotContainKeys("employeeId","findDate");
        verifyNoInteractions(daily);
    }

    @Test
    void savesMasterCurrentSheetConsentAndArchiveAndSealsApplicantDetails() throws Exception {
        allowWrites();
        assertThat(service.accept(request(VERSION), "127.0.0.1")).isEqualTo(new YeobeakIntakeService.Accepted(ID, true));

        var sequence = inOrder(mapper);
        sequence.verify(mapper).insertSheet(anyMap());
        sequence.verify(mapper).insertPerson(anyMap());
        sequence.verify(mapper).linkPerson(anyMap());
        sequence.verify(mapper).insertConsent(anyMap());
        sequence.verify(mapper).archiveApplication(ID);
        Map<String, Object> row = stored.get();
        assertThat(row).containsEntry("personId", 77L).containsEntry("documentId", 4L)
                .containsEntry("gender", "FM").containsEntry("birthDate", "20000101").containsEntry("phoneLast4", "1234")
                .containsEntry("callingAge", "27").containsEntry("personAge", "27")
                .containsEntry("consentedAt", LocalDateTime.parse("2026-11-29T02:00:01.123"))
                .containsEntry("notes", "별도 연락처 ***-****-4321")
                .doesNotContainKeys("phone", "emplId", "findDate", "orgCode");
        assertThat(vault.openForVerification((String) row.get("phoneEnvelope"), List.of(
                YeobeakIntakeService.aad(ID, "PHONE_ENC")))).isEqualTo(PHONE);
        var answers = request(VERSION).answers();
        var json = new ObjectMapper();
        var detail = json.readTree(vault.openForVerification((String) row.get("applicationDetail"), List.of(
                YeobeakIntakeService.aad(ID, "APPLICATION_DETAIL_ENC"))));
        assertThat(detail.size()).isEqualTo(11);
        assertThat(detail.path("source").path("brandCode").asText()).isEqualTo("YEOBAEK");
        assertThat(detail.path("source").path("formCode").asText()).isEqualTo("EXPERIENCE");
        assertThat(detail.path("source").path("formVersion").asInt()).isEqualTo(1);
        assertThat(detail.path("name").asText()).isEqualTo(answers.name());
        assertThat(detail.path("birthDate").asText()).isEqualTo(answers.birthDate());
        assertThat(detail.path("residence").asText()).isEqualTo(answers.residence());
        assertThat(detail.path("directing").asText()).isEqualTo(answers.directing());
        assertThat(detail.path("plans")).isEqualTo(json.valueToTree(answers.plans()));
        assertThat(detail.path("occupation").asText()).isEqualTo(answers.occupation());
        assertThat(detail.path("field").asText()).isEqualTo(answers.field());
        assertThat(detail.path("availability").asText()).isEqualTo(answers.availability());
        assertThat(detail.path("referral").asText()).isEqualTo(answers.referral());
        assertThat(detail.path("notes").asText()).isEqualTo(answers.notes());
    }

    @ParameterizedTest
    @CsvSource(value = {
        "07.08.12, 20070812, 20, 20",
        "070812, 20070812, 20, 20",
        "2006-01-01, 20060101, 21, 21",
        "2003.05.08, 20030508, 24, 24",
        "06/08/09, 20060809, 21, 21",
        "02.05.26, 20020526, 25, 25",
        "00, NULL, 27, 27",
        "02년생, NULL, 25, 25",
        "04.02, NULL, 23, 23",
        "04.02., NULL, 23, 23",
        "2004.02, NULL, 23, 23",
        "07.12.12, 20071212, 20, 20",
        "2007, NULL, 20, 20",
        "2007년생, NULL, 20, 20",
        "만 24세, NULL, NULL, NULL",
        "24, NULL, 24, 24",
        "21살, NULL, 21, 21",
        "21세, NULL, 21, 21",
        "26.12.12, NULL, NULL, NULL",
        "1999.02.29, NULL, NULL, NULL",
        "입력하지 않음, NULL, NULL, NULL"
    }, nullValues = "NULL")
    void storesAComputedAgeWithoutInventingMissingBirthDateParts(String answer, String birthDate, String personAge,
            String callingAge) {
        allowWrites();
        assertThat(service.accept(request(answer, PHONE, List.of("없음")), "").created()).isTrue();
        assertThat(stored.get()).containsEntry("birthDate", birthDate).containsEntry("personAge", personAge)
                .containsEntry("callingAge", callingAge);
    }

    @Test
    void usesKoreanCalendarDayWhenCalculatingTheAgeOnTheApplicantsBirthday() {
        var age = YeobeakAge.parse("07.08.12", Instant.parse("2026-08-11T15:00:01Z"));
        assertThat(age.displayAge()).isEqualTo("20세");
    }

    @ParameterizedTest
    @CsvSource(value = {
        "' 2000년 1월 2일 ', ' +８２ (10) 0000.１２３４ ', 20000102, 1234",
        "20000102, 010-0000-1234, 20000102, 1234",
        "04.02, 010-0000-1234, NULL, 1234",
        "01/02/2000, 다른 전화 사용, NULL, NULL",
        "1999-02-29, 000, NULL, NULL",
        "2099.12.31, 010-0000-1234 내선 101, NULL, NULL"
    }, nullValues = "NULL")
    void acceptsFreeFormatAnswersAndOnlyDerivesUnambiguousValues(String birthDate, String phone,
            String canonicalBirthDate, String phoneLast4) throws Exception {
        allowWrites();
        assertThat(service.accept(request(birthDate, phone, List.of("없음")), "").created()).isTrue();
        var row = stored.get();
        assertThat(row.get("birthDate")).isEqualTo(canonicalBirthDate);
        assertThat(row.get("phoneLast4")).isEqualTo(phoneLast4);
        assertThat(vault.openText((String) row.get("phoneEnvelope"), YeobeakIntakeService.aad(ID, "PHONE_ENC")))
                .isEqualTo(phone);
        var detail = new ObjectMapper().readTree(vault.openText((String) row.get("applicationDetail"),
                YeobeakIntakeService.aad(ID, "APPLICATION_DETAIL_ENC")));
        assertThat(detail.path("birthDate").asText()).isEqualTo(birthDate);
        assertThat(detail.path("plans").path("selected").get(0).asText()).isEqualTo("없음");
    }

    @Test
    void freeFormatFieldsStillRequireNonblankAnswersAndNoneCannotBeCombined() {
        var none = List.of("없음");
        for (var invalid : List.of(request(" ", "010", none), request("2000", " ", none),
                request("x".repeat(65), "010", none), request("2000", "x".repeat(65), none),
                request("2000", "010", List.of("없음", "여행")))) {
            assertThatThrownBy(() -> service.accept(invalid, "")).isInstanceOfSatisfying(ApiException.class,
                    error -> assertThat(error.code()).isEqualTo("INVALID_APPLICATION"));
        }
        verifyNoInteractions(mapper);
    }

    @Test
    void sameApplicationIdDoesNotWriteAgain() {
        when(mapper.findApplication(ID)).thenReturn(ID);
        when(mapper.findArchivedApplication(ID)).thenReturn(ID);
        assertThat(service.accept(request(VERSION), "127.0.0.1").created()).isFalse();
        verify(mapper, never()).insertPerson(anyMap());
        verify(mapper, never()).insertSheet(anyMap());
        verify(mapper, never()).insertConsent(anyMap());
        verify(mapper, never()).archiveApplication(ID);
        verify(mapper, never()).insertFinding(anyMap());
        verifyNoInteractions(daily);
    }

    @Test
    void replayAfterDailyDeletionKeepsOriginalReceiptWithoutRecreatingTheSheet() {
        when(mapper.findArchivedApplication(ID)).thenReturn(ID);
        assertThat(service.accept(request(VERSION), "127.0.0.1")).isEqualTo(new YeobeakIntakeService.Accepted(ID, false));
        verify(mapper, never()).insertSheet(anyMap());
        verify(mapper, never()).insertPerson(anyMap());
        verify(mapper, never()).insertFinding(anyMap());
        verify(mapper, never()).insertConsent(anyMap());
        verify(mapper, never()).archiveApplication(ID);
        verifyNoInteractions(daily);
    }

    @Test
    void fillsOlderArchiveFromTheOriginalReceiptOnReplay() {
        when(mapper.findApplication(ID)).thenReturn(ID);
        when(mapper.archiveApplication(ID)).thenReturn(1);
        assertThat(service.accept(request(VERSION), "127.0.0.1").created()).isFalse();
        verify(mapper).archiveApplication(ID);
        verify(mapper, never()).insertSheet(anyMap());
        verify(mapper, never()).insertPerson(anyMap());
        verify(mapper, never()).insertConsent(anyMap());
    }

    @Test
    void rejectsReplayIfTheArchiveSourceCannotBeVerified() {
        when(mapper.findApplication(ID)).thenReturn(ID);
        assertThatThrownBy(() -> service.accept(request(VERSION), "127.0.0.1"))
                .isInstanceOfSatisfying(ApiException.class, error -> assertThat(error.code()).isEqualTo("APPLICATION_SAVE_FAILED"));
        verify(mapper, never()).insertSheet(anyMap());
    }

    @Test
    void competingInitialSaveReturnsTheExistingCommittedApplication() {
        when(mapper.findArchivedApplication(ID)).thenReturn(null, ID);
        when(mapper.findConsentDocument(VERSION)).thenReturn(4L);
        when(mapper.insertSheet(anyMap())).thenThrow(new DuplicateKeyException("test duplicate"));
        assertThat(service.accept(request(VERSION), "127.0.0.1").created()).isFalse();
        verify(mapper).insertSheet(anyMap());
        verify(mapper, never()).insertPerson(anyMap());
    }

    @Test
    void unrelatedUniqueConstraintViolationIsNotReportedAsADuplicateSubmission() {
        when(mapper.findConsentDocument(VERSION)).thenReturn(4L);
        var failure = new DuplicateKeyException("test duplicate");
        when(mapper.insertSheet(anyMap())).thenThrow(failure);
        assertThatThrownBy(() -> service.accept(request(VERSION), "127.0.0.1")).isSameAs(failure);
        verify(mapper, never()).insertPerson(anyMap());
    }

    @Test
    void competingLegacyReplayReturnsTheArchivedOriginalApplication() {
        when(mapper.findApplication(ID)).thenReturn(ID);
        when(mapper.findArchivedApplication(ID)).thenReturn(null, ID);
        when(mapper.archiveApplication(ID)).thenThrow(new DuplicateKeyException("test duplicate archive"));

        assertThat(service.accept(request(VERSION), "127.0.0.1")).isEqualTo(new YeobeakIntakeService.Accepted(ID, false));

        verify(mapper).archiveApplication(ID);
        verify(mapper, never()).insertSheet(anyMap());
        verify(mapper, never()).insertPerson(anyMap());
        verify(mapper, never()).insertConsent(anyMap());
    }

    @Test
    void bulkBackfillUsesTheSameGuardedSourceAsOnlineArchive() throws Exception {
        var configuration = new Configuration();
        String mapperResource = "mapper/intake/YeobeakIntakeMapper.xml";
        try (var stream = getClass().getClassLoader().getResourceAsStream(mapperResource)) {
            new XMLMapperBuilder(stream, configuration, mapperResource, configuration.getSqlFragments()).parse();
        }
        String statement = YeobeakIntakeMapper.class.getName() + ".archiveApplication";
        String onlineSql = configuration.getMappedStatement(statement).getBoundSql(ID).getSql().replaceAll("\\s+", " ").strip();
        Path drafts = Path.of("..", "db", "drafts");
        if (!Files.isDirectory(drafts)) drafts = Path.of("db", "drafts");
        String backfill = Files.readString(drafts.resolve("20261129-yeobeak-application-backfill.sql")).replaceAll("\\s+", " ");
        assertThat(backfill).contains(onlineSql.replace("S.APPLICATION_ID = ?", "S.APPLICATION_ID IS NOT NULL")
                        .replace("INSERT INTO YEOBEAK_APPLICATION", "INSERT INTO `YEOBEAK_APPLICATION`")
                        + " AND NOT EXISTS (SELECT 1 FROM YEOBEAK_APPLICATION A WHERE A.APPLICATION_ID = S.APPLICATION_ID);")
                .contains("AS missing_applications", "AS changed_applications");
        assertThat(onlineSql).contains("C.TARGET_ID = S.PERSON_ID", "D.SOURCE_VERSION = BINARY S.CONSENT_VERSION",
                "BINARY JSON_VALUE(S.PHONE_ENC, '$.aad')", "BINARY JSON_VALUE(S.APPLICATION_DETAIL_ENC, '$.aad')");
    }

    @Test
    void rejectsUnregisteredConsentAndMissingAgreementBeforeWrites() {
        assertThatThrownBy(() -> service.accept(new YeobeakIntakeRequest(ID, TIME, null, request(VERSION).answers()), ""))
                .isInstanceOf(ApiException.class);
        verifyNoInteractions(mapper);
        assertThatThrownBy(() -> service.accept(request("unregistered"), ""))
                .isInstanceOfSatisfying(ApiException.class, error -> assertThat(error.code()).isEqualTo("CONSENT_VERSION_UNKNOWN"));
        verify(mapper, never()).insertSheet(anyMap());
        verify(mapper, never()).insertPerson(anyMap());
    }

    static YeobeakIntakeRequest request(String version) {
        return request(version, "2000-01-01", PHONE, List.of("여행", "기타"), "가상 계획");
    }

    private static YeobeakIntakeRequest request(String birthDate, String phone, List<String> plans) {
        return request(VERSION, birthDate, phone, plans, "");
    }

    private static YeobeakIntakeRequest request(String version, String birthDate, String phone, List<String> plans, String other) {
        return new YeobeakIntakeRequest(ID, TIME, new YeobeakIntakeRequest.Consent(version, TIME),
                new YeobeakIntakeRequest.Answers("커리어", new YeobeakIntakeRequest.Plans(plans, other),
                        "가상 신청자", "여", phone, birthDate, "테스트동", "잠실", "학생", "테스트", "화요일",
                        "가상추천인", "별도 연락처 010-0000-4321"));
    }
}
