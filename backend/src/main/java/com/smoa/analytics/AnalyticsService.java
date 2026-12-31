package com.smoa.analytics;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.access.AccessGrant;
import com.smoa.common.ApiException;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.ScopeType;
import com.smoa.records.PersonField;
import com.smoa.records.RecordRepository;
import com.smoa.records.RecordRepository.ActivityQuery;
import com.smoa.records.RecordRepository.PeopleQuery;
import com.smoa.reference.ReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

@Service
public class AnalyticsService {

    public record Query(String from, String to, String regionCode, String districtCode) {}
    public record DistrictOption(String regionCode, String districtCode, String name) {}
    public record DistrictTotals(String name, String regionCode, String districtCode,
            long people, long dropped, long findings, long activities, long minutes) {}
    public record StageTotal(String stage, long total) {}
    public record DayTotal(String day, long total) {}
    public record Dashboard(Query period, DistrictTotals totals, List<DistrictTotals> districts,
            List<StageTotal> stages, List<DayTotal> days) {}

    private final ObjectProvider<AnalyticsMapper> mapper;
    private final RecordRepository records;
    private final ScopeEnforcer enforcer;
    private final ReferenceRepository reference;

    public AnalyticsService(ObjectProvider<AnalyticsMapper> mapper,
            RecordRepository records, ScopeEnforcer enforcer, ReferenceRepository reference) {
        this.mapper = mapper;
        this.records = records;
        this.enforcer = enforcer;
        this.reference = reference;
    }

    public List<DistrictOption> districts(AccessGrant grant) { return districts(grant, null); }

    public List<DistrictOption> districts(AccessGrant grant, LocalDate asOf) {
        return districtNames(enforcer.effectiveScope(grant, asOf), asOf).entrySet().stream()
                .map(e -> new DistrictOption(e.getKey().regionCode(), e.getKey().districtCode(), e.getValue()))
                .toList();
    }

    @Transactional(readOnly = true)
    public Dashboard dashboard(AccessGrant grant, String from, String to, String region, String district) {
        Query query = period(from, to, region, district);
        LocalDate asOf = LocalDate.parse(query.to());
        DataScope scope = enforcer.effectiveScope(grant,asOf);
        Map<DistrictKey, String> names = districtNames(scope,asOf);
        List<Map<String, Object>> people = new ArrayList<>();
        List<Map<String, Object>> activities = new ArrayList<>();
        if (!scope.isEmptyAssignment()) {
            AnalyticsMapper sql = mapper.getIfAvailable();
            if (sql == null) {
                readMemory(query, scope, people, activities);
            } else {
                boolean unassigned = scope.type() == ScopeType.ALL && query.regionCode() == null;
                List<DistrictKey> districts = List.copyOf(scope.districts());
                var schema = sql.dashboardSchema();
                people = sql.selectPeopleMetrics(schema, query, districts, unassigned);
                activities = sql.selectActivityMetrics(schema, query, districts, unassigned);
            }
        }
        return summarize(query, names, people, activities, reference.displayCodes("JD01"));
    }

    static Query period(String from, String to, String region, String district) {
        LocalDate today = LocalDate.now(ZoneId.of("Asia/Seoul"));
        LocalDate end = date(to, today);
        LocalDate start = date(from, end.withDayOfMonth(1));
        if (start.isAfter(end) || start.plusDays(365).isBefore(end)) {
            throw ApiException.badRequest("INVALID_PERIOD", "조회 기간을 1년 이내로 지정하세요.");
        }
        if ((region != null || district != null) && !DistrictKey.valid(region, district)) {
            throw ApiException.badRequest("INVALID_DISTRICT", "지역과 구역을 함께 선택하세요.");
        }
        return new Query(start.toString(), end.toString(), region, district);
    }

    Map<DistrictKey, String> districtNames(DataScope scope) { return districtNames(scope,null); }

    Map<DistrictKey, String> districtNames(DataScope scope, LocalDate asOf) {
        Map<String, String> regions = new LinkedHashMap<>();
        reference.regions().forEach(r -> regions.put(r.regionCode(), r.name()));
        Map<DistrictKey, String> names = new LinkedHashMap<>();
        enforcer.districtsOn(asOf).stream().filter(d -> scope.covers(d.key()))
                .forEach(d -> names.put(d.key(), regions.getOrDefault(d.key().regionCode(), d.key().regionCode()) + " / " + d.name()));
        return names;
    }

    Map<String, String> classNames() {
        return reference.displayCodes("PS02");
    }

    private void readMemory(Query query, DataScope scope, List<Map<String, Object>> people,
            List<Map<String, Object>> activities) {
        final int batchSize = 200;
        for (int offset = 0; ; offset += batchSize) {
            var page = records.searchPeople(new PeopleQuery(null, query.regionCode(), query.districtCode(),
                    null, null, false, null, null, null, batchSize, offset), scope);
            page.forEach(person -> {
                Map<String, Object> row = new LinkedHashMap<>();
                putDistrict(row, person.districtKey());
                row.put("stage", person.stageId());
                row.put("day", Boolean.TRUE.equals(person.values().get(PersonField.DATE_UNKNOWN))
                        ? null : person.str(PersonField.FOUND_DATE));
                row.put("total", 1L);
                row.put("dropped", "dropped".equals(person.status()) ? 1L : 0L);
                people.add(row);
            });
            if (page.size() < batchSize) break;
        }
        for (int offset = 0; ; offset += batchSize) {
            var page = records.searchActivities(new ActivityQuery(null, null, query.regionCode(), query.districtCode(),
                    query.from(), query.to(), batchSize, offset), scope);
            page.forEach(activity -> {
                Map<String, Object> row = new LinkedHashMap<>();
                putDistrict(row, activity.districtKey());
                row.put("total", 1L);
                row.put("minutes", "노방".equals(activity.str(com.smoa.records.ActivityField.CLASSIFICATION2))
                        ? (long) activity.minutes() : 0L);
                activities.add(row);
            });
            if (page.size() < batchSize) break;
        }
    }

    private static Dashboard summarize(Query period, Map<DistrictKey, String> names,
            List<Map<String, Object>> people, List<Map<String, Object>> activities, Map<String, String> stageLabels) {
        Map<DistrictKey, Totals> districts = new LinkedHashMap<>();
        names.forEach((key, name) -> {
            if (period.regionCode() == null || key.equals(new DistrictKey(period.regionCode(), period.districtCode()))) {
                districts.put(key, new Totals(name, key));
            }
        });
        Totals overall = new Totals("합계", null);
        Map<String, Long> stages = new HashMap<>();
        Map<String, Long> days = new LinkedHashMap<>();
        LocalDate.parse(period.from()).datesUntil(LocalDate.parse(period.to()).plusDays(1))
                .forEach(day -> days.put(day.toString(), 0L));
        for (Map<String, Object> row : people) {
            long total = number(row, "total");
            long dropped = number(row, "dropped");
            String day = (String) row.get("day");
            boolean inPeriod = day != null && days.containsKey(day);
            Totals group = district(row, districts);
            group.people += total;
            group.dropped += dropped;
            overall.people += total;
            overall.dropped += dropped;
            String stage = (String) row.get("stage");
            stages.merge(stage == null ? "단계 미지정" : stage, total, Long::sum);
            if (inPeriod) {
                days.merge(day, total, Long::sum);
                group.findings += total;
                overall.findings += total;
            }
        }
        for (Map<String, Object> row : activities) {
            long total = number(row, "total");
            long minutes = number(row, "minutes");
            Totals group = district(row, districts);
            group.activities += total;
            group.minutes += minutes;
            overall.activities += total;
            overall.minutes += minutes;
        }
        List<String> stageOrder = stageLabels.entrySet().stream()
                .flatMap(code -> java.util.stream.Stream.of(code.getKey(), code.getValue())).toList();
        return new Dashboard(period, overall.view(), districts.values().stream().map(Totals::view).toList(),
                stages.keySet().stream().sorted(Comparator.comparingInt((String stage) -> ReferenceRepository.displayPosition(stageOrder, stage))
                                .thenComparing(Comparator.naturalOrder()))
                        .map(stage -> new StageTotal(stageLabels.getOrDefault(stage, stage), stages.get(stage))).toList(),
                days.entrySet().stream().map(e -> new DayTotal(e.getKey(), e.getValue())).toList());
    }

    private static Totals district(Map<String, Object> row, Map<DistrictKey, Totals> districts) {
        String region = (String) row.get("regionCode");
        String district = (String) row.get("districtCode");
        DistrictKey key = DistrictKey.valid(region, district) ? new DistrictKey(region, district) : null;
        return districts.computeIfAbsent(key, ignored -> new Totals("구역 미지정", null));
    }

    private static void putDistrict(Map<String, Object> row, DistrictKey district) {
        if (district == null) return;
        row.put("regionCode", district.regionCode());
        row.put("districtCode", district.districtCode());
    }

    private static long number(Map<String, Object> row, String key) {
        return ((Number) row.get(key)).longValue();
    }

    static LocalDate date(String value, LocalDate fallback) {
        if (value == null || value.isBlank()) return fallback;
        try {
            LocalDate date = LocalDate.parse(value);
            if (date.getYear() < 1900 || date.getYear() > 2200) throw new DateTimeException("date");
            return date;
        } catch (DateTimeException ex) {
            throw ApiException.badRequest("INVALID_PERIOD", "날짜를 확인하세요.");
        }
    }

    private static final class Totals {
        private final String name;
        private final DistrictKey district;
        private long people;
        private long dropped;
        private long findings;
        private long activities;
        private long minutes;

        Totals(String name, DistrictKey district) {
            this.name = name;
            this.district = district;
        }

        DistrictTotals view() {
            return new DistrictTotals(name, district == null ? null : district.regionCode(),
                    district == null ? null : district.districtCode(), people, dropped, findings, activities, minutes);
        }
    }
}
