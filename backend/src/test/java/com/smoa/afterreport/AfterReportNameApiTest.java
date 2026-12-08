package com.smoa.afterreport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import com.smoa.support.ApiTestBase;

class AfterReportNameApiTest extends ApiTestBase {
    private Map<String,Object> body(boolean organizer) {
        var body = new HashMap<String,Object>();
        body.put("date","2026-12-01");body.put("slot","1타임");body.put("regionCode","R1");body.put("districtCode","D1");
        body.put("name","가상 오타명");body.put("location","군자");body.put("timeRanges",List.of(Map.of("start","09:00","end","10:00")));body.put("findings",2);
        if(organizer){body.put("headcount",3);body.put("organizerChecklist",List.of(true,false,true,false));}
        else body.put("participantScores",List.of(1,2,3,2));
        return body;
    }
    @Test void correctionUsesExistingRoleWritePermissionEvenWhenOpenedFromReadOnlyAnalysis() throws Exception {
        for(boolean organizer:List.of(true,false)) {
            String program=organizer?"afterOrganizer":"afterParticipant";
            enableProgramDuringTest(program);enableProgramDuringTest("afterAll");
            var actor=loggedIn(createAccount(createPackage("correction",perms("afterAll",ro(),program,rw()),org("R1","D1"))));
            String base="/api/programs/"+program;
            String id=actor.json(actor.post(base+"/items",body(organizer)).andExpect(status().isOk())).get("id").asText();
            String url=base+"/items/"+id;
            var options=actor.json(actor.get(url+"/name-options").andExpect(status().isOk()));
            assertThat(options.get("members")).hasSize(2);
            var request=Map.of("memberId","2","revision",options.get("source").get("revision").asText());
            actor.postWithoutCsrf(url+"/name",request).andExpect(status().isForbidden());
            var forged=new HashMap<String,Object>(request);forged.put("name","임의 이름");
            actor.post(url+"/name",forged).andExpect(status().isBadRequest());
            actor.post(url+"/name",request).andExpect(status().isOk()).andExpect(jsonPath("$.name").value("가상 활동자"))
                    .andExpect(jsonPath("$.activityRows").value(1)).andExpect(jsonPath("$.id").value(id));
            actor.post(url+"/name",request).andExpect(status().isConflict());
            actor.get(url+"/name-options").andExpect(jsonPath("$.source.name").value("가상 활동자"));
            actor.get("/api/programs/afterAll/page?from=2026-12-01&to=2026-12-01").andExpect(status().isOk());
        }
    }
    @Test void analysisReadPermissionAloneDoesNotGrantNameMutationOrRosterAccess() throws Exception {
        enableProgramDuringTest("afterAll");enableProgramDuringTest("afterParticipant");
        var reader=loggedIn(createAccount(createPackage("reader",perms("afterAll",ro(),"afterParticipant",ro()),org("R1","D1"))));
        reader.get("/api/programs/afterParticipant/items/1/name-options").andExpect(status().isForbidden());
        reader.post("/api/programs/afterParticipant/items/1/name",Map.of("memberId","2","revision","fake")).andExpect(status().isForbidden());
        reader.post("/api/programs/afterAll/items/1/name",Map.of("memberId","2","revision","fake")).andExpect(status().isForbidden());
    }
}
