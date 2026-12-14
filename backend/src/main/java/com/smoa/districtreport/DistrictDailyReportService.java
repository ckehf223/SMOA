package com.smoa.districtreport;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.access.AccessGrant;
import com.smoa.common.ApiException;
import com.smoa.districtreport.DistrictDailyReportData.DistrictOption;
import com.smoa.districtreport.DistrictDailyReportData.Metric;
import com.smoa.districtreport.DistrictDailyReportData.Periods;
import com.smoa.districtreport.DistrictDailyReportData.Progress;
import com.smoa.districtreport.DistrictDailyReportData.Report;
import com.smoa.districtreport.DistrictDailyReportData.Row;
import com.smoa.districtreport.DistrictDailyReportData.Window;
import com.smoa.districtreport.DistrictDailyReportRepository.Data;
import com.smoa.permission.DistrictKey;
import com.smoa.program.ProgramAction;
import com.smoa.reference.ReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

@Service
public class DistrictDailyReportService {
    static final String PROGRAM = "districtDailyReport";
    private static final List<String> DAY_METRICS = List.of("findB", "findA", "hapB", "yukTta", "youngTta", "gospelNew",
            "gospelHolding");
    private static final List<String> WEEK_MONTH_METRICS = List.of("findB", "findA", "yukTta", "youngTta", "gospelNew",
            "gospelHolding");
    private static final List<String> HOLDINGS = List.of("findB", "findA", "hapB", "hapA", "youngTta",
            "gospelB", "gospelA", "gospelD");
    private static final List<String> FIRST_PAIR = List.of("findB", "manpik");
    private static final List<String> SECOND_PAIR = List.of("findA", "hapB");
    private static final String YOUNG_TTA_TEACHER = "youngTta";
    private static final String YOUNG_TTA_INTRODUCER = "youngTtaIntroducer";
    private final DistrictDailyReportRepository records;
    private final ReferenceRepository reference;
    private final ScopeEnforcer scope;

    DistrictDailyReportService(DistrictDailyReportRepository records, ReferenceRepository reference, ScopeEnforcer scope) {
        this.records = records;
        this.reference = reference;
        this.scope = scope;
    }

    @Transactional(readOnly = true)
    public Report report(AccessGrant grant, String date, String region, String district) {
        if (!grant.canAll(PROGRAM, ProgramAction.ACCESS, ProgramAction.READ)) {
            throw ApiException.forbidden("REPORT_ACCESS_DENIED", "구역별 조회 권한을 확인해 주세요.");
        }
        LocalDate day = parseDate(date);
        boolean regionSelected = region != null && !region.isBlank();
        boolean districtSelected = district != null && !district.isBlank();
        if (districtSelected && !DistrictKey.valid(region, district)) {
            throw ApiException.badRequest("INVALID_DISTRICT", "지역과 구역을 함께 선택해 주세요.");
        }
        var options = options(grant);
        var selected = options.stream().filter(row -> !regionSelected || row.regionCode().equals(region))
                .filter(row -> !districtSelected || row.districtCode().equals(district)).toList();
        if ((regionSelected || districtSelected) && selected.isEmpty()) {
            throw ApiException.forbidden("OUT_OF_SCOPE", "접근할 수 없는 구역입니다.");
        }

        int weekday = day.getDayOfWeek().getValue();
        LocalDate sunday = day.minusDays(weekday % 7);
        LocalDate monday = day.minusDays(weekday - 1L);
        Window week = new Window(sunday, sunday.plusDays(6));
        Window month = new Window(day.withDayOfMonth(1), day.withDayOfMonth(day.lengthOfMonth()));
        Window mondayWeek = new Window(monday, monday.plusDays(6));
        var periods = new Periods(new Window(day, day), week, month, week, mondayWeek);
        LocalDate from = List.of(sunday, monday, month.from()).stream().min(LocalDate::compareTo).orElse(day);
        LocalDate targetsThrough = List.of(week.to(), month.to(), mondayWeek.to()).stream().max(LocalDate::compareTo).orElse(day);
        Data data = selected.isEmpty() ? new Data(false, false, List.of(), List.of(), List.of())
                : records.read(selected.stream().map(DistrictDailyReportService::key).toList(), from, day, targetsThrough);
        var rows = selected.stream().map(row -> row(row, periods, day, data)).toList();
        return new Report(day, periods, options, rows, total(rows));
    }

    private List<DistrictOption> options(AccessGrant grant) {
        Map<String, String> names = new HashMap<>();
        reference.regions().forEach(row -> names.put(row.regionCode(), row.name()));
        var visible = scope.visibility(grant);
        return reference.districts().stream().filter(row -> visible.test(row.key())).map(row -> new DistrictOption(
                row.key().regionCode(), row.key().districtCode(), row.name(), names.get(row.key().regionCode()))).toList();
    }

    private static Row row(DistrictOption district, Periods periods, LocalDate day, Data data) {
        DistrictKey key = key(district);
        Map<String, Long> stock = new HashMap<>();
        data.stock().stream().filter(item -> item.district().equals(key)).forEach(item -> stock.put(item.metric(), item.amount()));
        // 구역별 양식의 영따 실적은 일일 교사 구역, 주·월간 인도자 구역으로 귀속한다.
        return new Row(district.regionCode(), district.districtCode(), district.regionName(), district.name(),
                metrics(key, periods.day(), day, data, stock, YOUNG_TTA_TEACHER, DAY_METRICS),
                metrics(key, periods.week(), day, data, stock, YOUNG_TTA_INTRODUCER, WEEK_MONTH_METRICS),
                metrics(key, periods.month(), day, data, stock, YOUNG_TTA_INTRODUCER, WEEK_MONTH_METRICS),
                ordered(HOLDINGS, stock::get),
                progress(key, periods.findBWeek(), day, data, FIRST_PAIR),
                progress(key, periods.findAWeek(), day, data, SECOND_PAIR));
    }

    private static Map<String, Metric> metrics(DistrictKey key, Window period, LocalDate day, Data data,
            Map<String, Long> stock, String youngTtaAttribution, List<String> codes) {
        return ordered(codes, code -> {
            Long target = target(key, period, data, code);
            String eventMetric = YOUNG_TTA_TEACHER.equals(code) ? youngTtaAttribution : code;
            Long actual = "gospelHolding".equals(code) ? stock.get(code) : actual(key, period.from(), day, data, eventMetric);
            return new Metric(target, actual, rate(actual, target));
        });
    }

    private static Map<String, Progress> progress(DistrictKey key, Window period, LocalDate day, Data data, List<String> codes) {
        return ordered(codes, code -> {
            Long target = target(key, period, data, code);
            Long daily = actual(key, day, day, data, code);
            Long cumulative = actual(key, period.from(), day, data, code);
            return new Progress(target, daily, cumulative, rate(cumulative, target));
        });
    }

    private static Long actual(DistrictKey key, LocalDate start, LocalDate end, Data data, String metric) {
        if (YOUNG_TTA_TEACHER.equals(metric) && !data.teacherScope()) return null;
        long count = data.events().stream().filter(event -> event.district().equals(key) && metric.equals(event.metric())
                        && !event.date().isBefore(start) && !event.date().isAfter(end))
                .mapToLong(DistrictDailyReportRepository.Event::amount).sum();
        return count == 0 && "findA".equals(metric) && !data.findingA() ? null : count;
    }

    private static Long target(DistrictKey key, Window period, Data data, String metric) {
        var goals = data.goals().stream().filter(goal -> goal.district().equals(key)
                && goal.from().equals(period.from()) && goal.to().equals(period.to())).limit(2).toList();
        return goals.size() == 1 ? goals.getFirst().values().get(metric) : null;
    }

    private static Row total(List<Row> rows) {
        return new Row(null, null, null, "합계", totalMetrics(rows, Row::day, DAY_METRICS),
                totalMetrics(rows, Row::week, WEEK_MONTH_METRICS), totalMetrics(rows, Row::month, WEEK_MONTH_METRICS),
                ordered(HOLDINGS, code -> sum(rows, row -> row.holdings().get(code))),
                totalProgress(rows, Row::findBManpik, FIRST_PAIR), totalProgress(rows, Row::findAHapB, SECOND_PAIR));
    }

    private static Map<String, Metric> totalMetrics(List<Row> rows, Function<Row, Map<String, Metric>> selector,
            List<String> codes) {
        return ordered(codes, code -> {
            Long target = sum(rows, row -> selector.apply(row).get(code).target());
            Long actual = sum(rows, row -> selector.apply(row).get(code).actual());
            return new Metric(target, actual, rate(actual, target));
        });
    }

    private static Map<String, Progress> totalProgress(List<Row> rows, Function<Row, Map<String, Progress>> selector,
            List<String> codes) {
        return ordered(codes, code -> {
            Long target = sum(rows, row -> selector.apply(row).get(code).target());
            Long daily = sum(rows, row -> selector.apply(row).get(code).daily());
            Long cumulative = sum(rows, row -> selector.apply(row).get(code).cumulative());
            return new Progress(target, daily, cumulative, rate(cumulative, target));
        });
    }

    private static Long sum(List<Row> rows, Function<Row, Long> selector) {
        if (rows.isEmpty()) return null;
        long total = 0;
        for (Row row : rows) {
            Long quantity = selector.apply(row);
            if (quantity == null) return null;
            total += quantity;
        }
        return total;
    }

    private static <T> Map<String, T> ordered(List<String> keys, Function<String, T> entries) {
        Map<String, T> output = new LinkedHashMap<>();
        keys.forEach(key -> output.put(key, entries.apply(key)));
        return output;
    }

    private static Double rate(Long actual, Long target) {
        return actual == null || target == null || target <= 0 ? null : actual * 100.0 / target;
    }

    private static DistrictKey key(DistrictOption district) {
        return new DistrictKey(district.regionCode(), district.districtCode());
    }

    private static LocalDate parseDate(String text) {
        if (text == null || text.isBlank()) return LocalDate.now(ZoneId.of("Asia/Seoul"));
        try {
            LocalDate result = LocalDate.parse(text);
            if (result.getYear() >= 1001 && result.getYear() <= 9998) return result;
        } catch (DateTimeParseException ignored) {
        }
        throw ApiException.badRequest("INVALID_REPORT_DATE", "보고 날짜를 확인해 주세요.");
    }
}
