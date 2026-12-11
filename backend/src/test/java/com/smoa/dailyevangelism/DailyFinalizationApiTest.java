package com.smoa.dailyevangelism;

import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.test.annotation.DirtiesContext;
import com.smoa.support.ApiTestBase;

@DirtiesContext(classMode=DirtiesContext.ClassMode.AFTER_CLASS)
class DailyFinalizationApiTest extends ApiTestBase {
    private static final String API="/api/programs/dailyEvangelism";
    @Test void districtAndAdminCompleteReopenAndExportTheWholeDayWithServerSideLocks() throws Exception {
        enableProgramDuringTest("dailyEvangelism");
        var district=loggedIn(createAccount(createPackage("가상 확정 구역",perms("dailyEvangelism",full()),org("R1","D1"))));
        var admin=loggedInAdmin();
        var first=Map.of("date","2026-12-04","regionCode","R1","districtCode","D1");
        var second=Map.of("date","2026-12-04","regionCode","R1","districtCode","D2");
        var region=Map.of("date","2026-12-04","regionCode","R1");
        district.get(API+"/data/summary?date=2026-12-04&regionCode=R1&districtCode=D1")
            .andExpect(status().isOk()).andExpect(jsonPath("$.day").exists()).andExpect(jsonPath("$.week").doesNotExist());
        district.post(API+"/data/confirm",second).andExpect(status().isForbidden());
        district.post(API+"/data/confirm",first).andExpect(status().isOk()).andExpect(jsonPath("$.confirmed").value(true));
        district.get(API+"/data/confirmations?date=2026-12-04").andExpect(status().isOk())
            .andExpect(jsonPath("$.regions.length()").value(1)).andExpect(jsonPath("$.regions[0].districts.length()").value(1))
            .andExpect(jsonPath("$.regions[0].districts[0].confirmed").value(true));
        district.put(API+"/data/activities",Map.of("date","2026-12-04","regionCode","R1","districtCode","D1","activities",java.util.List.of()))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("REPORT_CONFIRMED"));
        district.post(API+"/data/finalize",region).andExpect(status().isForbidden());
        admin.post(API+"/data/finalize",region).andExpect(status().isOk())
            .andExpect(jsonPath("$.regions[0].finalized").value(true))
            .andExpect(jsonPath("$.regions[0].districts[1].confirmed").value(true));
        admin.put(API+"/data/activities",Map.of("date","2026-12-04","regionCode","R1","districtCode","D1",
                "activities",java.util.List.of(Map.of("employeeId","101","status",2))))
            .andExpect(status().isOk()).andExpect(jsonPath("$.confirmed").value(true));
        district.get(API+"/data/context?date=2026-12-04&regionCode=R1&districtCode=D1")
            .andExpect(status().isOk()).andExpect(jsonPath("$.confirmed").value(true))
            .andExpect(jsonPath("$.members[0].status").value(2));
        district.put(API+"/data/activities",Map.of("date","2026-12-04","regionCode","R1","districtCode","D1","activities",java.util.List.of()))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("REPORT_CONFIRMED"));
        district.post(API+"/data/unconfirm",first).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("REPORT_FINALIZED"));
        admin.get(API+"/export/cumulative?from=2026-12-04&to=2026-12-04").andExpect(status().isOk())
            .andExpect(content().contentType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"));
        district.get(API+"/export/cumulative?from=2026-12-04&to=2026-12-04").andExpect(status().isForbidden());
        district.post(API+"/data/unfinalize",region).andExpect(status().isForbidden());
        admin.post(API+"/data/unfinalize",region).andExpect(status().isOk());
        district.post(API+"/data/unconfirm",first).andExpect(status().isOk());
        district.put(API+"/data/activities",Map.of("date","2026-12-04","regionCode","R1","districtCode","D1","activities",java.util.List.of()))
            .andExpect(status().isOk()).andExpect(jsonPath("$.confirmed").value(false));
    }
}
