package com.smoa.districtreport;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

public final class DistrictDailyReportData {
    private DistrictDailyReportData() {}

    public record Window(LocalDate from, LocalDate to) {}
    public record Periods(Window day, Window week, Window month, Window findBWeek, Window findAWeek) {}
    public record DistrictOption(String regionCode, String districtCode, String name, String regionName) {}
    public record Metric(Long target, Long actual, Double rate) {}
    public record Progress(Long target, Long daily, Long cumulative, Double rate) {}
    public record Row(String regionCode, String districtCode, String regionName, String districtName,
            Map<String, Metric> day, Map<String, Metric> week, Map<String, Metric> month, Map<String, Long> holdings,
            Map<String, Progress> findBManpik, Map<String, Progress> findAHapB) {}
    public record Report(LocalDate date, Periods periods, List<DistrictOption> districts, List<Row> rows, Row total) {}
}
