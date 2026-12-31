package com.smoa.analytics;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.access.AccessGrant;
import com.smoa.analysis.PerformanceParticipation;
import com.smoa.callingsheet.PhoneMasker;
import com.smoa.common.ApiException;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.ScopeType;
import com.smoa.program.ProgramAction;
import com.smoa.reference.ReferenceRepository;
import com.smoa.settings.SystemSettingsService;

@Service
@Profile({"local", "prod"})
public class PerformanceService {

    public record Filter(String from, String to, String regionCode, String districtCode, String className,
            String classification, String mode, String employment,
            @com.fasterxml.jackson.annotation.JsonIgnore List<ClassReportScope.ClassKey> classScope,
            Integer ageFrom, Integer ageTo, boolean ageUnknown,
            @com.fasterxml.jackson.annotation.JsonIgnore boolean stagesOnly) {
        public Filter(String from, String to, String regionCode, String districtCode, String className,
                String classification, String mode, String employment, List<ClassReportScope.ClassKey> classScope,
                Integer ageFrom, Integer ageTo, boolean ageUnknown) {
            this(from, to, regionCode, districtCode, className, classification, mode, employment, classScope,
                    ageFrom, ageTo, ageUnknown, false);
        }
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
    public record FindingSlot(String selection, String place, int weekday, Integer hour, long count, int contributors) {}
    public record DayWork(String selection, int weekday, int logged, int active, long minutes, int reports) {}
    public record ParticipationChange(String selection, int continued, int started, int paused, int inactive) {}
    public record Window(String from, String to, List<Line> rows, Map<String, Long> total, List<FindingSlot> patterns,
            List<DayWork> byDay, List<ParticipationChange> participationChanges) {
        Window(String from, String to, List<Line> rows, Map<String, Long> total) {
            this(from, to, rows, total, List.of(), List.of(), List.of());
        }
    }
    public record Growth(String period, String anchor, Window current, Window previous, List<Metric> metrics, List<Window> history) {}
    private record Report(ClassReportScope.Access access, Filter filter, String selected,
            Map<DistrictKey, String> names, Map<String, String> classes, Map<String, Object> schema,
            Map<String, Integer> memberRanks) {}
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
    private final SystemSettingsService settings;
    private final PerformanceParticipation participation;

    public PerformanceService(AnalyticsService analytics, AnalyticsMapper mapper, PerformanceParticipation participation,
            ClassReportScope classScopes, SystemSettingsService settings) {
        this.analytics = analytics;
        this.mapper = mapper;
        this.participation = participation;
        this.classScopes = classScopes;
        this.settings = settings;
    }

    public Overview overview(AccessGrant grant, String program, String from, String to, String region, String district,
            String className, String classification) {
        return overview(grant, program, from, to, region, district, className, classification, null, null, false);
    }

    @Transactional(readOnly = true)
    public Overview overview(AccessGrant grant, String program, String from, String to, String region, String district,
            String className, String classification, String employment, String member, boolean allPeriod) {
        return overview(grant, program, from, to, region, district, className, classification, employment, member,
                allPeriod, null, null, false);
    }

    @Transactional(readOnly = true)
    public Overview overview(AccessGrant grant, String program, String from, String to, String region, String district,
            String className, String classification, String employment, String member, boolean allPeriod,
            Integer ageFrom, Integer ageTo, boolean ageUnknown) {
        var ages = new TargetAgeFilter(ageFrom, ageTo, ageUnknown);
        var query = reportPeriod(from, to, region, district, allPeriod);
        var report = prepare(grant, program, query, className, classification, employment, member, ages);
        return summarize(grant, program, report, report.filter());
    }

    @Transactional(readOnly = true)
    public Growth growth(AccessGrant grant, String program, String period, String rawAnchor, String region, String district,
            String className, String classification, String employment, String member,
            Integer ageFrom, Integer ageTo, boolean ageUnknown) {
        if (!List.of("regionData", "memberData", "classData").contains(program)
                || !grant.canAll(program, ProgramAction.ACCESS, ProgramAction.READ)) {
            throw ApiException.forbidden("OUT_OF_SCOPE", "성장 분석 조회 권한이 없습니다.");
        }
        if (!"memberData".equals(program) && member != null && !member.isBlank()) {
            throw ApiException.badRequest("INVALID_FILTER", "개인별 데이터에서만 인도자를 지정할 수 있습니다.");
        }
        var read = grant.forProgram(program, ProgramAction.READ);
        var ages = new TargetAgeFilter(ageFrom, ageTo, ageUnknown);
        var today = LocalDate.now(ZoneId.of("Asia/Seoul"));
        var anchor = AnalyticsService.date(rawAnchor, today);
        if (anchor.isAfter(today)) throw ApiException.badRequest("INVALID_PERIOD", "기준일은 오늘까지 선택할 수 있습니다.");
        if ("trend".equals(period)) {
            var ends = List.of(anchor,anchor.minusWeeks(1),anchor.minusWeeks(2),
                    anchor.minusMonths(1),anchor.minusMonths(2),anchor.minusMonths(3));
            var query = reportPeriod(ends.getLast().minusDays(6).toString(),anchor.toString(),region,district,false);
            var report = prepare(read,program,query,className,classification,employment,member,ages);
            var f = report.filter();
            var scope = report.access().scope();
            var context = new Filter(f.from(),f.to(),region,district,f.className(),null,f.mode(),f.employment(),f.classScope());
            var facts = new java.util.ArrayList<Map<String,Object>>();
            if (!scope.isEmptyAssignment()) {
                var allowed = List.copyOf(scope.districts());
                boolean unassigned = scope.type()==ScopeType.ALL && region==null;
                facts.addAll(mapper.growthFacts(report.schema(),context,allowed,unassigned));
                facts.addAll(mapper.growthFindings(report.schema(),f,allowed,unassigned));
            }
            var signals = new GrowthSignals();
            var windows = new java.util.ArrayList<Window>();
            for (var end : ends) {
                windows.add(signals.combine(window(read,program,report,end.minusDays(6),end), facts,context,
                        report.access(),report.selected(),report.names(),report.classes()));
            }
            return new Growth(period,anchor.toString(),windows.getFirst(),windows.get(1),STAGES,windows.subList(2,windows.size()));
        }
        var dates = GrowthPeriod.of(period, anchor, "week".equals(period) ? settings.read(read).weekStart() : 0);
        var query = reportPeriod(dates.from().toString(), dates.to().toString(), region, district, false);
        var report = prepare(read, program, query, className, classification, employment, member, ages);
        return new Growth(period, anchor.toString(),
                window(read, program, report, dates.from(), dates.to()),
                window(read, program, report, dates.previousFrom(), dates.previousTo()), STAGES,List.of());
    }

    // Sub-periods limit event dates. All rows in a single comparison use the same reporting roster.
    private Window window(AccessGrant grant, String program, Report report, LocalDate start, LocalDate end) {
        var f = report.filter();
        var filter = new Filter(start.toString(), end.toString(), f.regionCode(), f.districtCode(), f.className(),
                f.classification(), f.mode(), f.employment(), f.classScope(), f.ageFrom(), f.ageTo(), f.ageUnknown(), true);
        var result = summarize(grant, program, report, filter);
        return new Window(filter.from(), filter.to(), result.rows(), result.total());
    }

    private Report prepare(AccessGrant grant, String program, AnalyticsService.Query query, String className,
            String classification, String employment, String member, TargetAgeFilter ages) {
        String mode = switch (program) {
            case "memberData" -> "MEMBER";
            case "classData" -> "CLASS";
            case "stagePerformance", "regionData" -> "STAGE";
            default -> throw ApiException.notFound("통계 메뉴를 찾을 수 없습니다.");
        };
        var asOf = query.to()==null ? null : java.time.LocalDate.parse(query.to());
        var access = classScopes.resolve(grant, program,asOf);
        String selectedClass = access.classFilter(optional(className, 60));
        Filter filter = new Filter(query.from(), query.to(), query.regionCode(), query.districtCode(),
                selectedClass, optional(classification, 60), mode, optional(employment, 60), access.classes(),
                ages.from(), ages.to(), ages.unknown());
        var scope = access.scope();
        if (query.regionCode() != null && !scope.covers(new DistrictKey(query.regionCode(), query.districtCode()))) {
            throw ApiException.forbidden("OUT_OF_SCOPE", "접근할 수 없는 구역입니다.");
        }
        String selected = optional(member, 60);
        if (scope.isEmptyAssignment()) return new Report(access, filter, selected, Map.of(), Map.of(), Map.of(), Map.of());
        var schema = mapper.dashboardSchema();
        return new Report(access, filter, selected, analytics.districtNames(scope,asOf),
                "CLASS".equals(mode) ? analytics.classNames() : Map.of(), schema,
                "MEMBER".equals(mode) ? ReportFilterOptions.memberOrder(mapper, schema, scope, asOf) : Map.of());
    }

    private Overview summarize(AccessGrant grant, String program, Report report, Filter filter) {
        var access = report.access();
        var scope = access.scope();
        String mode = filter.mode(), region = filter.regionCode(), district = filter.districtCode(), selected = report.selected();
        boolean stageView = filter.stagesOnly() || "STAGE".equals(mode);
        List<Metric> metrics = stageView ? STAGES : ALL_METRICS;
        var transitions = new java.util.ArrayList<Transition>();
        for (int i = 1; !filter.stagesOnly() && i < STAGES.size(); i++) {
            Metric source = STAGES.get(i - 1);
            transitions.add(new Transition(source.key(), STAGES.get(i).key(), source.key() + "Advanced"));
            if (i == 1 && !program.equals("regionData")) transitions.add(new Transition("findings", "findA", "findingsToFindA"));
        }
        var counts = new java.util.ArrayList<>(metrics);
        transitions.forEach(t -> counts.add(new Metric(t.advanced(), t.advanced())));
        Map<String, Long> total = zero(counts);
        if (scope.isEmptyAssignment()) return new Overview(filter, metrics, List.of(), total, transitions, PerformanceParticipation.Summary.empty());
        List<DistrictKey> allowed = List.copyOf(scope.districts());
        Map<DistrictKey, String> names = report.names();
        boolean unassigned = scope.type() == ScopeType.ALL && region == null;
        var schema = report.schema();
        if (filter.stagesOnly() && !java.util.Objects.equals(filter.to(), report.filter().to())) {
            schema = new java.util.HashMap<>(schema);
            schema.put("comparisonRosterDate", report.filter().to());
        }
        List<Map<String, Object>> findings = mapper.selectPerformancePeople(schema, filter, allowed, unassigned);
        var detail = stageView ? PerformanceParticipation.Summary.empty() : participation.read(grant, scope, filter, selected, names);
        Map<Group, String> labels = new LinkedHashMap<>();
        Map<Group, Map<String, Long>> rows = new LinkedHashMap<>();
        boolean combineClasses = "CLASS".equals(mode);
        Map<String, String> classes = report.classes();
        for (var source : List.of(findings, detail.counts())) {
            for (var row : source) {
                var rowRegion = java.util.Objects.toString(row.get("regionCode"), "");
                var rowDistrict = java.util.Objects.toString(row.get("districtCode"), "");
                if (filter.stagesOnly() || access.classes() != null) {
                    var key = DistrictKey.valid(rowRegion, rowDistrict) ? new DistrictKey(rowRegion, rowDistrict) : null;
                    if (!scope.covers(key) || region != null && (!region.equals(rowRegion) || !district.equals(rowDistrict))) continue;
                }
                String groupKey = java.util.Objects.toString(row.get("groupKey"), "");
                if (!access.includes(rowRegion, groupKey)) continue;
                if (combineClasses && !ReportFilterOptions.visibleClass(groupKey, classes)) continue;
                if (selected == null || selected.equals(ReportFilterOptions.memberKey(row, "groupKey"))) {
                    accumulate(counts, row, total, labels, rows, combineClasses, classes);
                }
            }
        }
        List<DistrictKey> districtOrder = List.copyOf(names.keySet());
        List<String> classOrder = List.copyOf(classes.keySet());
        Comparator<String> korean = java.text.Collator.getInstance(Locale.KOREAN)::compare;
        var memberRanks = report.memberRanks();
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
            return new Line(districtName, filter.stagesOnly() ? PhoneMasker.maskForDisplay(label) : label, selection, rows.get(group));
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
        String code = combineClasses ? ReportFilterOptions.classCode(classes, raw) : raw;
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
