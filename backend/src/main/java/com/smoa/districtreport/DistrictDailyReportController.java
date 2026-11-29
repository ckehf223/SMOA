package com.smoa.districtreport;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.districtreport.DistrictDailyReportData.Report;
import com.smoa.security.CurrentAccount;

@RestController
@RequestMapping("/api/programs/" + DistrictDailyReportService.PROGRAM)
public class DistrictDailyReportController {
    private final DistrictDailyReportService reports;

    public DistrictDailyReportController(DistrictDailyReportService reports) {
        this.reports = reports;
    }

    @GetMapping("/data/report")
    public Report report(@RequestParam(required = false) String date, @RequestParam(required = false) String regionCode,
            @RequestParam(required = false) String districtCode) {
        return reports.report(CurrentAccount.require(), date, regionCode, districtCode);
    }
}
