package com.smoa.analytics;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Objects;

import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.Row;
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

import com.smoa.analytics.StageStrengthService.Basis;
import com.smoa.analytics.StageStrengthService.Summary;
import com.smoa.callingsheet.PhoneMasker;
import com.smoa.security.CurrentAccount;

@RestController
@Profile({"local", "prod"})
@RequestMapping("/api/programs/stagePerformance")
class StageStrengthController {
    private final StageStrengthService service;

    StageStrengthController(StageStrengthService service) {
        this.service = service;
    }

    @GetMapping("/data/strength")
    public Summary summary(@RequestParam(required = false) String from, @RequestParam(required = false) String to,
            @RequestParam(required = false) String regionCode, @RequestParam(required = false) String districtCode,
            @RequestParam(required = false) String grouping) {
        return service.summary(CurrentAccount.require(), from, to, regionCode, districtCode, grouping);
    }

    @GetMapping("/data/strength-basis")
    public Basis basis(@RequestParam(required = false) String from, @RequestParam(required = false) String to,
            @RequestParam(required = false) String regionCode, @RequestParam(required = false) String districtCode,
            @RequestParam String stage, @RequestParam(required = false) String className,
            @RequestParam(defaultValue = "false") boolean withoutDistrict, @RequestParam(defaultValue = "1") int page,
            @RequestParam(required = false) Integer size) {
        return service.basis(CurrentAccount.require(), from, to, regionCode, districtCode, stage, className, withoutDistrict, page, size);
    }

    @GetMapping("/export/strength.xlsx")
    public ResponseEntity<byte[]> export(@RequestParam(required = false) String from, @RequestParam(required = false) String to,
            @RequestParam(required = false) String regionCode, @RequestParam(required = false) String districtCode,
            @RequestParam(required = false) String grouping, @RequestParam(required = false) String displayGroup) throws IOException {
        var summary = summary(from, to, regionCode, districtCode, grouping);
        if (displayGroup != null && !displayGroup.isEmpty()) {
            var included = summary.rows().stream().filter(row -> displayGroup.equals(
                    "class".equals(grouping) ? "class:" + Objects.toString(row.className(), "") :
                    "district:" + Objects.toString(row.regionCode(), "") + "|" + Objects.toString(row.districtCode(), ""))).toList();
            if (included.isEmpty()) throw com.smoa.common.ApiException.badRequest("INVALID_DISPLAY_GROUP", "표시할 조직을 다시 선택해 주세요.");
            summary = new Summary(summary.period(), summary.grouping(), summary.total(), included, summary.benchmarks());
        }
        try (var book = new XSSFWorkbook(); var bytes = new ByteArrayOutputStream()) {
            writeWorkbook(book, summary);
            book.write(bytes);
            return ResponseEntity.ok().contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                    .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"stage-strength.xlsx\"").body(bytes.toByteArray());
        }
    }

    static void writeWorkbook(XSSFWorkbook book, Summary summary) {
        CellStyle percent = book.createCellStyle();
        percent.setDataFormat(book.createDataFormat().getFormat("0.0%"));
        CellStyle decimal = book.createCellStyle();
        decimal.setDataFormat(book.createDataFormat().getFormat("0.0"));
        var source = book.createSheet("조회 기준");
        header(source, "시작일", "종료일", "비교 단위", "자료원");
        var context = source.createRow(1);
        context.createCell(0).setCellValue(summary.period().from());
        context.createCell(1).setCellValue(summary.period().to());
        context.createCell(2).setCellValue(summary.grouping().equals("class") ? "반별" : "구역별");
        context.createCell(3).setCellValue("대상자 단계 날짜와 활동시간 기록");
        source.setColumnWidth(3, 30 * 256);

        var performance = book.createSheet("단계 강약");
        header(performance, "조직", "단계", "활동자", "신규 건수", "직전 단계 대비", "평균 대비 차이", "활동자 100명당 건수");
        var groups = new ArrayList<>(summary.rows());
        groups.add(summary.total());
        int i = 1;
        for (var group : groups) {
            for (var stage : group.stages()) {
                var row = performance.createRow(i++);
                row.createCell(0).setCellValue(PhoneMasker.maskForDisplay(group.label()));
                row.createCell(1).setCellValue(stage.label());
                row.createCell(2).setCellValue(group.workers());
                row.createCell(3).setCellValue(stage.count());
                value(row, 4, stage.rate(), percent, 100);
                value(row, 5, stage.deviation(), percent, 100);
                value(row, 6, stage.per100(), decimal, 1);
            }
        }
        performance.setColumnWidth(0, 32 * 256);
        performance.setColumnWidth(6, 25 * 256);

        var benchmark = book.createSheet("조직 평균");
        header(benchmark, "단계", "비교 조직 수", "조직 평균 건수", "활동자 100명당 건수");
        i = 1;
        for (var entry : summary.benchmarks()) {
            var row = benchmark.createRow(i++);
            row.createCell(0).setCellValue(entry.label());
            row.createCell(1).setCellValue(entry.groups());
            value(row, 2, entry.average(), decimal, 1);
            value(row, 3, entry.per100(), decimal, 1);
        }
        benchmark.setColumnWidth(3, 25 * 256);
    }

    private static void header(Sheet sheet, String... names) {
        Row row = sheet.createRow(0);
        for (int index = 0; index < names.length; index++) {
            row.createCell(index).setCellValue(names[index]);
            sheet.setColumnWidth(index, 18 * 256);
        }
        sheet.createFreezePane(0, 1);
        sheet.setAutoFilter(new org.apache.poi.ss.util.CellRangeAddress(0, 0, 0, names.length - 1));
    }

    private static void value(Row row, int column, Double number, CellStyle style, int divisor) {
        if (number == null) return;
        var cell = row.createCell(column);
        cell.setCellValue(number / divisor);
        cell.setCellStyle(style);
    }
}
