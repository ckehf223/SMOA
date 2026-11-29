package com.smoa.records;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.common.ApiException;
import com.smoa.dailyevangelism.DailyEvangelismMapper;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.memory.MemoryReferenceRepository;
import com.smoa.scope.ScopeEnforcer;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class ActivityTimeServiceTest {
    private final RecordsMapper mapper = mock(RecordsMapper.class);
    private final DailyEvangelismMapper roster = mock(DailyEvangelismMapper.class);
    private final RecordsService records = mock(RecordsService.class);
    private final ActivityTimeService service = new ActivityTimeService(mapper,roster,records,new ScopeEnforcer(new MemoryReferenceRepository()));
    private final AccessGrant grant = new AccessGrant(new Account("me","test","테스트","pkg","hash",true,1),"pkg",
            "테스트",true,false,Map.of("activities",new ActionPermission(true,true,true,false)),Map.of(),
            DataScope.org(List.of(new DistrictKey("R1","D1"))));

    @Test
    void 활동일_명부와_구역을_검사하고_기존_보고와_연결된_정보를_보존한다() {
        when(records.activitiesAreTimeSegments()).thenReturn(true);
        when(roster.roster(anyMap())).thenReturn(List.of(Map.of("employeeId",101L,"name","가상 활동자","classCode","1","className","1반")));
        var fields = new HashMap<>(Map.of("date","2026-11-28","regionCode","R1","districtCode","D1","classification2","LB",
                "workerId","101","place","가상 장소","startTime","12:15","endTime","13:40"));
        doAnswer(call -> {
            Map<String,Object> row = call.getArgument(0);
            assertThat(row).containsEntry("startTime","1215").containsEntry("endTime","1340")
                    .containsEntry("className","1B").containsEntry("worker","가상 활동자");
            row.put("id",99L);
            return 1;
        }).when(mapper).insertTimeSegment(anyMap());
        assertThat(service.create(grant,fields)).containsEntry("id","99");
        fields.put("workerId","201");
        assertThatThrownBy(() -> service.create(grant,fields)).isInstanceOf(ApiException.class).extracting("code").isEqualTo("INVALID_WORKER");
        fields.put("regionCode","R2");
        assertThatThrownBy(() -> service.create(grant,fields)).isInstanceOf(ApiException.class).extracting("code").isEqualTo("OUT_OF_SCOPE");
        fields.put("revision","previous");
        when(mapper.lockTimeSegment(99)).thenReturn(new HashMap<>(Map.of("id","99","linkedReport",true,"revision","v1","worker","original")));
        when(records.getActivity(grant,"99")).thenReturn(new Activity("99",null,null,Map.of(ActivityField.REGION_CODE,"R1",
                ActivityField.DISTRICT_CODE,"D1"),1L,null,null));
        assertThatThrownBy(() -> service.update(grant,99,fields)).isInstanceOf(ApiException.class).extracting("code").isEqualTo("ACTIVITY_CHANGED");
        fields.put("revision","v1");
        when(mapper.updateTimeSegment(anyMap())).thenAnswer(call -> {
            Map<String,Object> row = call.getArgument(0);
            assertThat(row).containsEntry("worker","original").containsEntry("regionCode","R1").containsEntry("linkedReport",true);
            return 1;
        });
        assertThat(service.update(grant,99,fields)).containsEntry("id","99");
    }
}
