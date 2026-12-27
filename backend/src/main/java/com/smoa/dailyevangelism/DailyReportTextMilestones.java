package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.util.List;

import com.smoa.permission.DistrictKey;

interface DailyReportTextMilestones {
    record Event(DistrictKey district, LocalDate date, String metric, long amount) {}
    record Arrival(DistrictKey district, String personId, String name, String metric) {}
    record Data(List<Event> events, List<Arrival> arrivals) {}
    Data read(List<DistrictKey> districts, LocalDate from, LocalDate through, LocalDate day);
}
