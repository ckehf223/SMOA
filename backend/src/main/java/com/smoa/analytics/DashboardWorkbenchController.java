package com.smoa.analytics;

import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import com.smoa.security.CurrentAccount;

@RestController
@Profile({"local", "prod"})
public class DashboardWorkbenchController {
    private final DashboardWorkbench service;

    public DashboardWorkbenchController(DashboardWorkbench service) { this.service = service; }

    @GetMapping("/api/programs/dashboard/data/workbench")
    public DashboardWorkbench.Result read(@RequestParam String from, @RequestParam String to,
            @RequestParam(defaultValue = "week") String unit,
            @RequestParam(required = false) String regionCode, @RequestParam(required = false) String districtCode) {
        return service.read(CurrentAccount.require(), from, to, unit, regionCode, districtCode);
    }
}
