package com.smoa.organization;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.text.Normalizer;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.zip.ZipInputStream;

import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import com.smoa.common.ApiException;

final class RegionalActivityWorkbook {
    static final int MAX_FILE = 5 * 1024 * 1024;
    static final int MAX_ROWS = 30_000;
    private static final int MAX_INFLATED = 48 * 1024 * 1024;
    private static final Pattern DATE = Pattern.compile("(\\d{4})([-./])(\\d{1,2})\\2(\\d{1,2})\\.?");
    private static final List<String> STATUS_HEADERS = List.of("활동종류", "활동여부", "종료시간");

    record Entry(int row, LocalDate date, YearMonth month, String name, String memberCode, String district, int status) {}
    record Issue(int row, String message) {}
    record Parsed(int total, List<Entry> entries, List<Issue> errors) {}

    private RegionalActivityWorkbook() {}

    static Parsed read(byte[] bytes, YearMonth fallback) {
        checkArchive(bytes);
        try (var workbook = new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
            Sheet sheet = workbook.getSheet("활동기록");
            if (sheet == null) return new Parsed(0, List.of(), List.of(new Issue(1, "활동기록 시트를 찾을 수 없습니다.")));
            if (sheet.getPhysicalNumberOfRows() > MAX_ROWS + 1)
                throw invalid("한 번에 30,000행까지 불러올 수 있습니다.");
            return readSheet(sheet, fallback);
        } catch (IOException | IllegalStateException | org.apache.poi.ooxml.POIXMLException ex) {
            throw invalid("엑셀 파일을 열 수 없습니다. 활동기록 XLSX 파일을 확인해 주세요.");
        }
    }

    private static Parsed readSheet(Sheet sheet, YearMonth fallback) {
        var merged = sheet.getMergedRegions();
        if (merged.size() > 512) throw invalid("병합된 셀이 너무 많습니다. 활동기록 양식을 확인해 주세요.");
        Columns columns;
        try {
            columns = columns(sheet.getRow(0), merged);
        } catch (IllegalArgumentException ex) {
            return new Parsed(0, List.of(), List.of(new Issue(1, ex.getMessage())));
        }
        var entries = new ArrayList<Entry>();
        var errors = new ArrayList<Issue>();
        int rows = 0;
        for (Row row : sheet) {
            if (row.getRowNum() == 0 || columns.used().stream().allMatch(col -> blank(row.getCell(col)))) continue;
            int line = row.getRowNum() + 1;
            rows++;
            try {
                for (int col : columns.used()) {
                    if (merged(row.getRowNum(), col, merged)) throw problem("값이 입력된 열의 셀 병합을 해제해 주세요.");
                }
                LocalDate date = columns.date() == null ? null : date(row.getCell(columns.date()));
                String name = value(row, columns.name(), "이름", 100);
                String code = value(row, columns.code(), "구성원ID", 80);
                String district = value(row, columns.district(), "구역", 60);
                if (name.isEmpty() && code.isEmpty()) throw problem("이름 또는 구성원ID를 입력해 주세요.");
                int status = status(row.getCell(columns.status()));
                entries.add(new Entry(line, date, date == null ? fallback : YearMonth.from(date), name, code, district, status));
            } catch (IllegalArgumentException ex) {
                errors.add(new Issue(line, ex.getMessage()));
            }
        }
        if (rows == 0) errors.add(new Issue(1, "불러올 활동기록이 없습니다."));
        return new Parsed(rows, List.copyOf(entries), List.copyOf(errors));
    }

    private record Columns(Integer date, int name, int status, Integer code, Integer district, List<Integer> used) {}

    private static Columns columns(Row row, List<CellRangeAddress> merged) {
        Map<String, List<Integer>> keys = new LinkedHashMap<>();
        if (row != null) {
            for (Cell cell : row) {
                if (cell.getCellType() != CellType.STRING) continue;
                keys.computeIfAbsent(clean(cell.getStringCellValue()), unused -> new ArrayList<>()).add(cell.getColumnIndex());
            }
        }
        var status = STATUS_HEADERS.stream().filter(keys::containsKey).findFirst().orElse(null);
        if (!keys.containsKey("이름") || status == null)
            throw problem("첫 행의 이름과 활동종류(또는 활동여부·종료시간) 머리글을 확인해 주세요.");
        if (!"종료시간".equals(status) && !keys.containsKey("날짜"))
            throw problem("첫 행에 날짜 머리글을 넣어 주세요.");
        List<String> labels = List.of("날짜", "이름", status, "구성원ID", "구역");
        var index = new LinkedHashMap<String, Integer>();
        for (String label : labels) {
            var cells = keys.get(label);
            if (cells == null) continue;
            if (cells.size() != 1) throw problem("첫 행의 " + label + " 머리글이 중복되었습니다.");
            int col = cells.getFirst();
            if (merged(0, col, merged)) throw problem("첫 행의 " + label + " 셀 병합을 해제해 주세요.");
            index.put(label, col);
        }
        return new Columns(index.get("날짜"), index.get("이름"), index.get(status), index.get("구성원ID"),
                index.get("구역"), List.copyOf(index.values()));
    }

    private static boolean blank(Cell cell) {
        return cell == null || cell.getCellType() == CellType.BLANK
                || cell.getCellType() == CellType.STRING && cell.getStringCellValue().isBlank();
    }

    private static boolean merged(int row, int col, List<CellRangeAddress> regions) {
        return regions.stream().anyMatch(range -> range.isInRange(row, col));
    }

    private static String value(Row row, Integer col, String label, int limit) {
        if (col == null || blank(row.getCell(col))) return "";
        var cell = row.getCell(col);
        if (cell.getCellType() != CellType.STRING) throw problem(label + "은 문자로 입력해 주세요.");
        String value = clean(cell.getStringCellValue());
        if (value.length() > limit) throw problem(label + "은 " + limit + "자 이내로 입력해 주세요.");
        return value;
    }

    static String clean(String value) {
        return Normalizer.normalize(value.strip(), Normalizer.Form.NFC);
    }

    private static int status(Cell cell) {
        if (!blank(cell)) {
            if (cell.getCellType() == CellType.NUMERIC) {
                double code = cell.getNumericCellValue();
                if (code >= 1 && code <= 4 && code == (int) code) return (int) code;
            } else if (cell.getCellType() == CellType.STRING) {
                String code = clean(cell.getStringCellValue());
                if (code.matches("[1-4]")) return code.charAt(0) - '0';
            }
        }
        throw problem("활동 구분은 1, 2, 3, 4 중 하나로 입력해 주세요.");
    }

    private static LocalDate date(Cell cell) {
        try {
            LocalDate date = null;
            if (cell != null && cell.getCellType() == CellType.NUMERIC && DateUtil.isCellDateFormatted(cell)) {
                date = cell.getLocalDateTimeCellValue().toLocalDate();
            } else if (cell != null && cell.getCellType() == CellType.STRING) {
                var parts = DATE.matcher(clean(cell.getStringCellValue()));
                if (parts.matches()) date = LocalDate.of(Integer.parseInt(parts.group(1)),
                        Integer.parseInt(parts.group(3)), Integer.parseInt(parts.group(4)));
            }
            if (date != null && date.getYear() >= 1000 && date.getYear() <= 9999) return date;
        } catch (DateTimeException ignored) {
            // 값이나 표기를 오류 메시지에 되돌려 보내지 않는다.
        }
        throw problem("날짜를 엑셀 날짜 또는 YYYY-MM-DD 형식으로 입력해 주세요.");
    }

    private static void checkArchive(byte[] bytes) {
        if (bytes.length == 0 || bytes.length > MAX_FILE) throw invalid("5MB 이하의 활동기록 XLSX 파일을 선택해 주세요.");
        int entries = 0;
        int size = 0;
        byte[] buffer = new byte[8192];
        try (var zip = new ZipInputStream(new ByteArrayInputStream(bytes))) {
            while (zip.getNextEntry() != null) {
                if (++entries > 512) throw invalid("엑셀 파일에 너무 많은 항목이 있습니다.");
                for (int read; (read = zip.read(buffer)) != -1;) {
                    size += read;
                    if (size > MAX_INFLATED) throw invalid("엑셀의 펼친 내용이 너무 큽니다.");
                }
            }
        } catch (IOException ex) {
            throw invalid("엑셀 파일을 열 수 없습니다.");
        }
        if (entries == 0) throw invalid("활동기록 XLSX 파일을 선택해 주세요.");
    }

    private static IllegalArgumentException problem(String message) {
        return new IllegalArgumentException(message);
    }

    private static ApiException invalid(String message) {
        return ApiException.badRequest("INVALID_ACTIVITY_WORKBOOK", message);
    }
}
