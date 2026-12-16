package com.smoa.analytics;

import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.security.CurrentAccount;

@RestController
@Profile({"local", "prod"})
public class GrowthController {
    private final PerformanceService service;

    public GrowthController(PerformanceService service) {
        this.service = service;
    }

    @GetMapping("/api/programs/{program:regionData|memberData|classData}/data/growth")
    public PerformanceService.Growth read(@PathVariable String program, @RequestParam(defaultValue = "week") String period,
            @RequestParam(required = false) String anchor, @RequestParam(required = false) String regionCode,
            @RequestParam(required = false) String districtCode, @RequestParam(required = false) String className,
            @RequestParam(required = false) String classification, @RequestParam(required = false) String employment,
            @RequestParam(required = false) String member, @RequestParam(required = false) Integer ageFrom,
            @RequestParam(required = false) Integer ageTo, @RequestParam(defaultValue = "false") boolean ageUnknown) {
        return service.growth(CurrentAccount.require(), program, period, anchor, regionCode, districtCode, className,
                classification, employment, member, ageFrom, ageTo, ageUnknown);
    }
}
