package com.smoa.analytics;

import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;

import com.smoa.access.AccessGrant;
import com.smoa.common.ApiException;
import com.smoa.analysis.PerformanceParticipation;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.ScopeType;
import com.smoa.reference.ReferenceRepository;

@Service
@Profile({"local", "prod"})
public class PerformanceService {

    public record Filter(String from, String to, String regionCode, String districtCode, String className,
            String classification, String mode, String employment,
            @com.fasterxml.jackson.annotation.JsonIgnore List<ClassReportScope.ClassKey> classScope,
            Integer ageFrom, Integer ageTo, boolean ageUnknown) {
        public Filter(String from, String to, String regionCode, String districtCode, String className,
                String classification, String mode, String employment, List<ClassReportScope.ClassKey> classScope) {
            this(from, to, regionCode, districtCode, className, classification, mode, employment, classScope, null, null, false);
        }
        public Filter(String from, String to, String regionCode, String districtCode, String className,
                String classification, String mode, String employment) {
            this(from, to, regionCode, districtCode, className, classification, mode, employment, null);
        }
        public Filter(String from, String to, String regionCode, String districtCode, String className,
                String classification, String mode) {
            this(from, to, regionCode, districtCode, className, classification, mode, null);
        }
    }

    public record Metric(String key, String label) {}
    public record Line(String district, String group, String selection, Map<String, Long> values) {}
    public record Transition(String from, String to, String advanced) {}
    public record Overview(Filter period, List<Metric> metrics, List<Line> rows, Map<String, Long> total,
            List<Transition> transitions, PerformanceParticipation.Summary participation) {}
    private record Group(DistrictKey key, String code) {
        String memberKey() {
            return ReportFilterOptions.memberKey(key == null ? "" : key.regionCode(), key == null ? "" : key.districtCode(), code);
        }
    }

    private static final List<Metric> STAGES = List.of(
            new Metric("findings", "찾B"), new Metric("manpik", "만픽"), new Metric("findA", "찾A"),
            new Metric("habB", "합B"), new Metric("habA", "합A"), new Metric("youngTta", "영따"),
            new Metric("bokshin", "복음방"), new Metric("cardReceived", "신카접수"),
            new Metric("centerRegistered", "센터등록"));
    private static final List<Metric> ACTIVITY = List.of(new Metric("activities", "활동 건수"),
            new Metric("minutes", "노방 순활동 시간(분)"), new Metric("matched", "본인 활동 중 찾기"));
    private static final List<Metric> ALL_METRICS = java.util.stream.Stream.concat(STAGES.stream(), ACTIVITY.stream()).toList();

    static List<Metric> stageMetrics() {
        return STAGES;
    }

    private final AnalyticsService analytics;
    private final AnalyticsMapper mapper;
    private final ClassReportScope classScopes;

    private final PerformanceParticipation participation;

    public PerformanceService(AnalyticsService analytics, AnalyticsMapper mapper, PerformanceParticipation participation,
            ClassReportScope classScopes) {
        this.analytics = analytics;
        this.mapper = mapper;
        this.participation = participation;
        this.classScopes = classScopes;
    }

    public Overview overview(AccessGrant grant, String program, String from, String to, String region, String district,
            String className, String classification) {
        return overview(grant, program, from, to, region, district, className, classification, null, null, false);
    }

    @org.springframework.transaction.annotation.Transactional(readOnly = true)
    public Overview overview(AccessGrant grant, String program, String from, String to, String region, String district,
            String className, String classification, String employment, String member, boolean allPeriod) {
        return overview(grant, program, from, to, region, district, className, classification, employment, member,
                allPeriod, null, null, false);
    }

    @org.springframework.transaction.annotation.Transactional(readOnly = true)
    public Overview overview(AccessGrant grant, String program, String from, String to, String region, String district,
            String className, String classification, String employment, String member, boolean allPeriod,
            Integer ageFrom, Integer ageTo, boolean ageUnknown) {
        var ages = new TargetAgeFilter(ageFrom, ageTo, ageUnknown);
        var query = reportPeriod(from, to, region, district, allPeriod);
        String mode = switch (program) {
            case "memberData" -> "MEMBER";
            case "classData" -> "CLASS";
            case "stagePerformance", "regionData" -> "STAGE";
            default -> throw ApiException.notFound("통계 메뉴를 찾을 수 없습니다.");
        };
        var access = classScopes.resolve(grant, program);
        String selectedClass = access.classFilter(optional(className, 60));
        Filter filter = new Filter(query.from(), query.to(), query.regionCode(), query.districtCode(),
                selectedClass, optional(classification, 60), mode, optional(employment, 60), access.classes(),
                ages.from(), ages.to(), ages.unknown());
        boolean stageView = "STAGE".equals(mode);
        List<Metric> metrics = stageView ? STAGES : ALL_METRICS;
        var scope = access.scope();
        if (region != null && !scope.covers(new DistrictKey(region, district))) {
            throw ApiException.forbidden("OUT_OF_SCOPE", "접근할 수 없는 구역입니다.");
        }
        String selected = optional(member, 60);
        var transitions = new java.util.ArrayList<Transition>();
        for (int i = 1; i < STAGES.size(); i++) {
            Metric source = STAGES.get(i - 1);
            transitions.add(new Transition(source.key(), STAGES.get(i).key(), source.key() + "Advanced"));
            if (i == 1 && !program.equals("regionData")) transitions.add(new Transition("findings", "findA", "findingsToFindA"));
        }
        var counts = new java.util.ArrayList<>(metrics);
        transitions.forEach(t -> counts.add(new Metric(t.advanced(), t.advanced())));
        Map<String, Long> total = zero(counts);
        if (scope.isEmptyAssignment()) return new Overview(filter, metrics, List.of(), total, transitions, PerformanceParticipation.Summary.empty());
        List<DistrictKey> allowed = List.copyOf(scope.districts());
        Map<DistrictKey, String> names = analytics.districtNames(scope);
        boolean unassigned = scope.type() == ScopeType.ALL;
        Map<String, Object> schema = mapper.dashboardSchema();
        List<Map<String, Object>> findings = mapper.selectPerformancePeople(schema, filter, allowed, unassigned);
        var detail = stageView ? PerformanceParticipation.Summary.empty() : participation.read(grant, scope, filter, selected, names);
        Map<Group, String> labels = new LinkedHashMap<>();
        Map<Group, Map<String, Long>> rows = new LinkedHashMap<>();
        boolean combineClasses = "CLASS".equals(mode);
        Map<String, String> classes = combineClasses ? analytics.classNames() : Map.of();
        for (var source : List.of(findings, detail.counts())) {
            for (var row : source) {
                var rowRegion = java.util.Objects.toString(row.get("regionCode"), "");
                var rowDistrict = java.util.Objects.toString(row.get("districtCode"), "");
                if (access.classes() != null && (!DistrictKey.valid(rowRegion, rowDistrict)
                        || !scope.covers(new DistrictKey(rowRegion, rowDistrict)))) continue;
                if (!access.includes(java.util.Objects.toString(row.get("regionCode"), ""),
                        java.util.Objects.toString(row.get("groupKey"), ""))) continue;
                if (combineClasses && !ReportFilterOptions.visibleClass(java.util.Objects.toString(row.get("groupKey"), ""), classes)) continue;
                if (selected == null || selected.equals(ReportFilterOptions.memberKey(row, "groupKey"))) {
                    accumulate(counts, row, total, labels, rows, combineClasses, classes);
                }
            }
        }
        List<DistrictKey> districtOrder = List.copyOf(names.keySet());
        List<String> classOrder = List.copyOf(classes.keySet());
        Comparator<String> korean = java.text.Collator.getInstance(Locale.KOREAN)::compare;
        var memberRanks = mode.equals("MEMBER") ? ReportFilterOptions.memberOrder(mapper, schema, scope) : Map.<String, Integer>of();
        Comparator<Group> displayOrder = Comparator
                .comparingInt((Group group) -> ReferenceRepository.displayPosition(districtOrder, group.key()))
                .thenComparingInt(group -> memberRanks.getOrDefault(group.memberKey(), Integer.MAX_VALUE))
                .thenComparingInt(group -> ReferenceRepository.displayPosition(classOrder, group.code()))
                .thenComparing(group -> labels.getOrDefault(group, group.code()), korean)
                .thenComparing(Group::code);
        List<Line> lines = rows.keySet().stream().sorted(displayOrder).map(group -> {
            String districtName = combineClasses
                    ? (region == null ? "조회 구역 전체" : names.getOrDefault(new DistrictKey(region, district), "선택 구역"))
                    : names.getOrDefault(group.key(), "구역 미지정");
            String label = switch (mode) {
                case "MEMBER" -> labels.getOrDefault(group, "활동자·인도자 미입력");
                case "CLASS" -> group.code().isEmpty() ? "반 미지정" : classes.getOrDefault(group.code(), group.code());
                default -> "";
            };
            String selection = combineClasses ? group.code() : group.memberKey();
            return new Line(districtName, label, selection, rows.get(group));
        }).toList();
        return new Overview(filter, metrics, lines, total, transitions, detail);
    }

    public static AnalyticsService.Query reportPeriod(String rawFrom, String rawTo, String region, String district, boolean open) {
        var today = java.time.LocalDate.now(java.time.ZoneId.of("Asia/Seoul"));
        var end = AnalyticsService.date(rawTo, open ? null : today);
        var start = AnalyticsService.date(rawFrom, open ? null : end.withDayOfMonth(1));
        if (start != null && end != null && start.isAfter(end)) {
            throw ApiException.badRequest("INVALID_PERIOD", "시작일은 종료일보다 늦을 수 없습니다.");
        }
        if ((region != null || district != null) && !DistrictKey.valid(region, district)) {
            throw ApiException.badRequest("INVALID_DISTRICT", "지역과 구역을 함께 지정하세요.");
        }
        return new AnalyticsService.Query(start == null ? null : start.toString(), end == null ? null : end.toString(), region, district);
    }

    private static void accumulate(List<Metric> metrics, Map<String, Object> row, Map<String, Long> total,
            Map<Group, String> labels, Map<Group, Map<String, Long>> rows, boolean combineClasses, Map<String, String> classes) {
        String region = (String) row.get("regionCode");
        String district = (String) row.get("districtCode");
        DistrictKey key = DistrictKey.valid(region, district) ? new DistrictKey(region, district) : null;
        String raw = java.util.Objects.toString(row.get("groupKey"), "");
        String code = combineClasses && !classes.containsKey(raw) ? classes.entrySet().stream()
                .filter(e -> raw.equals(e.getValue())).map(Map.Entry::getKey).findFirst().orElse(raw) : raw;
        Group group = new Group(combineClasses ? null : key, code);
        String name = (String) row.get("itemName");
        if (name != null && !name.isBlank()) labels.putIfAbsent(group, name);
        Map<String, Long> values = rows.computeIfAbsent(group, ignored -> zero(metrics));
        for (Metric metric : metrics) {
            Object value = row.get(metric.key());
            if (value instanceof Number number) {
                values.merge(metric.key(), number.longValue(), Long::sum);
                total.merge(metric.key(), number.longValue(), Long::sum);
            }
        }
    }

    private static Map<String, Long> zero(List<Metric> metrics) {
        Map<String, Long> values = new LinkedHashMap<>();
        for (Metric metric : metrics) values.put(metric.key(), 0L);
        return values;
    }

    private static String optional(String value, int limit) {
        if (value == null || value.isBlank()) return null;
        if (value.length() > limit) throw ApiException.badRequest("INVALID_FILTER", "조회 조건을 확인하세요.");
        return value.strip();
    }
}
