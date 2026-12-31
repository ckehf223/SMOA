package com.smoa.districtreport;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Repository;

import com.smoa.config.LibraryContext;
import com.smoa.permission.DistrictKey;

@Repository
@Profile({"local", "prod"})
class MyBatisDistrictDailyReportRepository implements DistrictDailyReportRepository {
    private static final DateTimeFormatter DB_DATE = DateTimeFormatter.BASIC_ISO_DATE;
    private final DistrictDailyReportMapper mapper;
    private final LibraryContext library;

    MyBatisDistrictDailyReportRepository(DistrictDailyReportMapper mapper, LibraryContext library) {
        this.mapper = mapper;
        this.library = library;
    }

    @Override
    public Data read(List<DistrictKey> districts, LocalDate from, LocalDate through, LocalDate targetsThrough) {
        if (districts.isEmpty()) return new Data(false, false, List.of(), List.of(), List.of());
        var schema = mapper.schema();
        boolean findA = present(schema, "findA");
        boolean journal = present(schema, "journal");
        boolean teacherCodes = present(schema, "teacherCodes");
        boolean teacherNames = present(schema, "teacherNames");
        var parameters = new HashMap<String, Object>();
        parameters.put("districts", districts);
        parameters.put("from", from.format(DB_DATE));
        parameters.put("through", through.format(DB_DATE));
        parameters.put("asOf", through.format(DB_DATE));
        parameters.put("targetsThrough", targetsThrough.format(DB_DATE));
        parameters.put("findA", findA);
        parameters.put("journal", journal);
        parameters.put("teacherCodes", teacherCodes);
        parameters.put("teacherNames", teacherNames);
        parameters.put("introducerCodes", present(schema, "introducerCodes"));
        parameters.put("introducerNames", present(schema, "introducerNames"));
        parameters.put("intakeContact", present(schema, "intakeContact"));
        parameters.put("libraryId", library.id());
        var eventParameters = new HashMap<String, Object>(parameters);
        eventParameters.put("through", targetsThrough.format(DB_DATE));
        var events = mapper.selectEvents(eventParameters).stream().map(row -> new Event(key(row), date(row.get("baseDate")),
                Objects.toString(row.get("metric")), number(row, "amount"))).filter(row -> row.date() != null).toList();
        var goals = mapper.selectGoals(parameters).stream().map(row -> new Goal(key(row), date(row.get("startDate")),
                date(row.get("endDate")), goals(row))).filter(row -> row.from() != null && row.to() != null).toList();
        List<Stock> stock = stocks(parameters, districts);
        return new Data(findA, teacherCodes || teacherNames, events, goals, stock);
    }

    private List<Stock> stocks(Map<String, Object> parameters, List<DistrictKey> districts) {
        Map<DistrictKey, Long> amounts = new LinkedHashMap<>();
        districts.forEach(district -> amounts.put(district, 0L));
        for (var row : mapper.selectManagedStock(parameters)) {
            DistrictKey district = key(row);
            if (amounts.containsKey(district)) amounts.put(district, number(row, "amount"));
        }
        return amounts.entrySet().stream().map(entry -> new Stock(entry.getKey(), "gospelHolding", entry.getValue())).toList();
    }

    private static Map<String, Long> goals(Map<String, Object> row) {
        Map<String, Long> result = new LinkedHashMap<>();
        for (String code : List.of("findB", "manpik", "findA", "hapB", "yukTta", "youngTta", "gospelNew")) {
            if (row.get(code) instanceof Number quantity) result.put(code, quantity.longValue());
        }
        return result;
    }

    private static boolean present(Map<String, Object> row, String key) {
        return row.get(key) instanceof Number value ? value.intValue() != 0 : Boolean.TRUE.equals(row.get(key));
    }

    private static DistrictKey key(Map<String, Object> row) {
        return new DistrictKey(row.get("regionCode").toString(), row.get("districtCode").toString());
    }

    private static long number(Map<String, Object> row, String key) {
        return ((Number) row.get(key)).longValue();
    }

    private static LocalDate date(Object value) {
        if (value == null) return null;
        try {
            return LocalDate.parse(value.toString(), DB_DATE);
        } catch (DateTimeParseException ignored) {
            return null;
        }
    }
}
