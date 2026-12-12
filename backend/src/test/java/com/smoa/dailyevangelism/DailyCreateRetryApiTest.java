package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.test.annotation.DirtiesContext;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.support.ApiTestBase;

@DirtiesContext(classMode=DirtiesContext.ClassMode.AFTER_CLASS)
class DailyCreateRetryApiTest extends ApiTestBase {
    static final String API="/api/programs/dailyEvangelism",DAY="2026-12-09";
    static Map<String,String> fields(String name,String request) {
        return new HashMap<>(Map.of("date",DAY,"regionCode","R1","districtCode","D1","name",name,
                "employeeId","101","stageCode","CB","findDate",DAY,"requestId",request));
    }
    @Test void createFormRetriesReturnOneDraftAndRejectChangedPayloadsAndAnOutsideDistrict() throws Exception {
        enableProgramDuringTest("dailyEvangelism");
        var user=loggedIn(createAccount(createPackage("가상 재시도 구역",perms("dailyEvangelism",full()),org("R1","D1"))));
        var input=fields("가상 중복 방지","e65abae1-11c2-460a-a4ec-9dc621a45b54");
        var first=user.post(API+"/target-editor/items",input).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String id=new ObjectMapper().readTree(first).path("id").asText();
        user.post(API+"/target-editor/items",input).andExpect(status().isOk()).andExpect(jsonPath("$.id").value(id));
        user.get(API+"/data/context?date="+DAY+"&regionCode=R1&districtCode=D1")
                .andExpect(status().isOk()).andExpect(jsonPath("$.pendingChanges.length()").value(1));
        var changed=new HashMap<>(input);changed.put("name","가상 변경된 응답");
        user.post(API+"/target-editor/items",changed).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("REPORT_CREATE_REQUEST_CHANGED"));
        changed.put("districtCode","D2");changed.put("employeeId","201");
        user.post(API+"/target-editor/items",changed).andExpect(status().isForbidden());
        assertThat(id).startsWith("-");
    }
    @Test void typedCreateEndpointAlsoPreservesTheRequestKeyAcrossRetries() throws Exception {
        enableProgramDuringTest("dailyEvangelism");
        var user=loggedIn(createAccount(createPackage("가상 API 재시도 구역",perms("dailyEvangelism",full()),org("R1","D1"))));
        var input=fields("가상 API 한 번 등록","a2e28766-f030-4566-85fa-b56b0f647630");
        String day="2026-12-10";
        input.put("date",day);input.put("findDate",day);
        var first=user.post(API+"/data/targets",input).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String id=new ObjectMapper().readTree(first).path("id").asText();
        user.post(API+"/data/targets",input).andExpect(status().isOk()).andExpect(jsonPath("$.id").value(id));
        user.get(API+"/data/context?date="+day+"&regionCode=R1&districtCode=D1")
                .andExpect(status().isOk()).andExpect(jsonPath("$.pendingChanges.length()").value(1));
    }
}
