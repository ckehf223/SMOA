package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.Mockito.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;
import com.smoa.access.AccessGrant;
import com.smoa.config.LibraryContext;
import com.smoa.dailyevangelism.DailyEvangelismData.*;
import com.smoa.permission.*;
import com.smoa.reference.ReferenceRepository;
import com.smoa.reference.memory.MemoryReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

class ActivityRosterOrderTest {
    private static final LocalDate DAY=LocalDate.of(2026,12,14);
    private static final DistrictKey KEY=new DistrictKey("R1","D1");
    private static List<Employee> staff() {
        return List.of(new Employee(8,"나일반","1반",null),new Employee(5,"가부구역장","1반","부구역장"),
                new Employee(3,"다교관","2반","교관"),new Employee(2,"나서기","3반","서기"),
                new Employee(7,"가일반","2반","구역원"),new Employee(1,"가심방","3반","심방교관"),
                new Employee(6,"하구역장","2반","구역장"));
    }
    private static AccessGrant grant() {
        return new AccessGrant(null,"p","p",true,false,Map.of("dailyEvangelism",new ActionPermission(true,true,true,true)),
                Map.of(),DataScope.org(List.of(KEY)));
    }

    @Test void roleThenKoreanNameOverridesClassAndOldManualSort() {
        assertThat(staff().stream().sorted(ActivityRosterOrder.employees()).map(Employee::id)).containsExactly(6L,1L,2L,3L,5L,7L,8L);
        assertThat(staff().stream().map(row->new RecordedActivity(DAY,row.id(),row.name(),row.className(),1,row.titleName()))
                .sorted(ActivityRosterOrder.activities()).map(RecordedActivity::employeeId)).containsExactly(6L,1L,2L,3L,5L,7L,8L);
        assertThat(List.of(new Employee(42,"동명","1반","교관"),new Employee(41,"동명","3반","서기"))
                .stream().sorted(ActivityRosterOrder.employees()).map(Employee::id)).containsExactly(41L,42L);
    }

    @Test void liveAndPreviouslyFrozenMemberListsUseTheSameRoleOrderWithoutARegionalLeader() {
        var employees=new java.util.ArrayList<>(staff());employees.add(new Employee(99,"가상지역장","1반","지역장"));
        var repo=new MemoryDailyEvangelismRepository(){@Override public List<Employee> roster(DistrictKey district,LocalDate date){return employees;}};
        var reference=new MemoryReferenceRepository();var service=new DailyEvangelismService(repo,reference,new ScopeEnforcer(reference),org.mockito.Mockito.mock(com.smoa.crypto.ContactVault.class));
        var current=service.context(grant(),DAY.toString(),"R1","D1");
        assertThat(current.members()).extracting(Member::employeeId).containsExactly("6","1","2","3","5","7","8");
        var unsorted=employees.stream().map(row->new Member(Long.toString(row.id()),row.name(),row.className(),null)).toList();
        repo.confirm(KEY,DAY,new Snapshot(unsorted,List.of(),List.of(),List.of(),Map.of()),com.smoa.audit.AuditStamp.system());
        assertThat(service.context(grant(),DAY.toString(),"R1","D1").members()).extracting(Member::employeeId)
                .containsExactly("6","1","2","3","5","7","8");
    }

    @Test void databaseRoleNamesAndClassNamesAreReadAndBothRosterQueriesShareTheRoleRanks() throws Exception {
        var configuration=new Configuration();String resource="mapper/dailyevangelism/DailyEvangelismMapper.xml";
        try(var input=getClass().getClassLoader().getResourceAsStream(resource)) {
            new XMLMapperBuilder(input,configuration,resource,configuration.getSqlFragments()).parse();
        }
        for(String statement:List.of("roster","activity")) {
            var sql=configuration.getMappedStatement(DailyEvangelismMapper.class.getName()+"."+statement,false)
                    .getBoundSql(Map.of("regionCode","L3","districtCode","G1","from","20261214","to","20261214","rosterSort",true))
                    .getSql().replaceAll("\\s+"," ");
            assertThat(sql).contains("t.PATTERN_ID = 'PS01'","COALESCE(t.CODE_NAME_HAN,r.TITLE_CODE) AS titleName",
                    "WHEN '구역장' THEN 0 WHEN '서기' THEN 1 WHEN '지역서기' THEN 1 WHEN '심방교관' THEN 1 WHEN '교관' THEN 1",
                    "WHEN '부구역장' THEN 2 ELSE 3 END, r.EMPL_NAME_HAN, r.EMPL_ID")
                    .doesNotContain("ROSTER_SORT_NO");
            assertThat(sql).contains("<> '지역장'");
        }
        var mapper=mock(DailyEvangelismMapper.class);var library=mock(LibraryContext.class);when(library.id()).thenReturn("fixture");
        when(mapper.roster(anyMap())).thenReturn(staff().stream().map(row->Map.<String,Object>of("employeeId",row.id(),"name",row.name(),
                "className",row.className(),"titleName",java.util.Objects.toString(row.titleName(),""))).toList());
        var repo=new MyBatisDailyEvangelismRepository(mapper,library,mock(ReferenceRepository.class),null,null,null,event -> {});
        assertThat(repo.roster(KEY,DAY)).extracting(Employee::id).containsExactly(6L,1L,2L,3L,5L,7L,8L);
    }

    @Test void numericDistrictOrderAndTheFixedLeaderAreExportOnly() {
        var groups=List.of(group("G10","10구역"),group("G2","2구역"),group("G1","1구역"));
        assertThat(ActivityRosterOrder.sortedGroups(groups)).extracting(group->group.district().districtCode()).containsExactly("G1","G2","G10");
        assertThat(ActivityRosterOrder.regionalLeader(groups)).isEqualTo(new ActivityRosterOrder.ExportLeader("3지역","지역장가편","1","김신영",1));
        assertThat(ActivityRosterOrder.regionalLeader(List.of(new DailyEvangelismWorkbook.Input(
                new DistrictOption("R1","D1","1구역","가상지역"),List.of(),List.of(),Map.of())))).isNull();
    }
    private DailyEvangelismWorkbook.Input group(String code,String name) {
        return new DailyEvangelismWorkbook.Input(new DistrictOption("L3",code,name,"3지역"),List.of(),List.of(),Map.of());
    }
}
