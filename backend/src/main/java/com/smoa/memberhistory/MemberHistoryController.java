package com.smoa.memberhistory;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;

import org.springframework.context.annotation.Profile;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.analytics.AnalyticsService.DistrictOption;
import com.smoa.common.ApiException;
import com.smoa.program.ProgramAction;
import com.smoa.security.CurrentAccount;

@RestController
@Profile({"local", "prod"})
@RequestMapping("/api/programs")
public class MemberHistoryController {
    private final MemberHistoryService history;

    public MemberHistoryController(MemberHistoryService history) {
        this.history = history;
    }

    @GetMapping("/memberData/data/full-time")
    public MemberHistoryService.FullTime fullTime(@RequestParam(required = false) String anchor,
            @RequestParam(required = false) String regionCode, @RequestParam(required = false) String districtCode,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) Integer ageFrom, @RequestParam(required = false) Integer ageTo,
            @RequestParam(defaultValue = "false") boolean ageUnknown) {
        return history.fullTime(CurrentAccount.require(), anchor, regionCode, districtCode, search, ageFrom, ageTo, ageUnknown);
    }

    @GetMapping("/memberData/export/full-time.xlsx")
    public ResponseEntity<byte[]> export(@RequestParam(required = false) String anchor,
            @RequestParam(required = false) String regionCode, @RequestParam(required = false) String districtCode,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) Integer ageFrom, @RequestParam(required = false) Integer ageTo,
            @RequestParam(defaultValue = "false") boolean ageUnknown) throws IOException {
        var grant = CurrentAccount.require();
        if (!grant.canAll(MemberHistoryService.MEMBER, ProgramAction.ACCESS, ProgramAction.READ, ProgramAction.EXPORT)) {
            throw ApiException.forbidden("REPORT_EXPORT_DENIED", "전일자 전도현황 내보내기 권한을 확인해 주세요.");
        }
        var report = history.fullTime(grant, anchor, regionCode, districtCode, search, ageFrom, ageTo, ageUnknown);
        var name = ContentDisposition.attachment().filename("SMOA-전일자-전도현황-" + report.anchor() + ".xlsx",
                StandardCharsets.UTF_8).build();
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                .header(HttpHeaders.CONTENT_DISPOSITION, name.toString()).body(MemberHistoryWorkbook.write(report));
    }

    @GetMapping("/findingEfficiency/options")
    public List<DistrictOption> findingEfficiencyOptions() {
        return history.findingEfficiencyOptions(CurrentAccount.require());
    }

    @GetMapping("/{program:memberData|classData|findingEfficiency}/data/finding-detail")
    public MemberHistoryService.FindingDetail findingDetail(@PathVariable String program,
            @RequestParam(required = false) String from, @RequestParam(required = false) String to,
            @RequestParam(required = false) String regionCode, @RequestParam(required = false) String districtCode,
            @RequestParam(required = false) String className, @RequestParam(required = false) String classification,
            @RequestParam(required = false) String group, @RequestParam(required = false) String employment,
            @RequestParam(defaultValue = "false") boolean allPeriod,
            @RequestParam(required = false) Integer ageFrom, @RequestParam(required = false) Integer ageTo,
            @RequestParam(defaultValue = "false") boolean ageUnknown) {
        return history.findingDetail(CurrentAccount.require(), program, from, to, regionCode, districtCode, className,
                classification, group, employment, allPeriod, ageFrom, ageTo, ageUnknown);
    }
    @GetMapping("/{program:memberData|classData|findingEfficiency}/export/finding-detail.xlsx")
    public ResponseEntity<byte[]> exportFinding(@PathVariable String program,
            @RequestParam(required = false) String from, @RequestParam(required = false) String to,
            @RequestParam(required = false) String regionCode, @RequestParam(required = false) String districtCode,
            @RequestParam(required = false) String className, @RequestParam(required = false) String classification,
            @RequestParam(required = false) String group, @RequestParam(required = false) String employment,
            @RequestParam(defaultValue = "false") boolean allPeriod,
            @RequestParam(required = false) Integer ageFrom, @RequestParam(required = false) Integer ageTo,
            @RequestParam(defaultValue = "false") boolean ageUnknown) throws IOException {
        var grant = CurrentAccount.require();
        if (!grant.canAll(program, ProgramAction.ACCESS, ProgramAction.READ, ProgramAction.EXPORT)) {
            throw ApiException.forbidden("REPORT_EXPORT_DENIED", "찾기 상세 내보내기 권한을 확인해 주세요.");
        }
        var data = history.findingDetail(grant, program, from, to, regionCode, districtCode, className, classification, group,
                employment, allPeriod, ageFrom, ageTo, ageUnknown);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=finding-detail.xlsx")
                .body(MemberHistoryWorkbook.writeFinding(data));
    }
}
