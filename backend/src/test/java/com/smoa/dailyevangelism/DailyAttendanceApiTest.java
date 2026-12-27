package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.io.ByteArrayInputStream;
import java.util.List;
import java.util.Map;

import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.springframework.test.annotation.DirtiesContext;

import com.smoa.support.ApiTestBase;

@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class DailyAttendanceApiTest extends ApiTestBase {
    private static final String API = "/api/programs/dailyEvangelism", DAY = "2026-12-04";
    private static final String SETTINGS = API + "/data/attendance-exclusions";
    private static final String FILTER = "?date=" + DAY + "&regionCode=R1&districtCode=D1";

    @Test void adminCanExcludeAndRestoreWithoutChangingLogsOrConfirmations() throws Exception {
        enableProgramDuringTest("dailyEvangelism");
        var admin = loggedInAdmin();
        var district = loggedIn(createAccount(createPackage("가상 일보 구역",perms("dailyEvangelism",full()),org("R1","D1"))));
        var changes = List.of(new DailyAttendanceService.Change("R1","D1","101",true),
                new DailyAttendanceService.Change("R1","D2","201",true));
        var exclude = new DailyAttendanceService.Request(DAY, changes);
        var activities = Map.of("date",DAY,"regionCode","R1","districtCode","D1","activities",
                List.of(Map.of("employeeId","101","status",1), Map.of("employeeId","102","status",4)));
        district.put(API + "/data/activities", activities).andExpect(status().isOk());
        admin.post(API + "/data/finalize",Map.of("date",DAY,"regionCode","R1")).andExpect(status().isOk());
        district.get(SETTINGS+"?date="+DAY).andExpect(status().isForbidden());
        district.put(SETTINGS, exclude).andExpect(status().isForbidden());
        admin.put(SETTINGS, new DailyAttendanceService.Request(DAY, List.of(changes.getFirst(),
                new DailyAttendanceService.Change("R1","D2","101",true)))).andExpect(status().isBadRequest());
        admin.put(SETTINGS, new DailyAttendanceService.Request(DAY, List.of(changes.getFirst(),changes.getFirst())))
                .andExpect(status().isBadRequest());
        admin.get(SETTINGS+"?date="+DAY).andExpect(status().isOk()).andExpect(jsonPath("$[?(@.excluded == true)]").isEmpty());
        admin.put(SETTINGS, exclude).andExpect(status().isNoContent());
        admin.get(SETTINGS+"?date="+DAY).andExpect(jsonPath("$[?(@.excluded == true)].employeeId",
                org.hamcrest.Matchers.containsInAnyOrder("101","201")));
        district.get(API + "/data/context" + FILTER).andExpect(status().isOk())
                .andExpect(jsonPath("$.confirmed").value(true)).andExpect(jsonPath("$.members.length()").value(2))
                .andExpect(jsonPath("$.excludedMemberCount").value(1)).andExpect(jsonPath("$.members[0].employeeId").value("102"));
        admin.get(API + "/data/context?date=2026-12-05&regionCode=R1&districtCode=D2")
                .andExpect(jsonPath("$.members").isEmpty()).andExpect(jsonPath("$.excludedMemberCount").value(1));
        admin.get(API + "/data/context?date=2026-12-05&regionCode=R2&districtCode=D1")
                .andExpect(jsonPath("$.members.length()").value(1)).andExpect(jsonPath("$.excludedMemberCount").value(0));
        admin.put(API + "/data/activities",activities).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("ATTENDANCE_EXCLUDED"));
        admin.get(API + "/data/summary" + FILTER).andExpect(jsonPath("$.day.activeCount").value(0))
                .andExpect(jsonPath("$.week.activeCount").value(0)).andExpect(jsonPath("$.day.statusCounts['4']").value(1));
        var bytes = admin.get(API + "/export/cumulative?from="+DAY+"&to="+DAY+"&regionCode=R1")
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        try (var workbook = new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
            var text = new StringBuilder();
            workbook.getSheet("활동수").forEach(row -> row.forEach(cell -> text.append(cell.toString())));
            assertThat(text.toString()).contains("가상 활동자 2").doesNotContain("가상 활동자 1");
        }
        admin.put(SETTINGS, new DailyAttendanceService.Request(DAY,List.of(
                new DailyAttendanceService.Change("R1","D1","101",false)))).andExpect(status().isNoContent());
        district.get(API + "/data/context"+FILTER).andExpect(jsonPath("$.confirmed").value(true))
                .andExpect(jsonPath("$.members.length()").value(3)).andExpect(jsonPath("$.members[0].status").value(1));
        admin.get(API + "/data/summary"+FILTER).andExpect(jsonPath("$.day.activeCount").value(1));
        admin.get(SETTINGS+"?date="+DAY).andExpect(jsonPath("$[?(@.excluded == true)].employeeId",
                org.hamcrest.Matchers.contains("201")));
    }
}
