package com.smoa.memberhistory;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.FillPatternType;
import org.apache.poi.ss.usermodel.IndexedColors;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import com.smoa.memberhistory.MemberHistoryService.FullTime;

final class MemberHistoryWorkbook {
    private MemberHistoryWorkbook() { }

    static byte[] write(FullTime data) throws IOException {
        try (var book = new XSSFWorkbook(); var bytes = new ByteArrayOutputStream()) {
            var overview = book.createSheet("구역 합계");
            var members = book.createSheet("전일자 개인별");
            var guide = book.createSheet("집계 기준");
            var bold = book.createFont();
            bold.setBold(true);
            bold.setColor(IndexedColors.WHITE.getIndex());
            var style = book.createCellStyle();
            style.setFont(bold);
            style.setFillForegroundColor(IndexedColors.DARK_BLUE.getIndex());
            style.setFillPattern(FillPatternType.SOLID_FOREGROUND);
            headers(overview, data, List.of("구역", "전일자 수"), style);
            headers(members, data, List.of("구역", "이름", "반"), style);
            for (var district : data.groups()) {
                var total = district.totals();
                append(overview, List.of(district.label(), total.members()), total.current(), total.previous(), total.holdings());
                for (var member : district.rows()) {
                    append(members, List.of(district.label(), member.name(), member.className()), member.current(),
                            member.previous(), member.holdings());
                }
                append(members, List.of(district.label(), "구역 소계", total.members()), total.current(), total.previous(), total.holdings());
            }
            var total = data.totals();
            append(overview, List.of("조회 합계", total.members()), total.current(), total.previous(), total.holdings());
            append(guide, List.of("조회 기간", data.current().from() + " ~ " + data.current().to()));
            append(guide, List.of("비교 기간", data.previous().from() + " ~ " + data.previous().to()));
            append(guide, List.of("전일자 기준", "현재 활성 전일자 명부와 소속 구역"));
            append(guide, List.of("신규", "기간 안에 최초 도달한 단계"));
            append(guide, List.of("보유", "기준일까지 단계일과 전도일보·탈락 기록으로 확인되는 단계"));
            guide.setColumnWidth(0, 18 * 256);
            guide.setColumnWidth(1, 65 * 256);
            book.write(bytes);
            return bytes.toByteArray();
        }
    }

    static byte[] writeFinding(MemberHistoryService.FindingDetail data) throws IOException {
        try (var book = new XSSFWorkbook(); var out = new ByteArrayOutputStream()) {
            var rate = book.createCellStyle();
            rate.setDataFormat(book.createDataFormat().getFormat("0.0%"));
            var locationTimes = book.createSheet("찾기장소 시간별");
            append(locationTimes, List.of("찾기장소", "시간대", "찾B 건수", "찾A 도달", "찾A 도달률", "합B 도달", "합B 도달률"));
            for (var item : data.efficiency().placeHours()) {
                appendEfficiency(locationTimes, List.of(item.place(), hourLabel(item.hour())),
                        item.findings(), item.findA(), item.habB(), rate);
            }
            var locations = book.createSheet("찾기장소별");
            append(locations, List.of("찾기장소", "찾B 건수", "찾A 도달", "찾A 도달률", "합B 도달", "합B 도달률"));
            for (var item : data.efficiency().places()) {
                appendEfficiency(locations, List.of(item.label()), item.findings(), item.findA(), item.habB(), rate);
            }
            var times = book.createSheet("찾기시간별");
            append(times, List.of("시간대", "찾B 건수", "찾A 도달", "찾A 도달률", "합B 도달", "합B 도달률"));
            for (var item : data.efficiency().hours()) {
                appendEfficiency(times, List.of(hourLabel(item.hour())), item.findings(), item.findA(), item.habB(), rate);
            }
            var score = book.createSheet("장소·시간대·요일 창출 점수");
            append(score, List.of("찾은 장소", "시간대", "요일", "찾B (1점)", "찾A (2점)", "합B (3점)", "점수"));
            for (var item : data.scores()) {
                append(score, List.of(item.place(), item.hour() == null ? "시간 미입력" : item.hour() + "시",
                        item.weekday(), item.findings(), item.findA(), item.habB(), item.getScore()));
            }
            var weekdays = book.createSheet("요일·장소·시간대");
            append(weekdays, List.of("요일", "장소", "시간대", "찾기"));
            for (var day : data.weekdays()) for (var place : day.places()) for (var hour : place.hours()) {
                append(weekdays, List.of(day.label(), place.label(), hour.hour() == null ? "시간 미입력" : hour.hour() + "시", hour.findings()));
            }
            var age = book.createSheet("나이별 찾기");
            append(age, List.of("대상자 나이", "찾기"));
            data.ages().forEach(p -> append(age, List.of(p.label(), p.findings())));
            var hours = book.createSheet("시간대별 찾기");
            append(hours, List.of("시간대", "찾기"));
            data.hours().forEach(p -> append(hours, List.of(p.hour() == null ? "시간 미입력" : p.hour() + "시", p.findings())));
            if (!data.classTrends().isEmpty()) {
                var days = book.createSheet("반별 일자별 찾기");
                append(days, List.of("반", "날짜", "찾기"));
                data.classTrends().forEach(c -> c.dates().forEach(d -> append(days, List.of(c.label(), d.label(), d.findings()))));
            }
            for (var sheet : book) {
                sheet.createFreezePane(0, 1);
                for (int i = 0; i < sheet.getRow(0).getLastCellNum(); i++) sheet.setColumnWidth(i, 23 * 256);
            }
            book.write(out);
            return out.toByteArray();
        }
    }

    private static String hourLabel(Integer hour) {
        return hour == null ? "시간 미입력" : hour + "시";
    }

    private static void appendEfficiency(Sheet sheet, List<String> leading, long findings, long findA, long habB,
            CellStyle rate) {
        int column = leading.size();
        append(sheet, leading);
        var row = sheet.getRow(sheet.getLastRowNum());
        row.createCell(column++).setCellValue(findings);
        row.createCell(column++).setCellValue(findA);
        var findARate = row.createCell(column++);
        row.createCell(column++).setCellValue(habB);
        var habBRate = row.createCell(column);
        if (findings > 0) {
            findARate.setCellValue((double) findA / findings);
            findARate.setCellStyle(rate);
            habBRate.setCellValue((double) habB / findings);
            habBRate.setCellStyle(rate);
        }
    }

    private static void headers(Sheet sheet, FullTime data, List<String> leading, CellStyle style) {
        List<String> labels = new ArrayList<>(leading);
        data.stages().forEach(stage -> labels.addAll(List.of(stage.label() + " 신규", stage.label() + " 7일 전", stage.label() + " 보유")));
        var row = sheet.createRow(0);
        for (int i = 0; i < labels.size(); i++) {
            var cell = row.createCell(i);
            cell.setCellValue(labels.get(i));
            cell.setCellStyle(style);
            sheet.setColumnWidth(i, (i < leading.size() ? 20 : 18) * 256);
        }
        sheet.createFreezePane(leading.size(), 1);
    }

    private static void append(Sheet sheet, List<?> leading, long[]... columns) {
        var row = sheet.createRow(sheet.getPhysicalNumberOfRows());
        int index = 0;
        for (Object value : leading) {
            var cell = row.createCell(index++);
            if (value instanceof Number n) cell.setCellValue(n.doubleValue());
            else cell.setCellValue(value.toString());
        }
        if (columns.length == 0) return;
        for (int i = 0; i < columns[0].length; i++) {
            for (long[] column : columns) row.createCell(index++).setCellValue(column[i]);
        }
    }
}
