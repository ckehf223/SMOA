package com.smoa.regiontrend;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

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

import com.smoa.security.CurrentAccount;
import com.smoa.callingsheet.PhoneMasker;
import com.smoa.common.ApiException;
import com.smoa.permission.DistrictKey;

@RestController
@Profile({"local", "prod"})
@RequestMapping({"/api/programs/regionData", "/api/programs/stagePerformance"})
public class RegionTrendController {
    private final RegionTrendService trends;

    public RegionTrendController(RegionTrendService trends) {
        this.trends = trends;
    }

    @GetMapping("/data/weekly-trend")
    public RegionTrendService.Trend trend(@RequestParam(required = false) String anchor,
            @RequestParam(defaultValue = "false") boolean includeCurrent,
            @RequestParam(required = false) String regionCode, @RequestParam(required = false) String districtCode,
            @RequestParam(required = false) String compareRegion, @RequestParam(required = false) String compareDistrict) {
        return trends.trend(CurrentAccount.require(), anchor, includeCurrent, regionCode, districtCode, compareRegion, compareDistrict);
    }

    @GetMapping("/export/weekly-trend.xlsx")
    public ResponseEntity<byte[]> export(@RequestParam(required = false) String anchor,
            @RequestParam(defaultValue = "false") boolean includeCurrent, @RequestParam(required = false) String regionCode,
            @RequestParam String stage, @RequestParam(required = false) String primaryRegion,
            @RequestParam(required = false) String primaryDistrict, @RequestParam(required = false) String compareRegion,
            @RequestParam(required = false) String compareDistrict) throws IOException {
        var result = trends.trend(CurrentAccount.require(), anchor, includeCurrent, regionCode, null, compareRegion, compareDistrict);
        var selectedStage = result.stages().stream().filter(s -> s.key().equals(stage)).findFirst()
                .orElseThrow(() -> ApiException.badRequest("INVALID_STAGE", "조회할 단계를 선택해 주세요."));
        var primary = selection(result.districts(), regionCode, primaryRegion, primaryDistrict);
        var comparison = selection(result.compareDistricts(), null, compareRegion, compareDistrict);
        List<RegionTrendService.DistrictOption> groups = new ArrayList<>();
        groups.add(primary);
        if (comparison != null && !comparison.equals(primary)) groups.add(comparison);
        try (var book = new XSSFWorkbook(); var bytes = new ByteArrayOutputStream()) {
            CellStyle percent = book.createCellStyle();
            percent.setDataFormat(book.createDataFormat().getFormat("0.0%"));
            Sheet rows = newSheet(book, "구역별 8주 추이");
            for (var week : result.weeks()) writeWeek(rows, week, selectedStage, groups, week.partial() ? "진행 중" : "완료", percent);
            if (result.comparison() != null) {
                Sheet sameDays = newSheet(book, "전주 같은 요일 비교");
                writeWeek(sameDays, result.comparison(), selectedStage, groups, "전주 같은 요일까지", percent);
                writeWeek(sameDays, result.weeks().getLast(), selectedStage, groups, "이번 주", percent);
            }
            book.write(bytes);
            return ResponseEntity.ok().contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                    .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"weekly-trend.xlsx\"").body(bytes.toByteArray());
        }
    }

    private static RegionTrendService.DistrictOption selection(List<RegionTrendService.DistrictOption> options, String selectedRegion, String region, String district) {
        if (region == null && district == null) return null;
        if (!DistrictKey.valid(region, district) || selectedRegion != null && !selectedRegion.equals(region)) {
            throw ApiException.badRequest("INVALID_DISTRICT", "조회 지역 안의 구역을 선택해 주세요.");
        }
        return options.stream().filter(d -> region.equals(d.regionCode()) && district.equals(d.districtCode()))
                .findFirst().orElseThrow(() -> ApiException.forbidden("OUT_OF_SCOPE", "조회할 수 없는 구역입니다."));
    }

    private static Sheet newSheet(XSSFWorkbook book, String name) {
        var sheet = book.createSheet(name);
        var header = sheet.createRow(0);
        var names = List.of("구역", "단계", "시작일", "집계 종료일", "주 종료일", "구분", "신규 건수", "기간 실적 비율", "기준일 보유", "보유 자료원");
        for (int i = 0; i < names.size(); i++) {
            header.createCell(i).setCellValue(names.get(i));
            sheet.setColumnWidth(i, (i == 0 ? 30 : 18) * 256);
        }
        sheet.createFreezePane(0, 1);
        return sheet;
    }

    private static void writeWeek(Sheet sheet, RegionTrendService.Week week, RegionTrendService.Stage stage,
            List<RegionTrendService.DistrictOption> groups, String state, CellStyle percent) {
        for (var district : groups) {
            var row = sheet.createRow(sheet.getLastRowNum() + 1);
            String label = district == null ? "전체 구역" : district.regionName() + " / " + district.name();
            row.createCell(0).setCellValue(PhoneMasker.maskForDisplay(label));
            row.createCell(1).setCellValue(stage.label());
            row.createCell(2).setCellValue(week.from().toString());
            row.createCell(3).setCellValue(week.to().toString());
            row.createCell(4).setCellValue(week.end().toString());
            row.createCell(5).setCellValue(state);
            var measure = district == null ? week.total().get(stage.key()) : week.districts().stream()
                    .filter(d -> d.regionCode().equals(district.regionCode()) && d.districtCode().equals(district.districtCode()))
                    .map(d -> d.stages().get(stage.key())).findFirst().orElse(null);
            if (measure == null) continue;
            if (measure.count() != null) row.createCell(6).setCellValue(measure.count());
            if (measure.rate() != null) {
                var cell = row.createCell(7);
                cell.setCellValue(measure.rate() / 100);
                cell.setCellStyle(percent);
            }
            if (measure.stock() != null) row.createCell(8).setCellValue(measure.stock());
            if (measure.stockSource() != null) row.createCell(9).setCellValue("snapshot".equals(measure.stockSource()) ? "기준일 스냅샷" : "단계 일자");
        }
    }
}
