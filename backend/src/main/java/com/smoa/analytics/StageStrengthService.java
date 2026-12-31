package com.smoa.analytics;

import java.text.Collator;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.access.AccessGrant;
import com.smoa.analytics.AnalyticsService.Query;
import com.smoa.analytics.PerformanceService.Filter;
import com.smoa.analytics.PerformanceService.Metric;
import com.smoa.callingsheet.PhoneMasker;
import com.smoa.common.ApiException;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.module.mapper.StageStrengthMapper;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.ScopeType;
import com.smoa.reference.ReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

@Service
@Profile({"local", "prod"})
public class StageStrengthService {
    private static final List<Metric> STAGES = PerformanceService.stageMetrics();
    private static final int DETAIL_SIZE = 50;
    private static final String NO_DISTRICT = "구역 미지정";
    private static final String NO_CLASS = "반 미지정";

    public record Stage(String key, String label, long count, Double rate, Double deviation, Double per100) {}
    public record Benchmark(String key, String label, int groups, Double average, Double per100) {}
    public record Row(String label, String regionCode, String districtCode, String className,
            boolean benchmarkEligible, long workers, List<Stage> stages) {}
    public record Summary(Query period, String grouping, Row total, List<Row> rows, List<Benchmark> benchmarks) {}
    public record DetailFilter(String stage, String className, boolean withoutDistrict, int pageSize, int offset) {}
    public record BasisRow(String date, String name, String district, String className) {}
    public record Basis(Metric stage, long total, int page, int size, List<BasisRow> rows) {}

    private record Group(DistrictKey district, String className) {
        boolean eligible() { return district != null || className != null && !className.isEmpty(); }
    }

    private record Worker(String id, DistrictKey district, String name) {}

    private static final class Bucket {
        final long[] counts = new long[STAGES.size()];
        final Set<Worker> workers = new HashSet<>();

        void addCounts(Map<String, Object> values) {
            for (int i = 0; i < counts.length; i++) {
                if (values.get(STAGES.get(i).key()) instanceof Number number) counts[i] += number.longValue();
            }
        }
    }

    private final AnalyticsService analytics;
    private final AnalyticsMapper performance;
    private final StageStrengthMapper mapper;
    private final ScopeEnforcer enforcer;

    StageStrengthService(AnalyticsService analytics, AnalyticsMapper performance, StageStrengthMapper mapper, ScopeEnforcer enforcer) {
        this.analytics = analytics;
        this.performance = performance;
        this.mapper = mapper;
        this.enforcer = enforcer;
    }

    @Transactional(readOnly = true)
    public Summary summary(AccessGrant grant, String from, String to, String region, String district, String grouping) {
        Query query = AnalyticsService.period(from, to, region, district);
        boolean byClass = switch (grouping == null ? "district" : grouping) {
            case "district" -> false;
            case "class" -> true;
            default -> throw invalid();
        };
        DataScope scope = enforcer.effectiveScope(grant,java.time.LocalDate.parse(query.to()));
        Map<DistrictKey, String> districts = analytics.districtNames(scope,java.time.LocalDate.parse(query.to()));
        Map<String, String> classes = byClass ? analytics.classNames() : Map.of();
        var buckets = new LinkedHashMap<Group, Bucket>();
        var total = new Bucket();
        if (hasScope(scope, query)) {
            var allowed = List.copyOf(scope.districts());
            var filter = filter(query, byClass, query.from());
            boolean unassigned = scope.type() == ScopeType.ALL && region == null;
            var schema = performance.dashboardSchema();
            if (byClass) {
                for (String value : mapper.selectRosterClasses(filter, allowed)) {
                    buckets.putIfAbsent(new Group(null, classKey(value)), new Bucket());
                }
            } else {
                districts.keySet().stream().filter(key -> includes(query, key))
                        .forEach(key -> buckets.put(new Group(key, null), new Bucket()));
            }
            for (var values : performance.selectPerformancePeople(schema, filter, allowed, unassigned)) {
                var key = group(values, "groupKey", byClass);
                buckets.computeIfAbsent(key, ignored -> new Bucket()).addCounts(values);
                total.addCounts(values);
            }
            var workerFilter = filter(query, byClass, LocalDate.parse(query.from()).minusDays(1).toString());
            for (var values : mapper.selectWorkers(schema, workerFilter, allowed, unassigned, query.from())) {
                String id = text(values, "workerId");
                Worker worker = id == null ? new Worker(null, districtKey(values), text(values, "workerName"))
                        : new Worker(id, null, null);
                buckets.computeIfAbsent(group(values, "className", byClass), ignored -> new Bucket()).workers.add(worker);
                total.workers.add(worker);
            }
        }
        var benchmarks = benchmarks(buckets);
        List<DistrictKey> districtOrder = List.copyOf(districts.keySet());
        List<String> classOrder = List.copyOf(classes.keySet());
        var rows = buckets.keySet().stream()
                .sorted(Comparator.comparing(Group::eligible).reversed()
                        .thenComparingInt(group -> ReferenceRepository.displayPosition(districtOrder, group.district()))
                        .thenComparingInt(group -> ReferenceRepository.displayPosition(classOrder, group.className()))
                        .thenComparing(group -> group.className() == null ? "" : group.className(),
                                Collator.getInstance(Locale.KOREAN)))
                .map(group -> row(group, buckets.get(group), districts, classes, benchmarks))
                .toList();
        return new Summary(query, byClass ? "class" : "district", row(null, total, districts, classes, benchmarks), rows, benchmarks);
    }

    @Transactional(readOnly = true)
    public Basis basis(AccessGrant grant, String from, String to, String region, String district, String stage,
            String className, boolean withoutDistrict, int page) {
        return basis(grant, from, to, region, district, stage, className, withoutDistrict, page, null);
    }

    @Transactional(readOnly = true)
    public Basis basis(AccessGrant grant, String from, String to, String region, String district, String stage,
            String className, boolean withoutDistrict, int page, Integer requestedSize) {
        Query query = AnalyticsService.period(from, to, region, district);
        Metric metric = STAGES.stream().filter(item -> item.key().equals(stage)).findFirst().orElseThrow(StageStrengthService::invalid);
        int size = requestedSize == null ? DETAIL_SIZE : requestedSize;
        if (page < 1 || page > 100_000 || size < 1 || size > 100 || className != null && className.length() > 60
                || withoutDistrict && region != null) throw invalid();
        DataScope scope = enforcer.effectiveScope(grant,java.time.LocalDate.parse(query.to()));
        boolean unassigned = scope.type() == ScopeType.ALL && region == null;
        if (!hasScope(scope, query) || withoutDistrict && !unassigned) return new Basis(metric, 0, page, size, List.of());
        var detail = new DetailFilter(stage, className == null ? null : classKey(className), withoutDistrict, size, (page - 1) * size);
        var filter = filter(query, false, query.from());
        var allowed = List.copyOf(scope.districts());
        var schema = performance.dashboardSchema();
        long total = mapper.countBasis(schema, filter, allowed, unassigned, detail);
        if (total <= detail.offset()) return new Basis(metric, total, page, size, List.of());
        Map<DistrictKey, String> districts = analytics.districtNames(scope,java.time.LocalDate.parse(query.to()));
        Map<String, String> classes = analytics.classNames();
        var rows = mapper.selectBasis(schema, filter, allowed, unassigned, detail).stream()
                .map(value -> new BasisRow(dateLabel(text(value, "eventDate")), PhoneMasker.maskForDisplay(text(value, "personName")),
                        districtLabel(districts, districtKey(value)), classLabel(classKey(text(value, "className")), classes)))
                .toList();
        return new Basis(metric, total, page, size, rows);
    }

    private static Filter filter(Query query, boolean byClass, String start) {
        return new Filter(start, query.to(), query.regionCode(), query.districtCode(), null, null, byClass ? "CLASS" : "STAGE");
    }

    private static List<Benchmark> benchmarks(Map<Group, Bucket> buckets) {
        var comparable = buckets.entrySet().stream().filter(entry -> entry.getKey().eligible()).map(Map.Entry::getValue).toList();
        var results = new ArrayList<Benchmark>(STAGES.size());
        for (int i = 0; i < STAGES.size(); i++) {
            long counts = 0, workerCounts = 0, workers = 0;
            for (Bucket group : comparable) {
                counts += group.counts[i];
                if (!group.workers.isEmpty()) {
                    workerCounts += group.counts[i];
                    workers += group.workers.size();
                }
            }
            Metric metric = STAGES.get(i);
            results.add(new Benchmark(metric.key(), metric.label(), comparable.size(),
                    comparable.isEmpty() ? null : (double) counts / comparable.size(), percent(workerCounts, workers)));
        }
        return List.copyOf(results);
    }

    private static Row row(Group key, Bucket bucket, Map<DistrictKey, String> districts, Map<String, String> classes,
            List<Benchmark> benchmarks) {
        boolean eligible = key != null && key.eligible();
        var stages = new ArrayList<Stage>(STAGES.size());
        for (int i = 0; i < STAGES.size(); i++) {
            Metric metric = STAGES.get(i);
            long count = bucket.counts[i];
            Double mean = benchmarks.get(i).average();
            Double deviation = eligible && mean != null && mean > 0 ? 100 * (count - mean) / mean : null;
            stages.add(new Stage(metric.key(), metric.label(), count, percent(count, bucket.counts[Math.max(i - 1, 0)]),
                    deviation, percent(count, bucket.workers.size())));
        }
        DistrictKey district = key == null ? null : key.district();
        String className = key == null ? null : key.className();
        String label = key == null ? "전체" : className != null ? classLabel(className, classes) : districtLabel(districts, district);
        return new Row(label, district == null ? null : district.regionCode(), district == null ? null : district.districtCode(),
                className, eligible, bucket.workers.size(), List.copyOf(stages));
    }

    private static Double percent(long count, long denominator) {
        return denominator > 0 ? 100.0 * count / denominator : null;
    }

    private static boolean hasScope(DataScope scope, Query query) {
        return !scope.isEmptyAssignment() && (query.regionCode() == null || scope.covers(new DistrictKey(query.regionCode(), query.districtCode())));
    }

    private static boolean includes(Query query, DistrictKey key) {
        return query.regionCode() == null || key.equals(new DistrictKey(query.regionCode(), query.districtCode()));
    }

    private static Group group(Map<String, Object> values, String classField, boolean byClass) {
        return byClass ? new Group(null, classKey(text(values, classField))) : new Group(districtKey(values), null);
    }

    private static DistrictKey districtKey(Map<String, Object> values) {
        String region = text(values, "regionCode");
        String district = text(values, "districtCode");
        return DistrictKey.valid(region, district) ? new DistrictKey(region, district) : null;
    }

    private static String text(Map<String, Object> values, String key) {
        Object value = values.get(key);
        return value == null ? null : value.toString();
    }

    private static String classKey(String value) {
        return value == null ? "" : value.strip().replaceFirst("^(\\d+)\\s*반$", "$1");
    }

    private static String classLabel(String value, Map<String, String> classes) {
        return value.isEmpty() ? NO_CLASS : classes.getOrDefault(value, value.matches("[0-9]+") ? value + "반" : value);
    }

    private static String districtLabel(Map<DistrictKey, String> districts, DistrictKey key) {
        return key == null ? NO_DISTRICT : districts.getOrDefault(key, NO_DISTRICT);
    }

    private static String dateLabel(String value) {
        return value != null && value.matches("[0-9]{8}")
                ? value.substring(0, 4) + "-" + value.substring(4, 6) + "-" + value.substring(6) : value;
    }

    private static ApiException invalid() {
        return ApiException.badRequest("INVALID_STAGE_STRENGTH_FILTER", "조회할 단계와 조직, 페이지를 확인하세요.");
    }
}
