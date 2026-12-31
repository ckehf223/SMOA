package com.smoa.analytics;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;

import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.callingsheet.PhoneMasker;
import com.smoa.security.CurrentAccount;

@RestController
@Profile({"local", "prod"})
@RequestMapping("/api/programs/{program:memberData|classData|stagePerformance}")
public class PerformanceController {

    private final AnalyticsService analytics;
    private final PerformanceService performance;
    private final ClassReportScope classScopes;

    public PerformanceController(AnalyticsService analytics, PerformanceService performance, ClassReportScope classScopes) {
        this.analytics = analytics;
        this.performance = performance;
        this.classScopes = classScopes;
    }

    @GetMapping("/options")
    public List<AnalyticsService.DistrictOption> options(@PathVariable String program) {
        var access = classScopes.resolve(CurrentAccount.require(), program);
        return analytics.districtNames(access.scope(), null).entrySet().stream()
                .map(e -> new AnalyticsService.DistrictOption(e.getKey().regionCode(), e.getKey().districtCode(), e.getValue())).toList();
    }

    @GetMapping("/data/summary")
    public PerformanceService.Overview summary(@PathVariable String program, @RequestParam(required = false) String from,
            @RequestParam(required = false) String to, @RequestParam(required = false) String regionCode,
            @RequestParam(required = false) String districtCode, @RequestParam(required = false) String className,
            @RequestParam(required = false) String classification, @RequestParam(required = false) String employment,
            @RequestParam(required = false) String member, @RequestParam(defaultValue = "false") boolean allPeriod,
            @RequestParam(required = false) Integer ageFrom, @RequestParam(required = false) Integer ageTo,
            @RequestParam(defaultValue = "false") boolean ageUnknown) {
        return performance.overview(CurrentAccount.require(), program, from, to, regionCode, districtCode, className,
                classification, employment, member, allPeriod, ageFrom, ageTo, ageUnknown);
    }

    @GetMapping("/export/summary.xlsx")
    public ResponseEntity<byte[]> export(@PathVariable String program, @RequestParam(required = false) String from,
            @RequestParam(required = false) String to, @RequestParam(required = false) String regionCode,
            @RequestParam(required = false) String districtCode, @RequestParam(required = false) String className,
            @RequestParam(required = false) String classification, @RequestParam(required = false) String employment,
            @RequestParam(required = false) String member, @RequestParam(defaultValue = "false") boolean allPeriod,
            @RequestParam(required = false) Integer ageFrom, @RequestParam(required = false) Integer ageTo,
            @RequestParam(defaultValue = "false") boolean ageUnknown) throws IOException {
        var overview = summary(program, from, to, regionCode, districtCode, className, classification, employment, member,
                allPeriod, ageFrom, ageTo, ageUnknown);
        try (var book = new XSSFWorkbook(); var bytes = new ByteArrayOutputStream()) {
            var sheet = book.createSheet("기간별 실적");
            boolean grouped = !program.equals("stagePerformance");
            var header = sheet.createRow(0);
            int column = 0;
            header.createCell(column++).setCellValue("구역");
            if (grouped) header.createCell(column++).setCellValue(program.equals("memberData") ? "활동자·인도자" : "반");
            for (var metric : overview.metrics()) header.createCell(column++).setCellValue(metric.label());
            int rowIndex = 1;
            for (var item : overview.rows()) {
                var line = sheet.createRow(rowIndex++);
                column = 0;
                line.createCell(column++).setCellValue(item.district());
                if (grouped) line.createCell(column++).setCellValue(PhoneMasker.mask(item.group()).text());
                for (var metric : overview.metrics()) line.createCell(column++).setCellValue(item.values().get(metric.key()));
            }
            sheet.setColumnWidth(0, 28 * 256);
            if (grouped) sheet.setColumnWidth(1, 24 * 256);
            sheet.createFreezePane(0, 1);
            if (grouped) {
                var detail = overview.participation();
                var intervals = book.createSheet("활동 구간 원기록");
                append(intervals, "활동자", "구역", "활동일", "시작", "종료", "기록 시간(분)");
                detail.allIntervals().forEach(i -> append(intervals, i.name(), i.district(), i.date(), i.start(), i.end(), i.minutes()));
                if (program.equals("classData")) {
                    var engagement = book.createSheet("반별 활동 기록 참여");
                    append(engagement, "반", "명부", "전체 활동자", "적극적 활동자", "노방 참여", "소셜링 참여");
                    detail.engagement().forEach(r -> append(engagement, r.className(), r.roster(), r.active(), r.proactive(), r.street(), r.social()));
                    var goals = book.createSheet("반별 목표 달성");
                    append(goals, "반", "단계", "실적", "목표");
                    detail.goals().forEach(r -> append(goals, r.className(), r.stage(), r.actual(), r.target()));
                }
            }
            writeCohorts(book, overview, grouped ? (program.equals("memberData") ? "인도자" : "반") : "구역");
            book.write(bytes);
            return ResponseEntity.ok().contentType(MediaType.parseMediaType(
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                    .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + program + ".xlsx\"")
                    .body(bytes.toByteArray());
        }
    }
    private static void append(org.apache.poi.ss.usermodel.Sheet sheet, Object... fields) {
        var row = sheet.createRow(sheet.getPhysicalNumberOfRows());
        for (int i = 0; i < fields.length; i++) {
            var cell = row.createCell(i);
            if (fields[i] instanceof Number number) cell.setCellValue(number.doubleValue());
            else if (fields[i] != null) cell.setCellValue(fields[i].toString());
        }
    }

    public static void writeCohorts(XSSFWorkbook book, PerformanceService.Overview report, String grouping) {
        var sheet = book.createSheet("단계향상률");
        var header = sheet.createRow(0);
        var labels = report.metrics().stream().collect(java.util.stream.Collectors.toMap(
                PerformanceService.Metric::key, PerformanceService.Metric::label));
        header.createCell(0).setCellValue(grouping);
        header.createCell(1).setCellValue("구역");
        int col = 2;
        for (var stage : report.transitions()) {
            String label = labels.get(stage.from()) + " → " + labels.get(stage.to());
            for (String key : List.of("출발", "도달", "향상률")) header.createCell(col++).setCellValue(label + " " + key);
        }
        var values = new java.util.ArrayList<>(report.rows());
        values.add(new PerformanceService.Line("조회 합계", "조회 합계", "", report.total()));
        var rate = book.createCellStyle();
        rate.setDataFormat(book.createDataFormat().getFormat("0.0%"));
        int n = 1;
        for (var line : values) {
            var row = sheet.createRow(n++);
            row.createCell(0).setCellValue("구역".equals(grouping) ? line.district() : PhoneMasker.maskForDisplay(line.group()));
            row.createCell(1).setCellValue(line.district());
            col = 2;
            for (var transition : report.transitions()) {
                long base = line.values().get(transition.from());
                long advanced = line.values().get(transition.advanced());
                row.createCell(col++).setCellValue(base);
                row.createCell(col++).setCellValue(advanced);
                var result = row.createCell(col++);
                if (base > 0) {
                    result.setCellValue((double) advanced / base);
                    result.setCellStyle(rate);
                }
            }
        }
        for (int i = 0; i < col; i++) sheet.setColumnWidth(i, 24 * 256);
        sheet.createFreezePane(2, 1);
    }
}
