package com.smoa.dailyevangelism;

import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import java.util.Map;
import org.junit.jupiter.api.Test;
import com.smoa.support.ApiTestBase;
import com.fasterxml.jackson.databind.ObjectMapper;

@org.springframework.test.annotation.DirtiesContext(classMode=org.springframework.test.annotation.DirtiesContext.ClassMode.AFTER_CLASS)
class DailyDeletionApiTest extends ApiTestBase {
    @Test void endpointsEnforceProgramScopeAndFinalAdminAndCannotBeBypassedWithDraftDelete() throws Exception {
        enableProgramDuringTest("dailyEvangelism");
        var user=createAccount(createPackage("가상 상신 구역",perms("dailyEvangelism",rw()),org("R1","D1")));
        var session=loggedIn(user);
        var body=Map.of("date","2026-12-04","regionCode","R1","districtCode","D1","name","가상 API 신규",
                "employeeId","101","stageCode","CB","findDate","2026-12-04","type1","GC","type2","노방");
        var json=new ObjectMapper();
        var created=json.readTree(session.post("/api/programs/dailyEvangelism/data/targets",body).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        String person=created.get("id").asText();
        var request=Map.of("date","2026-12-04","regionCode","R1","districtCode","D1","reason","가상 중복 신규 확인");
        session.post("/api/programs/dailyEvangelism/data/targets/"+person+"/deletion-requests",request)
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("REPORT_ADMIN_REQUIRED"));
        var submitted=json.readTree(loggedInAdmin().post("/api/programs/dailyEvangelism/data/targets/"+person+"/deletion-requests",request)
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("PENDING"))
                .andReturn().getResponse().getContentAsString());
        String id=submitted.get("id").asText();
        session.delete("/api/programs/dailyEvangelism/data/targets/"+person+"/draft?date=2026-12-04&regionCode=R1&districtCode=D1")
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DELETE_APPROVAL_REQUIRED"));
        var review=Map.of("decision","APPROVE","note","가상 검토");
        session.post("/api/programs/dailyEvangelism/data/deletion-requests/"+id+"/review",review).andExpect(status().isForbidden());
        loggedInAdmin().post("/api/programs/dailyEvangelism/data/deletion-requests/"+id+"/review",review)
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("FINAL_ADMIN_REQUIRED"));
        var other=createAccount(createPackage("가상 다른 구역",perms("dailyEvangelism",rw()),org("R1","D2")));
        loggedIn(other).get("/api/programs/dailyEvangelism/data/deletion-requests/"+id).andExpect(status().isForbidden());
        var reader=createAccount(createPackage("가상 읽기 전용",perms("dailyEvangelism",ro()),org("R1","D1")));
        loggedIn(reader).post("/api/programs/dailyEvangelism/data/targets/"+person+"/deletion-requests",request).andExpect(status().isForbidden());
        session.get("/api/programs/dailyEvangelism/data/deletion-requests/"+id)
                .andExpect(status().isForbidden());
        loggedInAdmin().get("/api/programs/dailyEvangelism/data/deletion-requests/"+id)
                .andExpect(status().isOk()).andExpect(jsonPath("$.request.status").value("PENDING"))
                .andExpect(jsonPath("$.request.fingerprint").doesNotExist());
    }
}
