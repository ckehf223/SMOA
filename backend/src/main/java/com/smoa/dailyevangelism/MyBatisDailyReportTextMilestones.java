package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Repository;

import com.smoa.config.LibraryContext;
import com.smoa.districtreport.DistrictDailyReportMapper;
import com.smoa.permission.DistrictKey;

@Repository
@Profile({"local", "prod"})
class MyBatisDailyReportTextMilestones implements DailyReportTextMilestones {
    private final DistrictDailyReportMapper reports;
    private final DailyReportTextMapper text;
    private final LibraryContext library;

    MyBatisDailyReportTextMilestones(DistrictDailyReportMapper reports, DailyReportTextMapper text, LibraryContext library) {
        this.reports=reports; this.text=text; this.library=library;
    }

    @Override
    public Data read(List<DistrictKey> districts, LocalDate from, LocalDate through, LocalDate day) {
        if(districts.isEmpty()) return new Data(List.of(),List.of());
        var parameters=new HashMap<String,Object>();
        reports.schema().forEach((key,value)->parameters.put(key, value instanceof Number n ? n.intValue()!=0 : Boolean.TRUE.equals(value)));
        parameters.put("districts",districts);
        parameters.put("from",DailyEvangelismRules.databaseDate(from));
        parameters.put("through",DailyEvangelismRules.databaseDate(through));
        parameters.put("day",DailyEvangelismRules.databaseDate(day));
        parameters.put("asOf",DailyEvangelismRules.databaseDate(day));
        parameters.put("libraryId",library.id());
        var events=reports.selectEvents(parameters).stream().map(row->new Event(key(row),
                DailyEvangelismRules.storedDate(row.get("baseDate")), Objects.toString(row.get("metric")),
                ((Number)row.get("amount")).longValue())).filter(row->row.date()!=null).toList();
        var arrivals=text.dailyArrivals(parameters).stream().map(row->new Arrival(key(row),Objects.toString(row.get("personId")),
                Objects.toString(row.get("name"),""), Objects.toString(row.get("metric")))).toList();
        return new Data(events,arrivals);
    }

    private static DistrictKey key(Map<String,Object> row) {
        return new DistrictKey(Objects.toString(row.get("regionCode")),Objects.toString(row.get("districtCode")));
    }
}
