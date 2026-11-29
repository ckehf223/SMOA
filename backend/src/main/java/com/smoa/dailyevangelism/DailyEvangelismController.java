package com.smoa.dailyevangelism;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.smoa.common.ApiException;
import com.smoa.dailyevangelism.DailyEvangelismData.ActivityRequest;
import com.smoa.dailyevangelism.DailyEvangelismData.AssignIntakeRequest;
import com.smoa.dailyevangelism.DailyEvangelismData.Context;
import com.smoa.dailyevangelism.DailyEvangelismData.NewTargetRequest;
import com.smoa.dailyevangelism.DailyEvangelismData.Summary;
import com.smoa.dailyevangelism.DailyEvangelismData.Target;
import com.smoa.dailyevangelism.DailyEvangelismData.UpdateTargetRequest;
import com.smoa.security.CurrentAccount;

@RestController
@RequestMapping("/api/programs/" + DailyEvangelismRules.PROGRAM)
public class DailyEvangelismController {
    private static final MediaType XLSX = MediaType.parseMediaType(
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    private final DailyEvangelismService reports;

    public DailyEvangelismController(DailyEvangelismService reports) {
        this.reports = reports;
    }

    @GetMapping("/data/context")
    public Context context(@RequestParam(required = false) String date,
            @RequestParam(required = false) String regionCode, @RequestParam(required = false) String districtCode) {
        return reports.context(CurrentAccount.require(), date, regionCode, districtCode);
    }

    @PostMapping("/data/confirm")
    public Context confirm(@RequestBody DailyEvangelismData.ConfirmRequest input) {
        return reports.confirm(CurrentAccount.require(),input);
    }

    @PutMapping("/data/activities")
    public Context saveActivities(@RequestBody ActivityRequest input) {
        return reports.saveActivities(CurrentAccount.require(), input);
    }

    @PutMapping("/data/targets/{personId}/return")
    public Target restore(@PathVariable String personId,@RequestBody UpdateTargetRequest input) {
        return reports.restore(CurrentAccount.require(),personId,input);
    }

    @PostMapping("/data/targets")
    public Target create(@RequestBody NewTargetRequest input) {
        return reports.create(CurrentAccount.require(), input);
    }

    @PutMapping("/data/targets/{personId}")
    public Target update(@PathVariable String personId, @RequestBody UpdateTargetRequest input) {
        return reports.update(CurrentAccount.require(), personId, input);
    }

    @PutMapping("/data/targets/{personId}/intake-assignment")
    public Target assignIntake(@PathVariable String personId, @RequestBody AssignIntakeRequest input) {
        return reports.assignIntake(CurrentAccount.require(), personId, input);
    }

    @GetMapping("/data/summary")
    public Summary summary(@RequestParam(required = false) String date, @RequestParam String regionCode,
            @RequestParam String districtCode) {
        return reports.summary(CurrentAccount.require(), date, regionCode, districtCode);
    }

    @GetMapping("/export/cumulative")
    public ResponseEntity<byte[]> export(@RequestParam String from, @RequestParam String to,
            @RequestParam String regionCode, @RequestParam String districtCode) throws IOException {
        return download(reports.export(CurrentAccount.require(), from, to, regionCode, districtCode));
    }

    @PostMapping(path = "/export/cumulative", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<byte[]> applyWorkbook(@RequestParam String from, @RequestParam String to,
            @RequestParam String regionCode, @RequestParam String districtCode, @RequestParam MultipartFile file,
            @RequestParam(required = false) String password)
            throws IOException {
        if (file.isEmpty() || file.getSize() > 15 * 1024L * 1024L) {
            throw ApiException.badRequest("INVALID_REPORT_WORKBOOK", "15MB 이하의 누적 엑셀 파일을 선택해 주세요.");
        }
        try (var input = file.getInputStream()) {
            return download(reports.applyWorkbook(CurrentAccount.require(), from, to, regionCode, districtCode, input, password));
        }
    }

    private static ResponseEntity<byte[]> download(byte[] content) {
        return ResponseEntity.ok().contentType(XLSX).header(HttpHeaders.CONTENT_DISPOSITION,
                ContentDisposition.attachment().filename("전도일보-누적.xlsx", StandardCharsets.UTF_8).build().toString())
                .body(content);
    }
}
