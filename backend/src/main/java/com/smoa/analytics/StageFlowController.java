package com.smoa.analytics;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;
import java.util.Map;

import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.program.ProgramAction;
import com.smoa.security.CurrentAccount;

@RestController
@Profile({"local", "prod"})
@RequestMapping("/api/programs/stages")
public class StageFlowController {
    private final StageFlowService service;

    public StageFlowController(StageFlowService service) {
        this.service = service;
    }

    @GetMapping("/data/options")
    public List<AnalyticsService.DistrictOption> options() {
        return service.options(CurrentAccount.require());
    }

    @GetMapping("/data/period")
    public StageFlowService.Period period(@RequestParam Map<String, String> filters) {
        return service.period(CurrentAccount.require(), ProgramAction.READ, filters);
    }

    @GetMapping("/data/stage-codes")
    public List<ReportFilterOptions.Option> stageCodes() {
        return service.stageCodes(CurrentAccount.require());
    }

    @GetMapping("/export/period.xlsx")
    public ResponseEntity<byte[]> export(@RequestParam Map<String, String> filters) throws IOException {
        var report = service.period(CurrentAccount.require(), ProgramAction.EXPORT, filters);
        try (var book = new XSSFWorkbook(); var bytes = new ByteArrayOutputStream()) {
            var ratio = book.createCellStyle();
            ratio.setDataFormat(book.createDataFormat().getFormat("0.0%"));
            var inventory = book.createSheet("단계 현황");
            inventory.setColumnWidth(0, 22 * 256);
            row(inventory, 0, null, "시작일", report.from() == null ? "전체 시작" : report.from(), "종료일", report.to());
            row(inventory, 1, null, "단계", "기간 목표", "신규 진입", "달성률", "유지 보유", "기간 말 보유");
            int index = 2;
            for (var item : report.inventory()) {
                row(inventory, index++, ratio, item.stage(), item.target(), item.entered(), item.achievement(),
                        report.from() == null ? null : item.retained(), item.stock());
            }
            inventory.createFreezePane(0, 2);
            var progression = book.createSheet("단계 향상률");
            progression.setColumnWidth(0, 18 * 256);
            progression.setColumnWidth(1, 18 * 256);
            row(progression, 0, null, "도달 관찰일", report.observedThrough());
            row(progression, 1, null, "출발 단계", "도착 단계", "출발 인원", "향상 인원", "향상률");
            index = 2;
            for (var item : report.progression()) {
                row(progression, index++, ratio, item.from(), item.to(), item.started(), item.reached(), item.rate());
            }
            progression.createFreezePane(0, 2);
            book.write(bytes);
            return ResponseEntity.ok()
                    .contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                    .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"stage-period.xlsx\"")
                    .body(bytes.toByteArray());
        }
    }

    private static void row(Sheet sheet, int index, CellStyle ratio, Object... values) {
        var row = sheet.createRow(index);
        for (int i = 0; i < values.length; i++) {
            if (values[i] == null) continue;
            var cell = row.createCell(i);
            switch (values[i]) {
                case Double value -> {
                    cell.setCellValue(value);
                    cell.setCellStyle(ratio);
                }
                case Number value -> cell.setCellValue(value.doubleValue());
                default -> cell.setCellValue(values[i].toString());
            }
        }
    }
}
