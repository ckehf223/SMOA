package com.smoa.organization;

import static com.smoa.organization.OrganizationPlan.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import org.springframework.http.MediaType;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import com.smoa.security.AccountAuthentication;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.IntStream;
import java.util.stream.Collectors;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.organization.persistence.ReorganizationMapper;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.District;
import com.smoa.reference.DistrictCalendar;
import com.smoa.reference.ReferenceRepository;

class ReorganizationServiceTest {
    private final LocalDate day = DistrictCalendar.today().plusDays(3);
    private final String start = day.format(DateTimeFormatter.BASIC_ISO_DATE);
    private final String end = day.minusDays(1).format(DateTimeFormatter.BASIC_ISO_DATE);
    private final ReorganizationMapper mapper = mock(ReorganizationMapper.class);
    private final RecordsMapper records = mock(RecordsMapper.class);
    private final ReferenceRepository refs = mock(ReferenceRepository.class);
    private final List<String> plans = new ArrayList<>();
    private final List<Map<String,Object>> roster = new ArrayList<>();
    private final AccessGrant admin = grant("tester",DataScope.all(),true,true);
    private ReorganizationService service;
    private OrganizationSchedules schedules;
    private Plan plan;

    private static AccessGrant grant(String id,DataScope scope,boolean write,boolean people) {
        var account = mock(Account.class);
        when(account.id()).thenReturn(id);
        var access = new ActionPermission(true,true,write,false);
        return new AccessGrant(account,"p","p",true,false,Map.of("organization",access,
                "people",people ? access : ActionPermission.NONE),Map.of(),scope);
    }

    private List<Map<String,Object>> rows(String at) {
        return roster.stream().filter(r -> r.get("starts").toString().compareTo(at)<=0
                && r.get("ends").toString().compareTo(at)>=0).toList();
    }

    @BeforeEach void init() {
        var library = mock(LibraryContext.class);
        when(library.id()).thenReturn("TEST");
        var json = new ObjectMapper().findAndRegisterModules();
        var districts = IntStream.rangeClosed(1,10).mapToObj(i ->
                new District(new DistrictKey("R","D"+i),i+"구역",true)).toList();
        for (int i=1;i<=10;i++) roster.add(new HashMap<>(Map.of("id",String.valueOf(i),"name","가상"+i,
                "starts","20200101","ends",i==8?"20991231":"99991231","title","L","classCode","A",
                "district","D"+i,"version","v1")));
        when(mapper.plans("TEST")).thenReturn(plans);
        schedules = new OrganizationSchedules(mapper,library,new DistrictCalendar(List.of()),json);
        when(refs.districtsOn(any())).thenAnswer(i -> schedules.calendar().apply(districts,i.getArgument(0)));
        when(refs.activeDistrictsOn(any())).thenAnswer(i -> refs.districtsOn(i.getArgument(0))
                .stream().map(District::key).collect(Collectors.toSet()));
        when(refs.displayCodes("PS02")).thenReturn(Map.of("A","1반","B","2반"));
        when(refs.displayCodes("PS01")).thenReturn(Map.of("L","구역장","M","구역원"));
        when(mapper.lockDistricts("R")).thenReturn(districts.stream().map(d -> d.key().districtCode()).toList());
        when(mapper.roster(anyMap())).thenAnswer(i -> rows(i.<Map<String,String>>getArgument(0).get("at")));
        when(mapper.targetCounts(anyMap())).thenAnswer(i -> rows(i.<Map<String,String>>getArgument(0).get("at")).stream()
                .map(r -> Map.of("id",r.get("id"),"district",r.get("district"),"amount",12L)).toList());
        when(mapper.closePeriod(anyMap())).thenAnswer(i -> {
            Map<String,Object> params=i.getArgument(0);
            var row=roster.get(Integer.parseInt(params.get("id").toString())-1);
            assertThat(params).containsEntry("starts",row.get("starts")).containsEntry("source",row.get("district"))
                    .containsEntry("before",end).containsEntry("ends",row.get("ends")).containsEntry("version",row.get("version"));
            row.put("ends",end);
            return 1;
        });
        when(mapper.copyPeriod(anyMap())).thenAnswer(i -> {
            Map<String,Object> params=i.getArgument(0);
            var row=new HashMap<>(roster.get(Integer.parseInt(params.get("id").toString())-1));
            row.put("starts",params.get("day"));
            for (var key:List.of("ends","district","classCode","title")) row.put(key,params.get(key));
            roster.add(row);
            return 1;
        });
        when(mapper.insertPlan(anyMap())).thenAnswer(i -> {
            Map<String,Object> params=i.getArgument(0);
            assertThat(params).containsEntry("key","ORG2_"+start+"_R");
            plans.add(params.get("value").toString());
            return 1;
        });
        service = new ReorganizationService(mapper,records,refs,schedules,library,json);
        plan = proposed(service.load(admin,"R",day));
    }

    private Plan proposed(Board board) {
        var labels=board.areas().stream().map(a -> switch(a.code()) {
            case "D8" -> new Label("D8",a.name(),true);
            case "D9" -> new Label("D9","8구역",false);
            case "D10" -> new Label("D10","9구역",false);
            default -> new Label(a.code(),a.name(),false);
        }).toList();
        return new Plan("R",day,board.revision(),labels,board.members().stream()
                .map(m -> m.id().equals("8") ? new Assignment("8","D10","B","M")
                        : new Assignment(m.id(),m.district(),m.classCode(),m.title())).toList());
    }

    private Plan adjust(List<Label> labels,List<Assignment> members) {
        return new Plan("R",day,plan.revision(),labels,members);
    }
    private Plan person(Assignment assignment) {
        var people=new ArrayList<>(plan.members());
        people.set(7,assignment);
        return adjust(plan.areas(),people);
    }
    private Confirm confirm() { return new Confirm(plan,service.preview(admin,plan).ticket(),day+" 개편"); }

    @Test void onlyChangedPersonGetsANewPeriodAndLabelHistoryUsesStableKeys() {
        var confirm=confirm();
        assertThat(plans).isEmpty();
        verifyNoInteractions(records);
        verify(mapper,never()).closePeriod(anyMap());
        var checked=service.apply(admin,confirm);
        assertThat(checked.entry().renames()).hasSize(3);
        assertThat(checked.entry().movements()).hasSize(1);
        assertThat(checked.totals()).hasSize(9).contains(new Total("D9","8구역",1,12L),new Total("D10","9구역",2,24L));
        assertThat(checked.totals().stream().mapToLong(Total::targets).sum()).isEqualTo(120L);
        assertThat(refs.districtsOn(day.minusDays(1))).hasSize(10).extracting(District::name).contains("10구역");
        assertThat(refs.districtsOn(day)).hasSize(9).extracting(District::name).doesNotContain("10구역");
        assertThat(rows(end)).hasSize(10);
        assertThat(rows(start)).hasSize(10);
        assertThat(roster).hasSize(11);
        assertThat(roster.get(7)).containsEntry("ends",end).containsEntry("district","D8").containsEntry("title","L");
        assertThat(roster.getLast()).containsEntry("starts",start).containsEntry("ends","20991231")
                .containsEntry("district","D10").containsEntry("title","M").containsEntry("classCode","B").containsEntry("id","8");
        assertThat(plans).hasSize(1).allMatch(p -> !p.contains("가상"));
        assertThat(schedules.entries()).containsExactly(checked.entry());
        assertThat(service.load(admin,"R",day).blockers()).isNotEmpty();
        assertThatThrownBy(() -> service.apply(admin,confirm)).hasMessageContaining("다시 검증");
        verify(mapper,times(1)).copyPeriod(anyMap());
    }

    @Test void personnelOnlyPlanMarksTheTrendBoundaryAndDoesNotDiscloseCounts() {
        var limited=grant("planner",DataScope.all(),true,false);
        var labels=IntStream.rangeClosed(1,10).mapToObj(n -> new Label("D"+n,n+"구역",false)).toList();
        plan=adjust(labels,plan.members());
        var review=service.preview(limited,plan);
        assertThat(review.checked().totals()).allMatch(t -> t.targets()==null);
        assertThat(service.apply(limited,new Confirm(plan,review.ticket(),day+" 개편")).totals())
                .allMatch(t -> t.targets()==null);
        assertThat(schedules.changedBetween("R",day.minusDays(1),day)).isTrue();
        assertThat(schedules.changedBetween("R",day,day.plusDays(1))).isFalse();
        assertThat(schedules.changedBetween("OTHER",day.minusDays(1),day)).isFalse();
        assertThat(refs.districtsOn(day)).hasSize(10);
    }

    @Test void renameOnlyDoesNotTouchMembershipOrTargetRecords() {
        var labels=new ArrayList<>(plan.areas());
        for(int i=7;i<10;i++) labels.set(i,new Label("D"+(i+1),(i+1)+"팀",false));
        plan=adjust(labels,person(new Assignment("8","D8","A","L")).members());
        var checked=service.apply(admin,confirm());
        assertThat(checked.entry().movements()).isEmpty();
        assertThat(schedules.entries().getFirst().movements()).isEmpty();
        verify(mapper,never()).closePeriod(anyMap());
        verify(mapper,never()).copyPeriod(anyMap());
        assertThat(refs.districtsOn(day).get(7).name()).isEqualTo("8팀");
    }

    @Test void rejectsInvalidPlansDatesAndMissingPeopleBeforeWriting() {
        var duplicate=new ArrayList<>(plan.areas());
        duplicate.set(8,new Label("D9","9 구역",false));
        for (var bad:List.of(adjust(duplicate,plan.members()),adjust(plan.areas(),plan.members().subList(1,10)),
                person(new Assignment("8","D8","B","M")),person(new Assignment("8","D10","A","L")),
                person(new Assignment("8","D10","unknown","M")),person(new Assignment("7","D10","A","M")),
                person(new Assignment("8","outside","B","M")),person(new Assignment("11","D10","B","M")))) {
            assertThatThrownBy(() -> service.preview(admin,bad)).isInstanceOf(ApiException.class);
        }
        assertThatThrownBy(() -> service.load(admin,"R",DistrictCalendar.today().minusDays(1))).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> service.load(admin,"X",day)).isInstanceOf(ApiException.class);
        verifyNoInteractions(records);
    }

    @Test void controllerAcceptsTheIsoDateAndTheExactWebPayload() throws Exception {
        var json=new ObjectMapper().findAndRegisterModules()
                .disable(com.fasterxml.jackson.databind.SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
        var mvc=MockMvcBuilders.standaloneSetup(new ReorganizationController(service))
                .setMessageConverters(new org.springframework.http.converter.json.MappingJackson2HttpMessageConverter(json))
                .build();
        String path="/api/programs/organization/data/reorganization";
        SecurityContextHolder.getContext().setAuthentication(new AccountAuthentication(admin));
        try {
            mvc.perform(get(path).param("region","R").param("day",day.toString()))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.day").value(day.toString()))
                    .andExpect(jsonPath("$.revision").value(plan.revision()));
            var result=mvc.perform(post(path+"/preview").contentType(MediaType.APPLICATION_JSON)
                    .content(json.writeValueAsBytes(plan))).andExpect(status().isOk())
                    .andExpect(jsonPath("$.checked.totals.length()").value(9)).andReturn();
            verifyNoInteractions(records);
            String ticket=json.readTree(result.getResponse().getContentAsByteArray()).path("ticket").asText();
            mvc.perform(post(path+"/apply").contentType(MediaType.APPLICATION_JSON)
                    .content(json.writeValueAsBytes(new Confirm(plan,ticket,day+" 개편"))))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.entry.movements[0].destination").value("D10"));
        } finally {
            SecurityContextHolder.clearContext();
        }
    }

    @Test void staleDataAndNewReportOrReservationBlockWrites() {
        var input=confirm();
        roster.get(6).put("version","v2");
        assertThatThrownBy(() -> service.apply(admin,input)).hasMessageContaining("바뀌었습니다");
        roster.get(6).put("version","v1");
        var second=confirm();
        when(mapper.reportConflicts(anyMap())).thenReturn(1);
        assertThatThrownBy(() -> service.apply(admin,second)).hasMessageContaining("일보");
        when(mapper.reportConflicts(anyMap())).thenReturn(0);
        when(mapper.futurePeriods(anyMap())).thenReturn(1);
        assertThatThrownBy(() -> service.preview(admin,plan)).hasMessageContaining("소속 기간");
        when(mapper.futurePeriods(anyMap())).thenReturn(0);
        roster.get(7).put("overlap",1);
        assertThatThrownBy(() -> service.preview(admin,plan)).hasMessageContaining("겹치는");
        verify(mapper,never()).closePeriod(anyMap());
        assertThat(plans).isEmpty();
    }

    @Test void scopeTicketAndExactConfirmationAreRequired() {
        var input=confirm();
        for (var denied:List.of(grant("org",DataScope.org(Set.of(new DistrictKey("R","D8"))),true,true),
                grant("viewer",DataScope.all(),false,true))) {
            assertThatThrownBy(() -> service.load(denied,"R",day)).hasMessageContaining("권한");
            assertThatThrownBy(() -> service.preview(denied,plan)).hasMessageContaining("권한");
            assertThatThrownBy(() -> service.apply(denied,input)).hasMessageContaining("권한");
        }
        assertThatThrownBy(() -> service.apply(grant("other",DataScope.all(),true,true),input)).hasMessageContaining("다시 검증");
        assertThatThrownBy(() -> service.apply(admin,new Confirm(plan,input.ticket(),""))).hasMessageContaining("문구");
        var tampered=person(new Assignment("8","D9","B","M"));
        assertThatThrownBy(() -> service.apply(admin,new Confirm(tampered,input.ticket(),input.confirmation()))).hasMessageContaining("다시 검증");
        verifyNoInteractions(records);
    }

    @Test void orphanOnClosingDistrictIsNotLostEvenWithoutTargetReadPermission() {
        doReturn(List.of(Map.of("district","D8","amount",1L))).when(mapper).targetCounts(anyMap());
        var limited=grant("limited",DataScope.all(),true,false);
        var board=service.load(limited,"R",day);
        assertThat(board.members()).allMatch(m -> m.targets()==null);
        assertThat(board.areas()).allMatch(a -> a.unmatched()==null);
        for (var actor:List.of(admin,limited)) {
            var request=proposed(service.load(actor,"R",day));
            assertThatThrownBy(() -> service.preview(actor,request)).hasMessageContaining("대상자");
        }
        verifyNoInteractions(records);
    }

    @Test void failedCopyRollsBackTheWholeTransaction() {
        var input=confirm();
        doReturn(0).when(mapper).copyPeriod(anyMap());
        var tx=mock(PlatformTransactionManager.class);
        var status=mock(TransactionStatus.class);
        when(tx.getTransaction(any())).thenReturn(status);
        var factory=new ProxyFactory(service);
        var advice=new TransactionInterceptor();
        advice.setTransactionManager(tx);
        advice.setTransactionAttributeSource(new AnnotationTransactionAttributeSource());
        factory.addAdvice(advice);
        var transactional=(ReorganizationService)factory.getProxy();
        assertThatThrownBy(() -> transactional.apply(admin,input)).isInstanceOf(ApiException.class);
        verify(tx).rollback(status);
        verify(tx,never()).commit(any());
        verify(mapper,never()).insertPlan(anyMap());
    }

    @Test void inconsistentResultAfterScheduleInsertionPreventsCommit() {
        var input=confirm();
        doAnswer(i -> {
            roster.removeLast();
            plans.add(i.<Map<String,String>>getArgument(0).get("value"));
            return 1;
        }).when(mapper).insertPlan(anyMap());
        assertThatThrownBy(() -> service.apply(admin,input)).isInstanceOf(ApiException.class);
    }
}
