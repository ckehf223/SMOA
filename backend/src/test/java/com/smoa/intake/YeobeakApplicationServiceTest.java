package com.smoa.intake;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.cursor.Cursor;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.common.ApiException;
import com.smoa.config.SmoaProperties;
import com.smoa.crypto.ContactVault;
import com.smoa.intake.persistence.YeobeakApplicationMapper;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.ReferenceRepository;

class YeobeakApplicationServiceTest {
    private static final String ID = "9c3187bd-60ff-44fb-82dd-d0286a7610bd";
    private static final DistrictKey ALLOWED = new DistrictKey("R1", "D1");
    private static final DistrictKey OTHER = new DistrictKey("R2", "D1");
    private static final DistrictKey INACTIVE = new DistrictKey("R1", "D2");
    private static final List<Map<String, String>> DISTRICTS = List.of(Map.of("regionCode", "R1", "districtCode", "D1"));
    private final YeobeakApplicationMapper mapper = mock(YeobeakApplicationMapper.class);
    private final ReferenceRepository reference = mock(ReferenceRepository.class);
    private final ObjectMapper json = new ObjectMapper();
    private ContactVault vault;
    private YeobeakApplicationService service;

    @BeforeEach
    void setUp() {
        var environment = new MockEnvironment();
        environment.setActiveProfiles("local-memory");
        vault = new ContactVault(new SmoaProperties(null, null, null, null, new SmoaProperties.Contact("")), environment);
        var library=mock(com.smoa.config.LibraryContext.class);
        when(library.id()).thenReturn("SYSTEM");
        service = new YeobeakApplicationService(mapper, reference, vault, json,library);
    }

    @Test
    void explicitReviewPermissionIncludesTheUnassignedQueueButKeepsAssignedDistrictScope() {
        when(reference.activeDistricts()).thenReturn(Set.of(ALLOWED,OTHER));
        var reviewer=new AccessGrant(null,"review","review",true,false,
            Map.of("applicationReview",new ActionPermission(true,true,true,false)),Map.of(),DataScope.org(Set.of(ALLOWED)));
        service.page(reviewer,"applicationReview",Map.of("assignment","unassigned"));
        verify(mapper).count(any(),eq(true),eq(DISTRICTS),eq("SYSTEM"));
        assertThatThrownBy(()->service.page(reviewer,Map.of())).isInstanceOf(ApiException.class);
    }

    @Test
    void bothReadsRequireTheProgramAccessAndReadFlagsBeforeTouchingStorage() {
        var noRead = grant(DataScope.all(), new ActionPermission(true, false, false, false));
        var noAccess = grant(DataScope.all(), new ActionPermission(false, true, false, false));
        assertThatThrownBy(() -> service.page(noRead, Map.of())).isInstanceOfSatisfying(ApiException.class,
                error -> assertThat(error.status().value()).isEqualTo(403));
        assertThatThrownBy(() -> service.detail(noAccess, ID)).isInstanceOfSatisfying(ApiException.class,
                error -> assertThat(error.status().value()).isEqualTo(403));
        verifyNoInteractions(mapper, reference);
    }

    @Test
    void staffReadUsesOnlyActiveGrantedDistrictPairsAndDoesNotRevealAnOutOfScopeReceipt() {
        when(reference.activeDistricts()).thenReturn(Set.of(ALLOWED, OTHER));
        var staff = grant(DataScope.org(Set.of(ALLOWED, INACTIVE)));
        when(mapper.count(any(), eq(false), eq(DISTRICTS),eq("SYSTEM"))).thenReturn(1L);
        when(mapper.page(any(), eq(false), eq(DISTRICTS),eq("SYSTEM"))).thenReturn(List.of(row()));

        var page = service.page(staff, Map.of());
        assertThat(page.total()).isEqualTo(1);
        assertThat(page.items()).singleElement().satisfies(item -> {
            assertThat(item.summary().applicationId()).isEqualTo(ID);
            assertThat(item.summary().phoneLast4()).isEqualTo("1234");
            assertThat(item.summary().assigned()).isTrue();
        });
        assertThatThrownBy(() -> service.detail(staff, ID)).isInstanceOfSatisfying(ApiException.class,
                error -> assertThat(error.status().value()).isEqualTo(404));
        verify(mapper).detail(ID, false, DISTRICTS,"SYSTEM");
    }

    @Test
    void districtApprovalWaitAndItsCancellationAreNotMistakenForApprovedAssignment() {
        when(reference.activeDistricts()).thenReturn(Set.of());
        when(mapper.count(any(),eq(true),eq(List.of()),eq("SYSTEM"))).thenReturn(1L);
        for(String status:List.of("PENDING","CANCELLED")) {
            var data=row();data.put("qualificationStatus",status);
            when(mapper.page(any(),eq(true),eq(List.of()),eq("SYSTEM"))).thenReturn(List.of(data));
            var summary=service.page(grant(DataScope.all()),Map.of()).items().getFirst().summary();
            assertThat(summary.regionCode()).isEqualTo("R1");assertThat(summary.districtCode()).isEqualTo("D1");
            assertThat(summary.assigned()).isFalse();
        }
    }
    @Test
    void applicationListOmitsPhoneWhileAuthorizedDetailRevealsItsDedicatedPhone() throws Exception {
        var data=row();
        data.put("phoneEnvelope",vault.sealText("01000001234",YeobeakIntakeService.aad(ID,"PHONE_ENC")));
        data.put("applicationDetail",vault.sealText("{}",YeobeakIntakeService.aad(ID,"APPLICATION_DETAIL_ENC")));
        when(reference.activeDistricts()).thenReturn(Set.of());
        when(mapper.count(any(),eq(true),eq(List.of()),eq("SYSTEM"))).thenReturn(1L);
        when(mapper.page(any(),eq(true),eq(List.of()),eq("SYSTEM"))).thenReturn(List.of(data));
        when(mapper.detail(ID,true,List.of(),"SYSTEM")).thenReturn(data);
        var page=service.page(grant(DataScope.all()),Map.of());
        assertThat(page.items().getFirst().summary().phone()).isNull();
        assertThat(json.readTree(json.writeValueAsString(page)).path("items").get(0).has("phone")).isFalse();
        assertThat(service.detail(grant(DataScope.all()),ID).summary().phone()).isEqualTo("01000001234");
        assertThat(page.items().getFirst().toString()).doesNotContain("01000001234");
    }

    @Test
    void viewerUsesAllActiveDistrictPairsAndReturnsFullPhoneOnlyInTheDedicatedDetailField() throws Exception {
        when(reference.activeDistricts()).thenReturn(Set.of(ALLOWED, OTHER));
        var districts = List.of(DISTRICTS.getFirst(), Map.of("regionCode", "R2", "districtCode", "D1"));
        var data = row();
        data.put("phoneEnvelope", vault.sealText("01000001234", YeobeakIntakeService.aad(ID, "PHONE_ENC")));
        data.put("qualificationDecision", "private-qualification");
        data.put("name", "가상 신청자 010-0000-1234");
        data.put("applicationDetail", vault.sealText(json.writeValueAsString(Map.of(
                "birthDate", "90. 1. 2", "residence", "private-residence", "directing", "일정 조율 010-0000-1234",
                "plans", Map.of("selected", List.of("학업", "010-0000-1234"), "other", "01000001234"),
                "occupation", "학생", "field", "가상 학업", "availability", "화요일 오후",
                "referral", "가상 추천인 010-0000-1234", "notes", "010-0000-1234", "phone", "01000001234")),
                YeobeakIntakeService.aad(ID, "APPLICATION_DETAIL_ENC")));
        when(mapper.viewerCount(any(), eq(districts), eq("SYSTEM"))).thenReturn(1L);
        when(mapper.viewerPage(any(), eq(districts), eq("SYSTEM"))).thenReturn(List.of(data));
        when(mapper.viewerDetail(ID, districts, "SYSTEM")).thenReturn(data);

        var page = service.viewerPage(Map.of("q", "1234", "size", "25"));
        var detail = service.viewerDetail(ID);
        var item = json.valueToTree(page).path("items").get(0);
        var body = json.valueToTree(detail);
        var keys = Set.of("applicationId", "submittedAt", "name", "gender", "phoneLast4", "districtName", "location", "referral");
        assertThat(item.size()).isEqualTo(keys.size());
        assertThat(item.toString()).doesNotContain("01000001234", "phoneEnvelope");
        assertThat(body.size()).isEqualTo(keys.size() + 8);
        assertThat(((com.fasterxml.jackson.databind.node.ObjectNode) body).remove("phone").asText()).isEqualTo("01000001234");
        for (String key : keys) {
            assertThat(item.has(key)).as(key).isTrue();
            assertThat(body.path(key)).as(key).isEqualTo(item.path(key));
        }
        for (String key : List.of("age", "directing", "plans", "occupation", "field", "availability", "notes")) {
            assertThat(body.has(key)).as(key).isTrue();
        }
        assertThat(body.path("age").asText()).isEqualTo("37세");
        assertThat(body.path("phoneLast4").asText()).isEqualTo("1234");
        assertThat(body.path("referral").asText()).isEqualTo("가상 추천인 ***-****-1234");
        assertThat(body.path("plans").path("other").asText()).isEqualTo("*******1234");
        assertThat(body.toString()).doesNotContain("90. 1. 2", "private-", "010-", "01000001234", "Envelope", "applicationDetail");
        assertThat(page + " " + detail).doesNotContain("가상", "일정 조율", "1234");
    }

    @Test
    @SuppressWarnings("unchecked")
    void referralSearchFiltersBeforePagingIncludingArchivedAnswersAndEscapesWildcards() throws Exception {
        when(reference.activeDistricts()).thenReturn(Set.of(ALLOWED));
        var stored = row();
        stored.put("referral", "첫 번째 a%_!");
        var missing = row();
        missing.put("applicationDetail", "unreadable-fixture");
        var archived = row();
        archived.put("applicationDetail", vault.sealText(json.writeValueAsString(Map.of("referral", "보관 A%_! 추천인")),
                YeobeakIntakeService.aad(ID, "APPLICATION_DETAIL_ENC")));
        var unrelated = row();
        unrelated.put("applicationDetail", vault.sealText(json.writeValueAsString(Map.of("referral", "다른 추천인")),
                YeobeakIntakeService.aad(ID, "APPLICATION_DETAIL_ENC")));
        var cursor = (Cursor<Map<String, Object>>) mock(Cursor.class);
        when(cursor.iterator()).thenReturn(List.of(stored, missing, unrelated, archived).iterator());
        var filter = new YeobeakApplicationService.Filter("%1234%", "1234", LocalDateTime.parse("2026-11-28T15:00"),
                LocalDateTime.parse("2026-11-29T15:00"), "all", null, 2, 1, 1);
        when(mapper.viewerReferralCandidates(filter, "%a!%!_!!%", DISTRICTS, "SYSTEM")).thenReturn(cursor);
        var result = service.viewerPage(Map.of("q", "1234", "referral", " A%_! ", "from", "2026-11-29",
                "to", "2026-11-29", "page", "2", "size", "1"));
        assertThat(result.total()).isEqualTo(2);
        assertThat(result.items()).extracting(YeobeakApplicationService.ViewerItem::referral).containsExactly("보관 A%_! 추천인");
        verify(cursor).close();
    }

    @Test
    void viewerRejectsStaffFiltersAndInvalidIdsAndDoesNotRecoverMissingRecordsFromAdminQueries() {
        for (var filters : List.of(Map.of("assignment", "cancelled"), Map.of("districtCode", "D1"),
                Map.of("referral", "가".repeat(101)),
                Map.of("size", "101"), Map.of("from", "2026-11-30", "to", "2026-11-29"))) {
            assertThatThrownBy(() -> service.viewerPage(filters)).isInstanceOfSatisfying(ApiException.class,
                    error -> assertThat(error.status().value()).isEqualTo(400));
        }
        assertThatThrownBy(() -> service.viewerDetail("bad-id")).isInstanceOfSatisfying(ApiException.class,
                error -> assertThat(error.status().value()).isEqualTo(404));
        verifyNoInteractions(reference, mapper);
        when(reference.activeDistricts()).thenReturn(Set.of());
        assertThatThrownBy(() -> service.viewerDetail(ID)).isInstanceOfSatisfying(ApiException.class,
                error -> assertThat(error.status().value()).isEqualTo(404));
        verify(mapper).viewerDetail(ID, List.of(), "SYSTEM");
        org.mockito.Mockito.verifyNoMoreInteractions(mapper);
    }

    @Test
    void viewerOnlyOpensPhoneForTheRequestedReceiptAndDoesNotLogOrLeakDecryptionErrors() {
        when(reference.activeDistricts()).thenReturn(Set.of(ALLOWED));
        String phone = "01000001234";
        String envelope = vault.sealText(phone, YeobeakIntakeService.aad(ID, "PHONE_ENC"));
        when(mapper.viewerPhone(ID, DISTRICTS, "SYSTEM")).thenReturn(envelope).thenReturn(null);
        var result = service.viewerPhone(ID);
        assertThat(result.phone()).isEqualTo(phone);
        assertThat(result.toString()).doesNotContain(phone);
        assertThatThrownBy(() -> service.viewerPhone(ID)).isInstanceOfSatisfying(ApiException.class,
                error -> assertThat(error.status().value()).isEqualTo(404));
        String otherId = "b2034e08-888d-40f4-b645-ab2df08add27";
        when(mapper.viewerPhone(otherId, DISTRICTS, "SYSTEM")).thenReturn(envelope);
        assertThatThrownBy(() -> service.viewerPhone(otherId)).isInstanceOfSatisfying(ApiException.class, error -> {
            assertThat(error.code()).isEqualTo("APPLICATION_PHONE_UNAVAILABLE");
            assertThat(error.getMessage()).doesNotContain(phone, envelope);
            assertThat(error.getCause()).isNull();
        });
    }

    @Test
    void viewerReadsHaveTheSameCurrentReceiptScopeAndOnlySingleItemReadsSelectThePhoneEnvelope() throws Exception {
        var config = new Configuration();
        String resource = "mapper/intake/YeobeakApplicationMapper.xml";
        try (var input = getClass().getClassLoader().getResourceAsStream(resource)) {
            new XMLMapperBuilder(input, config, resource, config.getSqlFragments()).parse();
        }
        var filter = new YeobeakApplicationService.Filter("%1234%", "1234", null, null, "all", null, 1, 25, 0);
        Map<String, Object> params = Map.of("f", filter, "id", ID, "districts", DISTRICTS, "libraryId", "fixture");
        for (String statement : List.of("viewerPage", "viewerCount", "viewerReferralCandidates", "viewerDetail", "viewerPhone")) {
            String sql = bound(config, statement, params);
            assertThat(sql).contains("DELETED.CONFIG_CODE=CONCAT('YAD1_',A.APPLICATION_ID)",
                    "A.CONSENT_IND='Y'", "C.CONSENT_IND='Y'", "JSON_VALUE(M.CONFIG_VALUE,'$.state')='APPLIED'",
                    "COALESCE(JSON_VALUE(HLD.CONFIG_VALUE,'$.state'),'') != 'DELETED'",
                    "WF.CONFIG_CODE IS NOT NULL AND RS.SHEET_ID IS NOT NULL",
                    "R.CONFIG_CODE IS NULL OR S.SHEET_ID IS NOT NULL", "!= 'CANCELLED'",
                    "JSON_VALUE(M.CONFIG_VALUE,'$.regionCode')) IS NULL", "JSON_VALUE(M.CONFIG_VALUE,'$.districtCode')) IS NULL",
                    "JSON_VALUE(M.CONFIG_VALUE,'$.regionCode')) = ?", "JSON_VALUE(M.CONFIG_VALUE,'$.districtCode')) = ?")
                    .doesNotContain(" AS birthDate", " AS personId", "qualificationDecision");
            if (statement.equals("viewerPhone")) {
                assertThat(sql).contains("WHERE A.APPLICATION_ID = ?", "PAYLOAD.PHONE_ENC", "$.phoneEnvelope")
                        .doesNotContain("APPLICATION_DETAIL_ENC", " AS name", " AS phoneLast4");
                continue;
            }
            if (statement.equals("viewerDetail")) {
                assertThat(sql).contains("WHERE A.APPLICATION_ID = ?", "PAYLOAD.APPLICATION_DETAIL_ENC",
                        "PAYLOAD.PHONE_ENC", "$.phoneEnvelope");
            } else {
                assertThat(sql).doesNotContain("PHONE_ENC", "phoneEnvelope");
                assertThat(sql).contains("JSON_VALUE(M.CONFIG_VALUE,'$.phoneLast4')) = ?", "LIKE ? ESCAPE '!'")
                        .doesNotContain("CONVERT(A.APPLICATION_ID USING utf8mb4)");
            }
            if (statement.equals("viewerReferralCandidates")) {
                assertThat(sql).contains("NULLIF(S.REFERRAL_CODE,'') IS NULL OR LOWER(S.REFERRAL_CODE) LIKE ? ESCAPE '!'",
                        "PAYLOAD.APPLICATION_DETAIL_ENC", "ORDER BY A.APPLIED_DTTM DESC, A.APPLICATION_ID DESC")
                        .doesNotContain("LIMIT", "OFFSET");
            }
            if (statement.equals("viewerCount")) assertThat(sql).doesNotContain("APPLICATION_DETAIL_ENC");
        }
    }

    @Test
    void listReferralUsesStoredCodeAndArchivedAnswersWithoutLeakingContactOrPrivateToString() throws Exception {
        when(reference.activeDistricts()).thenReturn(Set.of());
        var stored = row();
        stored.put("referral", "가상 추천인");
        var archived = row();
        archived.put("applicationDetail", vault.sealText(json.writeValueAsString(Map.of("referral", "보관 추천인 010-1234-9876")),
                YeobeakIntakeService.aad(ID, "APPLICATION_DETAIL_ENC")));
        var damaged = row();
        damaged.put("applicationDetail", "unreadable-fixture");
        when(mapper.count(any(), eq(true), eq(List.of()), eq("SYSTEM"))).thenReturn(3L);
        when(mapper.page(any(), eq(true), eq(List.of()), eq("SYSTEM"))).thenReturn(List.of(stored, archived, damaged));
        var page = service.page(grant(DataScope.all()), Map.of());
        assertThat(page.items().get(0).referral()).isEqualTo("가상 추천인");
        assertThat(page.items().get(1).referral()).startsWith("보관 추천인").doesNotContain("010-1234-9876");
        assertThat(page.items().get(2).referral()).isNull();
        var body = json.readTree(json.writeValueAsString(page)).path("items");
        assertThat(body.get(0).path("referral").asText()).isEqualTo("가상 추천인");
        assertThat(body.get(0).path("applicationId").asText()).isEqualTo(ID);
        assertThat(body.get(0).has("summary")).isFalse();
        assertThat(page.items().getFirst().toString()).doesNotContain("가상 추천인");
    }

    @Test
    void emptyScopeCannotLookUpAnApplication() {
        assertThat(service.page(grant(DataScope.none()), Map.of()).items()).isEmpty();
        assertThatThrownBy(() -> service.detail(grant(DataScope.none()), ID)).isInstanceOfSatisfying(ApiException.class,
                error -> assertThat(error.status().value()).isEqualTo(404));
        verifyNoInteractions(mapper);
    }

    @Test
    void allScopeCanReadUnassignedOnlyWithMaskedOriginalAnswers() throws Exception {
        var row = row();
        row.remove("regionCode");
        row.remove("districtCode");
        row.put("applicationDetail", vault.sealText(json.writeValueAsString(Map.of(
                "name", "가상 신청자 010-0000-1234", "residence", "가상동", "directing", "커리어",
                "plans", Map.of("selected", List.of("여행", "기타"), "other", "연락 01012344321"),
                "occupation", "학생", "field", "가상 학업", "availability", "화요일 오후",
                "referral", "010-1234-9876", "notes", "010-0000-1234 010-0000-5678\n추가 메모",
                "phone", "01000001234")), YeobeakIntakeService.aad(ID, "APPLICATION_DETAIL_ENC")));
        when(reference.activeDistricts()).thenReturn(Set.of());
        when(mapper.detail(ID, true, List.of(),"SYSTEM")).thenReturn(row);

        var detail = service.detail(grant(DataScope.all()), ID);
        assertThat(detail.source()).isEqualTo(ApplicationSource.YEOBAEK);
        var response = json.valueToTree(detail);
        assertThat(response.path("name").asText()).isEqualTo("가상 신청자 ***-****-1234");
        assertThat(response.path("phoneLast4").asText()).isEqualTo("1234");
        assertThat(response.path("plans").path("selected").get(1).asText()).isEqualTo("기타");
        assertThat(response.path("plans").path("other").asText()).isEqualTo("연락 *******4321");
        assertThat(response.path("notes").asText()).isEqualTo("***-****-**** ***-****-5678\n추가 메모");
        assertThat(response.path("originalBirthDate").isNull()).isTrue();
        assertThat(response.path("consented").asBoolean()).isTrue();
        assertThat(response.path("assigned").asBoolean()).isFalse();
        assertThat(response.toString()).doesNotContain("applicationDetail", "\"summary\"", "\"phone\"", "010-", "01000001234");
    }

    @Test
    void authorizedDetailShowsOriginalBirthdayButMasksAPhoneNumberEnteredThere() {
        var row = row();
        row.remove("birthDate");
        when(reference.activeDistricts()).thenReturn(Set.of());
        when(mapper.detail(ID, true, List.of(),"SYSTEM")).thenReturn(row);
        row.put("applicationDetail", vault.sealText("{\"birthDate\":\"90. 1. 2\"}",
                YeobeakIntakeService.aad(ID, "APPLICATION_DETAIL_ENC")));
        var original = service.detail(grant(DataScope.all()), ID);
        assertThat(original.summary().birthDate()).isNull();
        assertThat(original.originalBirthDate()).isEqualTo("90. 1. 2");
        assertThat(original.age()).isEqualTo("37세");

        row.put("applicationDetail", vault.sealText("{\"birthDate\":\"04.02\"}",
                YeobeakIntakeService.aad(ID, "APPLICATION_DETAIL_ENC")));
        var partial = service.detail(grant(DataScope.all()), ID);
        assertThat(partial.originalBirthDate()).isEqualTo("04.02");
        assertThat(partial.age()).isEqualTo("23세");
        assertThat(partial.summary().birthDate()).isNull();
        row.put("applicationDetail", vault.sealText("{\"birthDate\":\"나중에 확인할게요\"}",
                YeobeakIntakeService.aad(ID, "APPLICATION_DETAIL_ENC")));
        assertThat(service.detail(grant(DataScope.all()), ID).originalBirthDate()).isEqualTo("나중에 확인할게요");
        assertThat(service.detail(grant(DataScope.all()), ID).age()).isNull();

        row.put("applicationDetail", vault.sealText("{\"birthDate\":\"010-0000-1234\"}",
                YeobeakIntakeService.aad(ID, "APPLICATION_DETAIL_ENC")));
        assertThat(service.detail(grant(DataScope.all()), ID).originalBirthDate()).isEqualTo("***-****-1234");
    }

    @Test
    void invalidDetailEnvelopeNeverBecomesPartOfAnApiError() {
        var row = row();
        row.put("applicationDetail", "fixture is private: 01000001234");
        when(reference.activeDistricts()).thenReturn(Set.of());
        when(mapper.detail(ID, true, List.of(),"SYSTEM")).thenReturn(row);
        assertThatThrownBy(() -> service.detail(grant(DataScope.all()), ID)).isInstanceOfSatisfying(ApiException.class,
                error -> {
                    assertThat(error.code()).isEqualTo("APPLICATION_DETAIL_UNAVAILABLE");
                    assertThat(error.getMessage()).doesNotContain("01000001234");
                    assertThat(error.getCause()).isNull();
                });
    }

    @Test
    void pagingEscapesLiteralWildcardsAndUsesInclusiveKoreanCalendarDates() {
        when(reference.activeDistricts()).thenReturn(Set.of());
        when(mapper.count(any(), eq(true), eq(List.of()),eq("SYSTEM"))).thenAnswer(call -> {
            YeobeakApplicationService.Filter filter = call.getArgument(0);
            assertThat(filter.from()).isEqualTo(LocalDateTime.parse("2026-11-28T15:00:00"));
            assertThat(filter.until()).isEqualTo(LocalDateTime.parse("2026-11-29T15:00:00"));
            assertThat(filter.qLike()).isEqualTo("%a!_!%!!%");
            assertThat(filter.offset()).isEqualTo(20);
            assertThat(filter.assignment()).isEqualTo("unassigned");
            assertThat(filter.place()).isEqualTo("건대");
            return 0L;
        });
        assertThat(service.page(grant(DataScope.all()), Map.of("from", "2026-11-29", "to", "2026-11-29",
                "q", "a_%!", "page", "3", "size", "10", "assignment", "unassigned", "place", "건대")).page()).isEqualTo(3);
    }

    @Test
    void sqlScopesAllReadsToTheCallingSheetPairAndReadsOnlyTheRequiredCipherOnDetail() throws Exception {
        var config = new Configuration();
        String resource = "mapper/intake/YeobeakApplicationMapper.xml";
        try (var input = getClass().getClassLoader().getResourceAsStream(resource)) {
            new XMLMapperBuilder(input, config, resource, config.getSqlFragments()).parse();
        }
        var filter = new YeobeakApplicationService.Filter("%1234%", "1234", null, null, "all", null, 1, 25, 0);
        var params = new HashMap<String, Object>();
        params.put("f", filter);
        params.put("id", ID);
        params.put("districts", DISTRICTS);
        params.put("unassigned", false);
        params.put("libraryId","fixture");
        var smokeQueries=new java.util.ArrayList<Map<String,Object>>();
        for (String statement : List.of("page", "count", "detail")) {
            var smoke=new HashMap<String,Object>(params);smoke.put("libraryId","SYSTEM");smoke.put("unassigned",true);
            var bound=config.getMappedStatement("com.smoa.intake.persistence.YeobeakApplicationMapper."+statement).getBoundSql(smoke);
            var values=new java.util.ArrayList<Object>();var metadata=config.newMetaObject(smoke);
            for(var parameter:bound.getParameterMappings())values.add(bound.hasAdditionalParameter(parameter.getProperty())?bound.getAdditionalParameter(parameter.getProperty()):metadata.getValue(parameter.getProperty()));
            smokeQueries.add(Map.of("statement",statement,"sql",bound.getSql(),"values",values));
            String sql = bound(config, statement, params);
            assertThat(sql).contains("S.APPLICATION_ID = A.APPLICATION_ID AND S.PERSON_ID = A.PERSON_ID",
                    "COALESCE(RS.ORG_MSTR_CODE,S.ORG_MSTR_CODE,JSON_VALUE(R.CONFIG_VALUE,'$.regionCode'),JSON_VALUE(Q.CONFIG_VALUE,'$.regionCode'),JSON_VALUE(M.CONFIG_VALUE,'$.regionCode')) = ?",
                    "COALESCE(RS.ORG_CODE,S.ORG_CODE,JSON_VALUE(R.CONFIG_VALUE,'$.districtCode'),JSON_VALUE(Q.CONFIG_VALUE,'$.districtCode'),JSON_VALUE(M.CONFIG_VALUE,'$.districtCode')) = ?", "R.LIB_ID=?",
                    "DELETED.CONFIG_CODE=CONCAT('YAD1_',A.APPLICATION_ID)","D.CONFIG_CODE LIKE 'YAM1!_%' ESCAPE '!'")
                    .doesNotContain("S.ORG_MSTR_CODE IS NULL");
            if ("detail".equals(statement)) {
                assertThat(sql).contains("WHERE A.APPLICATION_ID = ?", "PAYLOAD.APPLICATION_DETAIL_ENC", "COALESCE(PAYLOAD.PHONE_ENC,JSON_VALUE(M.CONFIG_VALUE,'$.phoneEnvelope')) AS phoneEnvelope");
            } else {
                assertThat(sql).contains("COALESCE(S.PHONE_LAST4,JSON_VALUE(R.CONFIG_VALUE,'$.phoneLast4'),JSON_VALUE(M.CONFIG_VALUE,'$.phoneLast4')) = ?", "ESCAPE '!'",
                        "CONVERT(A.APPLICATION_ID USING utf8mb4) COLLATE utf8mb4_general_ci LIKE ?")
                        .doesNotContain("A.PHONE_ENC AS phoneEnvelope");
                if ("page".equals(statement)) assertThat(sql).contains("NULLIF(S.REFERRAL_CODE,'') AS referral",
                        "CASE WHEN NULLIF(S.REFERRAL_CODE,'') IS NULL THEN COALESCE(PAYLOAD.APPLICATION_DETAIL_ENC,JSON_VALUE(M.CONFIG_VALUE,'$.applicationDetail')) ELSE NULL END AS applicationDetail");
                else assertThat(sql).doesNotContain("APPLICATION_DETAIL_ENC");
            }
        }
        java.nio.file.Files.createDirectories(java.nio.file.Path.of("build"));
        java.nio.file.Files.writeString(java.nio.file.Path.of("build/application-management-sql.json"),new ObjectMapper().writeValueAsString(smokeQueries));
        params.put("unassigned", true);
        assertThat(bound(config, "detail", params)).contains("COALESCE(RS.ORG_MSTR_CODE,S.ORG_MSTR_CODE,JSON_VALUE(R.CONFIG_VALUE,'$.regionCode'),JSON_VALUE(Q.CONFIG_VALUE,'$.regionCode'),JSON_VALUE(M.CONFIG_VALUE,'$.regionCode')) IS NULL",
                "COALESCE(RS.ORG_CODE,S.ORG_CODE,JSON_VALUE(R.CONFIG_VALUE,'$.districtCode'),JSON_VALUE(Q.CONFIG_VALUE,'$.districtCode'),JSON_VALUE(M.CONFIG_VALUE,'$.districtCode')) IS NULL");
        params.put("unassigned", false);
        params.put("districts", List.of());
        assertThat(bound(config, "detail", params)).contains("AND (1 = 0 )");
    }

    private static String bound(Configuration config, String statement, Map<String, Object> params) {
        return config.getMappedStatement(YeobeakApplicationMapper.class.getName() + '.' + statement)
                .getBoundSql(params).getSql().replaceAll("\\s+", " ").trim();
    }

    private static AccessGrant grant(DataScope scope) {
        return grant(scope, new ActionPermission(true, true, false, false));
    }

    private static AccessGrant grant(DataScope scope, ActionPermission permission) {
        return new AccessGrant(null, "fixture", "fixture", true, false,
                Map.of(YeobeakApplicationService.PROGRAM, permission), Map.of(), scope);
    }

    private static Map<String, Object> row() {
        return new HashMap<>(Map.of("applicationId", ID, "submittedAt", "2026-11-29T00:00:00.123000Z",
                "name", "가상 신청자", "phoneLast4", "1234", "regionCode", "R1", "districtCode", "D1",
                "consentInd", "Y", "consentVersion", "2026-11-26-v4", "personId", "2700"));
    }
}
