package com.smoa.dailyevangelism;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.security.CurrentAccount;

@RestController
@RequestMapping("/api/programs/"+DailyEvangelismRules.PROGRAM)
public class DailyReportTextController {
    private final DailyReportTextService reports;
    public DailyReportTextController(DailyReportTextService reports) { this.reports=reports; }

    @GetMapping("/data/text-report")
    public DailyReportTextService.Report report(@RequestParam(required=false) String date,@RequestParam String regionCode) {
        return reports.report(CurrentAccount.require(),date,regionCode);
    }
}
