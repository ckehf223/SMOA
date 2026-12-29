package com.smoa.dailyevangelism;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.DeleteMapping;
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
    private final DailyReportDraftService drafts;
    private final DailyDeletionService deletions;
    private final DailyFinalizationService finalization;
    private final DailyAttendanceService attendance;

    public DailyEvangelismController(DailyEvangelismService reports, DailyReportDraftService drafts, DailyDeletionService deletions,
            DailyFinalizationService finalization, DailyAttendanceService attendance) {
        this.attendance = attendance;
        this.reports = reports;
        this.drafts = drafts;
        this.deletions = deletions;
        this.finalization = finalization;
    }

    @GetMapping("/data/confirmations")
    public DailyFinalizationService.Status confirmations(@RequestParam(required=false) String date) {
        return finalization.status(CurrentAccount.require(),date);
    }
    @PostMapping("/data/unconfirm")
    public DailyFinalizationService.Status unconfirm(@RequestBody DailyEvangelismData.ConfirmRequest input) {
        return finalization.cancelDistrict(CurrentAccount.require(),input);
    }
    @PostMapping("/data/finalize")
    public DailyFinalizationService.Status finalizeReport(@RequestBody DailyFinalizationService.Request input) {
        return finalization.finalizeRegion(CurrentAccount.require(),input,true);
    }
    @PostMapping("/data/unfinalize")
    public DailyFinalizationService.Status unfinalizeReport(@RequestBody DailyFinalizationService.Request input) {
        return finalization.finalizeRegion(CurrentAccount.require(),input,false);
    }

    @GetMapping("/data/context")
    public Context context(@RequestParam(required = false) String date,
            @RequestParam(required = false) String regionCode, @RequestParam(required = false) String districtCode) {
        return drafts.context(CurrentAccount.require(), date, regionCode, districtCode);
    }

    @PostMapping("/data/confirm")
    public Context confirm(@RequestBody DailyEvangelismData.ConfirmRequest input) {
        return drafts.confirm(CurrentAccount.require(),input);
    }

    @GetMapping("/data/attendance-exclusions")
    public java.util.List<DailyAttendanceService.Member> attendanceExclusions(@RequestParam String date) {
        return attendance.list(CurrentAccount.require(), date);
    }

    @PutMapping("/data/attendance-exclusions")
    public ResponseEntity<Void> saveAttendanceExclusions(@RequestBody DailyAttendanceService.Request input) {
        attendance.save(CurrentAccount.require(), input);
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/data/activities")
    public Context saveActivities(@RequestBody ActivityRequest input) {
        var grant = CurrentAccount.require();
        reports.saveActivities(grant,input);
        return drafts.context(grant,input.date(),input.regionCode(),input.districtCode());
    }

    @PutMapping("/data/targets/{personId}/return")
    public Target restore(@PathVariable String personId,@RequestBody UpdateTargetRequest input) {
        return drafts.change(CurrentAccount.require(),personId,input,true);
    }

    @PostMapping("/data/targets")
    public java.util.Map<String,String> create(@RequestBody NewTargetRequest input) {
        var values = new java.util.HashMap<String,String>();
        values.put("date",input.date());
        values.put("regionCode",input.regionCode());
        values.put("districtCode",input.districtCode());
        values.put("name",input.name());
        values.put("employeeId",input.employeeId());
        values.put("stageCode",input.stageCode());
        values.put("findDate",DailyEvangelismRules.blank(input.findDate()) ? input.date() : input.findDate());
        values.put("type1",input.type1());
        values.put("type2",input.type2());
        if (input.requestId()!=null) values.put("requestId",input.requestId());
        return java.util.Map.of("id",drafts.saveForm(CurrentAccount.require(),null,values));
    }

    @PutMapping("/data/targets/{personId}")
    public Target update(@PathVariable String personId, @RequestBody UpdateTargetRequest input) {
        return drafts.change(CurrentAccount.require(),personId,input,false);
    }

    @PutMapping("/data/targets/{personId}/intake-assignment")
    public Target assignIntake(@PathVariable String personId, @RequestBody AssignIntakeRequest input) {
        return drafts.assign(CurrentAccount.require(),personId,input);
    }

    @PostMapping("/data/targets/{personId}/stage-correction")
    public void correctStage(@PathVariable String personId,@RequestBody DailyReportDraftService.Correction input) {
        drafts.correctStage(CurrentAccount.require(),personId,input);
    }

    @DeleteMapping("/data/targets/{personId}/draft")
    public void discard(@PathVariable String personId, @RequestParam String date,
            @RequestParam String regionCode, @RequestParam String districtCode) {
        drafts.discard(CurrentAccount.require(),personId,new DailyEvangelismData.ConfirmRequest(date,regionCode,districtCode));
    }

    @GetMapping("/data/summary")
    public Summary summary(@RequestParam(required = false) String date, @RequestParam String regionCode,
            @RequestParam String districtCode) {
        return reports.summary(CurrentAccount.require(), date, regionCode, districtCode);
    }

    @GetMapping("/data/deletion-requests")
    public java.util.List<DailyDeletionData.View> deletionRequests(@RequestParam(required=false) String status) {
        return deletions.list(CurrentAccount.require(),status);
    }

    @PostMapping("/data/targets/{personId}/deletion-requests")
    public DailyDeletionData.View requestDeletion(@PathVariable String personId,@RequestBody DailyDeletionData.Submit input) {
        return deletions.submit(CurrentAccount.require(),personId,input);
    }

    @PostMapping("/data/targets/{personId}/delete")
    public DailyDeletionData.View deleteFinding(@PathVariable String personId,@RequestBody DailyDeletionData.Submit input) {
        return deletions.delete(CurrentAccount.require(),personId,input);
    }

    @GetMapping("/data/deletion-requests/{id}")
    public DailyDeletionData.Detail deletionRequest(@PathVariable String id) {
        return deletions.detail(CurrentAccount.require(),id);
    }

    @PostMapping("/data/deletion-requests/{id}/review")
    public DailyDeletionData.View reviewDeletion(@PathVariable String id,@RequestBody DailyDeletionData.Review input) {
        return deletions.review(CurrentAccount.require(),id,input);
    }

    @GetMapping("/export/cumulative")
    public ResponseEntity<byte[]> export(@RequestParam String from, @RequestParam String to,
            @RequestParam(required=false) String regionCode, @RequestParam(required=false) String districtCode) throws IOException {
        return download(reports.export(CurrentAccount.require(), from, to, regionCode, districtCode));
    }

    @PostMapping(path = "/export/cumulative", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<byte[]> applyWorkbook(@RequestParam String from, @RequestParam String to,
            @RequestParam(required=false) String regionCode, @RequestParam(required=false) String districtCode, @RequestParam MultipartFile file,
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
