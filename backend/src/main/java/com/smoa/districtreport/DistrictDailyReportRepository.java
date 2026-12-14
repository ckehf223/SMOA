package com.smoa.districtreport;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import com.smoa.permission.DistrictKey;

interface DistrictDailyReportRepository {
    record Event(DistrictKey district, LocalDate date, String metric, long amount) {}
    record Goal(DistrictKey district, LocalDate from, LocalDate to, Map<String, Long> values) {}
    record Stock(DistrictKey district, String metric, long amount) {}
    record Data(boolean findingA, boolean teacherScope, List<Event> events, List<Goal> goals, List<Stock> stock) {}

    /** Events and goals cover the full period; holdings use current gospel stages found by the selected report day. */
    Data read(List<DistrictKey> districts, LocalDate from, LocalDate through, LocalDate targetsThrough);
}
