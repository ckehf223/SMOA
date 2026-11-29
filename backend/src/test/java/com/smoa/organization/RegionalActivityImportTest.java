package com.smoa.organization;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;

import com.smoa.access.AccessGrant;
import com.smoa.organization.BusinessWriteService.ActivityInput;
import com.smoa.organization.persistence.BusinessMapper;

class RegionalActivityImportTest {
    private static final YearMonth NOVEMBER = YearMonth.of(2026, 11);

    @Test
    void readsExcelDatesAndShowsInvalidRowsWithoutEvaluatingFormulas() throws IOException {
        var input = workbook(List.of("날짜", "이름", "활동여부"), sheet -> {
            var row = sheet.createRow(1);
            var cell = row.createCell(0);
            cell.setCellValue(LocalDate.of(2026, 11, 28));
            var style = sheet.getWorkbook().createCellStyle();
            style.setDataFormat(sheet.getWorkbook().createDataFormat().getFormat("yyyy-mm-dd"));
            cell.setCellStyle(style);
            row.createCell(1).setCellValue("가상명");
            row.createCell(2).setCellValue(3);
            var invalid = sheet.createRow(2);
            invalid.createCell(0).setCellValue("2026/11/28");
            invalid.createCell(1).setCellValue("가상명");
            invalid.createCell(2).setCellFormula("1+1");
        });
        var data = RegionalActivityWorkbook.read(input, NOVEMBER);
        assertThat(data.total()).isEqualTo(2);
        assertThat(data.entries()).containsExactly(new RegionalActivityWorkbook.Entry(2,
                LocalDate.of(2026, 11, 28), NOVEMBER, "가상명", "", "", 3));
        assertThat(data.errors()).extracting(RegionalActivityWorkbook.Issue::row).containsExactly(3);
    }

    @Test
    void legacyWorkbookWithoutDateUsesAnUndatedMonthlyRecord() throws IOException {
        var input = workbook(List.of("이름", "종료시간", "구성원ID", "구역"), sheet -> {
            var row = sheet.createRow(1);
            row.createCell(0).setCellValue("가상명");
            row.createCell(1).setCellValue("4");
            row.createCell(2).setCellValue("M-001");
            row.createCell(3).setCellValue("가상구역");
        });
        var data = RegionalActivityWorkbook.read(input, NOVEMBER);
        assertThat(data.errors()).isEmpty();
        assertThat(data.entries()).containsExactly(new RegionalActivityWorkbook.Entry(2, null, NOVEMBER, "가상명",
                "M-001", "가상구역", 4));
    }

    @Test
    void previewAndApplyReuseTheScopedRecordVersion() throws IOException {
        var grant = mock(AccessGrant.class);
        var mapper = mock(BusinessMapper.class);
        var read = mock(BusinessService.class);
        var store = mock(RegionalActivityStore.class);
        var write = mock(BusinessWriteService.class);
        var service = new RegionalActivityImport(mapper, read, write);
        when(read.regionalActivityStore()).thenReturn(store);
        when(store.readRules()).thenReturn(new RegionalActivityStore.Rules(
                Map.of(new com.smoa.permission.DistrictKey("R1", "D1"), Map.of("가상이전이름", "가상명")), Map.of()));
        when(read.query(eq(grant), any())).thenReturn(new LinkedHashMap<>());
        when(mapper.selectOrganizationMembers(any())).thenReturn(List.of(member()));
        when(mapper.selectRegionalRecords(any())).thenReturn(List.of(Map.of("id", "20261128:1", "date", "2026-11-28",
                "memberId", "1", "version", "before", "status", 2)));
        var input = workbook(List.of("날짜", "이름", "활동종류"), sheet -> dailyRow(sheet, 1));
        var plan = service.preview(grant, input, "2026-11", "R1", "D1");
        assertThat(plan.preview().canApply()).isTrue();
        assertThat(plan.preview().replace()).isEqualTo(1);
        assertThat(service.apply(grant, plan)).isEqualTo(new RegionalActivityImport.Applied(0, 1, 0));
        verify(write).saveActivity(grant, "20261128:1",
                new ActivityInput("1", LocalDate.of(2026, 11, 28), "2026-11", 3, "before"));

        var duplicate = workbook(List.of("날짜", "이름", "활동종류"), sheet -> {
            dailyRow(sheet, 1);
            dailyRow(sheet, 2);
        });
        var rejected = service.preview(grant, duplicate, "2026-11", "R1", "D1");
        assertThat(rejected.preview().canApply()).isFalse();
        assertThat(rejected.preview().errors()).extracting(RegionalActivityWorkbook.Issue::row).containsExactly(2, 3);
        assertThat(rejected.changes()).isEmpty();
    }

    private static void dailyRow(Sheet sheet, int index) {
        var row = sheet.createRow(index);
        row.createCell(0).setCellValue("2026/11/28");
        row.createCell(1).setCellValue("가상 이전 이름");
        row.createCell(2).setCellValue(3);
    }

    private static Map<String, Object> member() {
        return Map.of("id", "1", "name", "가상명", "storedCode", "M-001", "regionCode", "R1",
                "districtCode", "D1", "districtName", "가상구역", "useInd", "Y", "status", "2");
    }

    private static byte[] workbook(List<String> labels, Consumer<Sheet> rows) throws IOException {
        try (var book = new XSSFWorkbook(); var output = new ByteArrayOutputStream()) {
            var sheet = book.createSheet("활동기록");
            var header = sheet.createRow(0);
            for (int column = 0; column < labels.size(); column++) header.createCell(column).setCellValue(labels.get(column));
            rows.accept(sheet);
            book.write(output);
            return output.toByteArray();
        }
    }
}
