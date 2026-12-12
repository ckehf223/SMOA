package com.smoa.dailyevangelism;

import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.test.annotation.DirtiesContext;
import com.smoa.permission.DataScope;
import com.smoa.support.ApiTestBase;

@DirtiesContext(classMode=DirtiesContext.ClassMode.AFTER_CLASS)
class DailyWriteScopeApiTest extends ApiTestBase {
    private static final String API="/api/programs/dailyEvangelism",DAY="2026-12-11";

    @Test void readAllAndWriteOneDistrictAdvertiseOnlyAllowedActionsAndKeepConfirmationCancellation() throws Exception {
        enableProgramDuringTest("dailyEvangelism");
        var read=createPackage("가상 일보 전체 조회",perms("dailyEvangelism",ro()),DataScope.all());
        var write=createPackage("가상 일보 1구역 작성",perms("dailyEvangelism",rw()),org("R1","D1"));
        var account=createAccount(read).withPackageIds(List.of(read.packageId(),write.packageId()));accounts.update(account);
        var user=loggedIn(account);
        user.get(API+"/data/context?date="+DAY+"&regionCode=R1&districtCode=D1")
                .andExpect(status().isOk()).andExpect(jsonPath("$.writable").value(true));
        user.get(API+"/data/context?date="+DAY+"&regionCode=R1&districtCode=D2")
                .andExpect(status().isOk()).andExpect(jsonPath("$.writable").value(false));
        user.get(API+"/data/confirmations?date="+DAY).andExpect(status().isOk())
                .andExpect(jsonPath("$.regions[0].writable").value(false))
                .andExpect(jsonPath("$.regions[0].districts[0].writable").value(true))
                .andExpect(jsonPath("$.regions[0].districts[1].writable").value(false));
        user.post(API+"/data/confirm",Map.of("date",DAY,"regionCode","R1","districtCode","D2"))
                .andExpect(status().isForbidden());
        var own=Map.of("date",DAY,"regionCode","R1","districtCode","D1");
        user.post(API+"/data/confirm",own).andExpect(status().isOk()).andExpect(jsonPath("$.writable").value(true));
        user.get(API+"/data/context?date="+DAY+"&regionCode=R1&districtCode=D1")
                .andExpect(status().isOk()).andExpect(jsonPath("$.confirmed").value(true)).andExpect(jsonPath("$.writable").value(true));
        user.post(API+"/data/unconfirm",own).andExpect(status().isOk());
        user.get(API+"/data/context?date="+DAY+"&regionCode=R1&districtCode=D1")
                .andExpect(status().isOk()).andExpect(jsonPath("$.confirmed").value(false));
    }
}
