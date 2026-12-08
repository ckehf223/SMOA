package com.smoa.afterreport;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

import java.time.LocalDate;
import java.util.*;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.afterreport.AfterReportData.*;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.permission.*;
import com.smoa.reference.memory.MemoryReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

class AfterReportNameCorrectionTest {
    private static final DistrictKey FIRST = new DistrictKey("R1", "D1");
    private static final LocalDate DATE = LocalDate.parse("2026-12-01");
    private static final NameMember MEMBER = new NameMember("9007199254740993", "가상 정정명", "R1", "D1", "2");
    private static final NameMember OTHER = new NameMember("2", "가상 정정명", "R2", "D1", "3");
    private static final Payload PAYLOAD = new Payload("가상 장소", "가상 오타", List.of(new TimeRange("09:00", "09:30"), new TimeRange("10:00", "10:20")),
            7, 3L, 2L, "가상 물약", List.of(true,false,true,false), "가상 메모", List.of(1,2,3,2), "가상 비고");

    private AfterReportService service(AfterReportRepository repo) {
        var reference = new MemoryReferenceRepository();
        return new AfterReportService(repo, reference, new ScopeEnforcer(reference));
    }
    private AccessGrant grant(DataScope scope, boolean write) {
        var account = new Account("fixture", "fixture", "가상", "pkg", "unused", true, 1);
        var permission = new ActionPermission(true,true,write,false);
        return new AccessGrant(account,"pkg","가상",true,false,Map.of("afterAll",permission,"afterOrganizer",permission,"afterParticipant",permission),Map.of(),scope);
    }
    private String program(Role role) { return role == Role.ORGANIZER ? "afterOrganizer" : "afterParticipant"; }
    private void code(org.assertj.core.api.ThrowableAssert.ThrowingCallable work, String code) {
        assertThatThrownBy(work).isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(code));
    }

    @Test void bothRolesCorrectTheSameReportAndItsTimeSegmentsWithoutChangingOtherAnswersOrAddingRows() {
        for (Role role : Role.values()) {
            var repo = new MemoryAfterReportRepository(List.of(MEMBER, OTHER));
            var service = service(repo);
            var actor = grant(DataScope.org(Set.of(FIRST)),true);
            var before = repo.save(new Draft(new ReportKey(DATE,"1타임",FIRST,role),PAYLOAD,"fixture"));
            var options = service.nameOptions(actor,program(role),before.id());
            assertThat(options.members()).containsExactly(MEMBER);
            var result = service.correctName(actor,program(role),before.id(),new NameCorrection(MEMBER.id(),options.source().revision()));
            assertThat(result.activityRows()).isEqualTo(2);
            var page = service.page(actor,"afterAll",null,null,null,null,1,50);
            assertThat(page.total()).isEqualTo(1);
            Report after = page.items().getFirst();
            assertThat(after.id()).isEqualTo(before.id());
            assertThat(after.name()).isEqualTo(MEMBER.name());
            assertThat(after.timeRanges()).isEqualTo(PAYLOAD.timeRanges());
            assertThat(after.findings()).isEqualTo(7);
            assertThat(after.organizerChecklist()).isEqualTo(PAYLOAD.organizerChecklist());
            assertThat(after.participantScores()).isEqualTo(PAYLOAD.participantScores());
            assertThat(after.notes()).isEqualTo(PAYLOAD.notes());
            code(() -> service.correctName(actor,program(role),before.id(),new NameCorrection(MEMBER.id(),options.source().revision())),"AFTER_REPORT_CHANGED");
            var fresh = service.nameOptions(actor,program(role),before.id());
            service.correctName(actor,program(role),before.id(),new NameCorrection(MEMBER.id(),fresh.source().revision()));
            assertThat(service.page(actor,"afterAll",null,null,null,null,1,50).total()).isEqualTo(1);
        }
    }

    @Test void unassignedTypoCanBeRecoveredByAllScopeAndGetsTheSelectedMembersDistrict() {
        var repo = new MemoryAfterReportRepository(List.of(MEMBER));
        var report = repo.save(new Draft(new ReportKey(DATE,"1타임",null,Role.PARTICIPANT),PAYLOAD,"fixture"));
        var service = service(repo);
        code(() -> service.nameOptions(grant(DataScope.org(Set.of(FIRST)),true),"afterParticipant",report.id()),"NOT_FOUND");
        var actor = grant(DataScope.all(),true);
        var source = service.nameOptions(actor,"afterParticipant",report.id()).source();
        assertThat(source.memberId()).isNull();
        service.correctName(actor,"afterParticipant",report.id(),new NameCorrection(MEMBER.id(),source.revision()));
        assertThat(service.page(actor,"afterAll",null,null,"R1","D1",1,50).items()).singleElement().extracting(Report::name).isEqualTo(MEMBER.name());
    }

    @Test void readOnlyOutsideScopeWrongRoleUnknownMemberAndStaleDataDoNotMutateTheReport() {
        var repo = new MemoryAfterReportRepository(List.of(MEMBER,OTHER));
        var report = repo.save(new Draft(new ReportKey(DATE,"1타임",FIRST,Role.PARTICIPANT),PAYLOAD,"fixture"));
        var service = service(repo);
        var actor = grant(DataScope.org(Set.of(FIRST)),true);
        String revision = service.nameOptions(actor,"afterParticipant",report.id()).source().revision();
        code(() -> service.nameOptions(grant(DataScope.all(),false),"afterParticipant",report.id()),"FORBIDDEN");
        code(() -> service.nameOptions(grant(DataScope.org(Set.of(new DistrictKey("R2","D1"))),true),"afterParticipant",report.id()),"NOT_FOUND");
        code(() -> service.nameOptions(actor,"afterOrganizer",report.id()),"NOT_FOUND");
        code(() -> service.correctName(actor,"afterParticipant",report.id(),new NameCorrection(OTHER.id(),revision)),"OUT_OF_SCOPE");
        code(() -> service.correctName(actor,"afterParticipant",report.id(),new NameCorrection("unknown",revision)),"INVALID_AFTER_REPORT");
        code(() -> service.correctName(actor,"afterParticipant",report.id(),new NameCorrection(MEMBER.id(),"stale")),"AFTER_REPORT_CHANGED");
        assertThat(service.nameOptions(actor,"afterParticipant",report.id()).source().name()).isEqualTo(PAYLOAD.name());
    }

    private Map<String,Object> sourceRow() {
        var row = new HashMap<String,Object>();
        row.put("id",71L);row.put("baseDate","20261201");row.put("name",PAYLOAD.name());row.put("regionCode","R1");row.put("districtCode","D1");
        row.put("revision","revision");row.put("activityRows",2L);return row;
    }

    @Test void databaseCorrectionLocksTheExactSourceAndRechecksTheRosterBeforeUpdatingAllLinkedSegments() {
        var mapper = mock(AfterReportMapper.class);
        when(mapper.findNameSource(71L,Role.PARTICIPANT, false)).thenReturn(sourceRow());
        when(mapper.findNameSource(71L,Role.PARTICIPANT, true)).thenReturn(sourceRow());
        when(mapper.nameMembers("20261201")).thenReturn(List.of(MEMBER));
        when(mapper.correctReportName(eq(71L),eq(Role.PARTICIPANT),eq(MEMBER),any())).thenReturn(1);
        when(mapper.correctActivityNames(eq(71L),eq(Role.PARTICIPANT),eq("20261201"),eq(MEMBER),any())).thenReturn(2);
        when(mapper.countNamedActivities(71L,Role.PARTICIPANT,"20261201",MEMBER)).thenReturn(2);
        var repo = new MyBatisAfterReportRepository(mapper,mock(AfterReportIngressService.class));
        var expected = repo.nameSource("A71",Role.PARTICIPANT).orElseThrow();
        assertThat(repo.nameSource("M71",Role.PARTICIPANT)).isEmpty();
        assertThat(repo.nameSource("A9999999999999999999",Role.PARTICIPANT)).isEmpty();
        assertThat(repo.correctName(expected,MEMBER,AuditStamp.system()).activityRows()).isEqualTo(2);
        var order = inOrder(mapper);
        order.verify(mapper).findNameSource(71L,Role.PARTICIPANT,false);
        order.verify(mapper).findNameSource(71L,Role.PARTICIPANT,true);
        order.verify(mapper).nameMembers("20261201");
        order.verify(mapper).correctReportName(eq(71L),eq(Role.PARTICIPANT),eq(MEMBER),any());
        order.verify(mapper).correctActivityNames(eq(71L),eq(Role.PARTICIPANT),eq("20261201"),eq(MEMBER),any());
    }

    @Test void unchangedReapplicationSucceedsEvenWhenTheDriverReportsZeroChangedRows() {
        var mapper = mock(AfterReportMapper.class);
        var row = sourceRow();row.put("memberId",MEMBER.id());row.put("name",MEMBER.name());
        when(mapper.findNameSource(71L,Role.PARTICIPANT,false)).thenReturn(row);
        when(mapper.findNameSource(71L,Role.PARTICIPANT,true)).thenReturn(row);
        when(mapper.nameMembers("20261201")).thenReturn(List.of(MEMBER));
        when(mapper.countNamedActivities(71L,Role.PARTICIPANT,"20261201",MEMBER)).thenReturn(2);
        var repo = new MyBatisAfterReportRepository(mapper,mock(AfterReportIngressService.class));
        var source = repo.nameSource("A71",Role.PARTICIPANT).orElseThrow();
        assertThat(repo.correctName(source,MEMBER,AuditStamp.system()).activityRows()).isEqualTo(2);
        when(mapper.countNamedActivities(71L,Role.PARTICIPANT,"20261201",MEMBER)).thenReturn(1);
        code(() -> repo.correctName(source,MEMBER,AuditStamp.system()),"AFTER_REPORT_CHANGED");
    }

    @Test void changedSourceOrChangedRosterIsRejectedBeforeAnyDatabaseWrite() {
        var mapper = mock(AfterReportMapper.class);
        var repo = new MyBatisAfterReportRepository(mapper,mock(AfterReportIngressService.class));
        when(mapper.findNameSource(71L,Role.PARTICIPANT,false)).thenReturn(sourceRow());
        var expected = repo.nameSource("A71",Role.PARTICIPANT).orElseThrow();
        var changed = sourceRow();changed.put("revision","other");
        when(mapper.findNameSource(71L,Role.PARTICIPANT,true)).thenReturn(changed);
        code(() -> repo.correctName(expected,MEMBER,AuditStamp.system()),"AFTER_REPORT_CHANGED");
        when(mapper.findNameSource(71L,Role.PARTICIPANT,true)).thenReturn(sourceRow());
        when(mapper.nameMembers("20261201")).thenReturn(List.of(OTHER));
        code(() -> repo.correctName(expected,MEMBER,AuditStamp.system()),"AFTER_REPORT_CHANGED");
        verify(mapper,never()).correctReportName(anyLong(),any(),any(),any());
        verify(mapper,never()).correctActivityNames(anyLong(),any(),any(),any(),any());
    }

    @Test void sqlUpdatesOnlyIdentityFieldsAndTheExactSourceRoleDatePreservingSubmissionHashAndAllOutcomes() throws Exception {
        var configuration = new Configuration();
        String path = "/mapper/afterreport/AfterReportMapper.xml";
        try (var input = getClass().getResourceAsStream(path)) { new XMLMapperBuilder(input,configuration,path,configuration.getSqlFragments()).parse(); }
        for (Role role : Role.values()) {
            Map<String,Object> params = Map.of("id",71L,"role",role,"date","20261201","lock",true,"member",MEMBER,"stamp",AuditStamp.system());
            String prefix = AfterReportMapper.class.getName()+".";
            String source = configuration.getMappedStatement(prefix+"findNameSource").getBoundSql(params).getSql().replaceAll("\\s+"," ");
            assertThat(source).contains("SHA2(JSON_ARRAY", "FOR UPDATE", "T.SOURCE_REPORT_ID=R.REPORT_ID", "T.BASE_DATE=R.BASE_DATE");
            String report = configuration.getMappedStatement(prefix+"correctReportName").getBoundSql(params).getSql().replaceAll("\\s+"," ");
            assertThat(report).contains("UPDATE "+(role==Role.ORGANIZER?"MANAGER_REPORT":"ACTIVE_REPORT"),"WHERE REPORT_ID=?")
                    .doesNotContain("SUBMISSION_HASH","START_TIME","END_TIME","FIND_CNT","ANSWER","REMARK");
            String activities = configuration.getMappedStatement(prefix+"correctActivityNames").getBoundSql(params).getSql().replaceAll("\\s+"," ");
            assertThat(activities).contains("UPDATE ACTIVE_MSTR", "WHERE SOURCE_REPORT_ID=? AND MANAGER_IND=", role==Role.ORGANIZER?"'Y'":"'N'", "AND BASE_DATE=?", "ACTIVE_TYPE IN ('LB','노방')")
                    .doesNotContain("START_TIME", "END_TIME", "PLACE", "DELETE", "INSERT", "SESSION_KEY");
            String roster = configuration.getMappedStatement(prefix+"nameMembers").getBoundSql(params).getSql();
            assertThat(roster).contains("CAST(E.EMPL_ID AS CHAR)", "MAX(M.EFF_DATE_FROM)", "M.EFF_DATE_TO >= ?");
        }
        assertThat(MyBatisAfterReportRepository.class.getMethod("correctName",NameSource.class,NameMember.class,AuditStamp.class)
                .isAnnotationPresent(org.springframework.transaction.annotation.Transactional.class)).isTrue();
    }
}
