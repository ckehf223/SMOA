package com.smoa.districtreport;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Repository;

import com.smoa.permission.DistrictKey;

@Repository
@Profile({"local", "prod"})
class MyBatisDistrictDailyReportRepository implements DistrictDailyReportRepository {
    private static final DateTimeFormatter DB_DATE = DateTimeFormatter.BASIC_ISO_DATE;
    private final DistrictDailyReportMapper mapper;

    MyBatisDistrictDailyReportRepository(DistrictDailyReportMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public Data read(List<DistrictKey> districts, LocalDate from, LocalDate through, LocalDate targetsThrough) {
        if (districts.isEmpty()) return new Data(false, false, List.of(), List.of(), List.of());
        var schema = mapper.schema();
        boolean findA = present(schema, "findA");
        boolean journal = present(schema, "journal");
        boolean teacherCodes = present(schema, "teacherCodes");
        boolean teacherNames = present(schema, "teacherNames");
        var parameters = Map.of("districts", districts, "from", from.format(DB_DATE), "through", through.format(DB_DATE),
                "targetsThrough", targetsThrough.format(DB_DATE), "findA", findA, "journal", journal,
                "teacherCodes", teacherCodes, "teacherNames", teacherNames,
                "introducerCodes", present(schema, "introducerCodes"), "introducerNames", present(schema, "introducerNames"));
        var eventParameters = new HashMap<String, Object>(parameters);
        eventParameters.put("through", targetsThrough.format(DB_DATE));
        var events = mapper.selectEvents(eventParameters).stream().map(row -> new Event(key(row), date(row.get("baseDate")),
                Objects.toString(row.get("metric")), number(row, "amount"))).filter(row -> row.date() != null).toList();
        var goals = mapper.selectGoals(parameters).stream().map(row -> new Goal(key(row), date(row.get("startDate")),
                date(row.get("endDate")), goals(row))).filter(row -> row.from() != null && row.to() != null).toList();
        List<Stock> stock = stocks(schema, parameters, districts, through, teacherCodes || teacherNames);
        return new Data(findA, teacherCodes || teacherNames, events, goals, stock);
    }

    private List<Stock> stocks(Map<String, Object> schema, Map<String, Object> parameters, List<DistrictKey> districts,
            LocalDate through, boolean teacherAvailable) {
        record Key(DistrictKey district, String metric) {}
        Map<Key, Stock> stock = new LinkedHashMap<>();
        if (present(schema, "stock")) {
            mapper.selectStock(parameters).forEach(row -> {
                Stock item = stock(row);
                stock.put(new Key(item.district(), item.metric()), item);
            });
        }
        if (through.equals(LocalDate.now(ZoneId.of("Asia/Seoul")))) {
            List<String> currentMetrics = teacherAvailable
                    ? List.of("findB", "findA", "hapB", "hapA", "youngTta", "gospelB", "gospelA", "gospelD", "gospelHolding")
                    : List.of("findB", "findA");
            for (DistrictKey district : districts) {
                for (String metric : currentMetrics) stock.put(new Key(district, metric), new Stock(district, metric, 0));
            }
            mapper.selectCurrentStock(parameters).forEach(row -> {
                Stock item = stock(row);
                stock.put(new Key(item.district(), item.metric()), item);
            });
        }
        return List.copyOf(stock.values());
    }

    private static Stock stock(Map<String, Object> row) {
        return new Stock(key(row), Objects.toString(row.get("metric")), number(row, "amount"));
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
