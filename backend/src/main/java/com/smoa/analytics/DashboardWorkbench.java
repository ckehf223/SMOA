package com.smoa.analytics;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.smoa.access.AccessGrant;
import com.smoa.analysis.AnalysisData.Filter;
import com.smoa.analysis.DashboardActivityMetrics;
import com.smoa.analysis.DatabaseAnalysis;
import com.smoa.analytics.StageFlowService.Stage;
import com.smoa.common.ApiException;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.organization.BusinessService;
import com.smoa.organization.BusinessService.ActivityCoverage;
import com.smoa.organization.BusinessService.DashboardRegionalActivity;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.ScopeType;
import com.smoa.program.ProgramAction;
import com.smoa.reference.ReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

@Service
@Profile({"local", "prod"})
public class DashboardWorkbench {
    private final StageFlowMapper stages;
    private final AnalyticsMapper analytics;
    private final DashboardWorkbenchMapper mapper;
    private final DatabaseAnalysis database;
    private final BusinessService organization;
    private final ReferenceRepository reference;
    private final ScopeEnforcer enforcer;
    private final AnalyticsService summary;

    public DashboardWorkbench(StageFlowMapper stages, AnalyticsMapper analytics, DashboardWorkbenchMapper mapper,
            DatabaseAnalysis database, BusinessService organization, ReferenceRepository reference, ScopeEnforcer enforcer, AnalyticsService summary) {
        this.stages = stages;
        this.analytics = analytics;
        this.mapper = mapper;
        this.database = database;
        this.organization = organization;
        this.reference = reference;
        this.enforcer = enforcer;
        this.summary = summary;
    }

    public record Period(LocalDate from, LocalDate to, Map<Stage, Integer> counts) {
        boolean includes(LocalDate day) { return !day.isBefore(from) && !day.isAfter(to); }
    }
    public record Transition(Stage from, Stage to) {}
    public record Conversion(String from, String to, long started, long reached) {}
    public record ClassRow(String code, String name, Map<Stage, Integer> counts, List<Conversion> conversions) {}
    public record Goal(String stage, long allActual, int configured, Long target, long compared, long remaining) {}
    public record Gap(String district, String stage, long actual, long target, long remaining, String regionCode, String districtCode) {}
    public record Coverage(long active, long inactive, long missing) {}
    public record Channel(String name, long workers, long findings) {}
    public record Activity(int members, Coverage current, Coverage previous, List<Channel> channels, Map<String, Long> employments,
            long coverageMembers, long workers, long streetWorkers, long streetSocialWorkers, long streetMinutes,
            long streetUnknownTimeCount, long streetUnassignedTimeCount, long externalWorkers, long inactiveWorkers,
            long unknownActivityCount, long activityCount, LocalDate previousFrom, LocalDate previousTo) {}
    public record Result(List<Period> history, List<Conversion> conversions, List<ClassRow> classes,
            List<Goal> goals, List<Gap> gaps, long achieved, Activity activity) {}

    private static final List<Stage> TRACKED = List.of(Stage.CB, Stage.CA, Stage.HB);
    private static final List<Transition> PATH = List.of(new Transition(Stage.CB, Stage.MP), new Transition(Stage.MP, Stage.CA),
            new Transition(Stage.CB, Stage.CA), new Transition(Stage.CA, Stage.HB));

    @Transactional(readOnly = true)
    public Result read(AccessGrant grant, String from, String to, String unit, String region, String district) {
        if (!grant.canAll("dashboard", ProgramAction.ACCESS, ProgramAction.READ)) throw ApiException.forbidden("OUT_OF_SCOPE", "대시보드 조회 권한이 없습니다.");
        if (!Set.of("week", "month", "custom").contains(unit)) throw ApiException.badRequest("INVALID_PERIOD", "집계 단위를 확인해 주세요.");
        var query = AnalyticsService.period(from, to, region, district);
        var scope = enforcer.effectiveScope(grant,LocalDate.parse(query.to()));
        if (region != null && !scope.covers(new DistrictKey(region, district))) throw ApiException.forbidden("OUT_OF_SCOPE", "조회할 수 없는 구역입니다.");
        LocalDate today = LocalDate.now(ZoneId.of("Asia/Seoul"));
        var history = periods(LocalDate.parse(query.from()), LocalDate.parse(query.to()), unit);
        var current = history.getLast();
        var prior = history.get(history.size() - 2);
        var filter = new Filter(current.from(), current.to(), region, district, false);
        var districts = scope.districts().stream().sorted().toList();
        boolean unassigned = scope.type() == ScopeType.ALL && region == null;
        var names = summary.districtNames(scope,LocalDate.parse(query.to()));
        var classLabels = reference.displayCodes("PS02");
        var stageLabels = reference.displayCodes("JD01");
        var kinds = reference.displayCodes("AT02");
        var jobs = reference.displayCodes("PS03");
        if (scope.isEmptyAssignment()) return calculate(history, today, List.of(), List.of(), DashboardRegionalActivity.empty(),
                DashboardActivityMetrics.Totals.empty(), names, classLabels, stageLabels, kinds, jobs);
        var schema = analytics.dashboardSchema();
        var regional = organization.dashboardRegionalActivity(grant,
                new BusinessService.Filters(region, district, query.from(), query.to(), null, null, null, null, null, null, null, null, null, null),
                prior.from(), prior.to(), "month".equals(unit));
        var participation = DashboardActivityMetrics.summarize(filter, regional.activeRoster(), regional.inactiveRoster(),
                database.activities(schema, scope, filter));
        return calculate(history, today, stages.selectDatedStages(schema, query, districts, unassigned),
                mapper.targets(query, districts, false), regional, participation, names, classLabels, stageLabels, kinds, jobs);
    }

    static List<Period> periods(LocalDate from, LocalDate to, String unit) {
        var result = new ArrayList<Period>();
        long days = ChronoUnit.DAYS.between(from, to) + 1;
        for (int i = 5; i >= 0; i--) {
            LocalDate start = from, end = to;
            if (i > 0) {
                if ("month".equals(unit)) {
                    start = from.withDayOfMonth(1).minusMonths(i);
                    end = start.plusMonths(1).minusDays(1);
                } else {
                    long width = "week".equals(unit) ? 7 : days;
                    start = from.minusDays(width * i);
                    end = start.plusDays(width - 1);
                }
            }
            result.add(new Period(start, end, trackedCounts()));
        }
        return result;
    }

    private static Map<Stage, Integer> trackedCounts() {
        var counts = new EnumMap<Stage, Integer>(Stage.class);
        TRACKED.forEach(stage -> counts.put(stage, 0));
        return counts;
    }

    private static class Group {
        final Map<Stage, Integer> counts = new EnumMap<>(Stage.class);
        final Map<Transition, long[]> transitions = new LinkedHashMap<>();
        Group() { PATH.forEach(pair -> transitions.put(pair, new long[2])); }
        void count(Stage stage) { counts.merge(stage, 1, Integer::sum); }
        void count(Transition pair, boolean reached) {
            var totals = transitions.get(pair);
            totals[0]++;
            if (reached) totals[1]++;
        }
        List<Conversion> conversions() {
            return transitions.entrySet().stream().map(e -> new Conversion(e.getKey().from.label, e.getKey().to.label,
                    e.getValue()[0], e.getValue()[1])).toList();
        }
    }

    static Result calculate(List<Period> history, LocalDate today, List<Map<String, Object>> people,
            List<Map<String, Object>> targets, DashboardRegionalActivity regional, DashboardActivityMetrics.Totals participation,
            Map<DistrictKey, String> districtNames, Map<String, String> classLabels,
            Map<String, String> stageLabels, Map<String, String> channels, Map<String, String> jobs) {
        var current = history.getLast();
        var overall = new Group();
        var districts = new HashMap<DistrictKey, Group>();
        var classes = new LinkedHashMap<String, Group>();
        classLabels.keySet().forEach(code -> classes.put(code, new Group()));
        var found = new LinkedHashMap<String, Integer>();
        for (var person : people) {
            var dates = new EnumMap<Stage, LocalDate>(Stage.class);
            for (var stage : Stage.values()) {
                var date = StageFlowService.compactDate(person.get(stage.name()));
                if (date == null || date.isAfter(today)) continue;
                dates.put(stage, date);
                if (TRACKED.contains(stage)) for (var period : history) {
                    if (period.includes(date)) period.counts.merge(stage, 1, Integer::sum);
                }
                if (!current.includes(date)) continue;
                overall.count(stage);
                districts.computeIfAbsent(key(person), ignored -> new Group()).count(stage);
                if (TRACKED.contains(stage)) classGroup(classes, classLabels, person, stage).count(stage);
                if (stage == Stage.CB) found.merge(label(channels, person.get("channel")), 1, Integer::sum);
            }
            for (var pair : PATH) {
                var start = dates.get(pair.from);
                if (start == null || !current.includes(start)) continue;
                var end = dates.get(pair.to);
                boolean reached = end != null && !end.isBefore(start);
                overall.count(pair, reached);
                classGroup(classes, classLabels, person, pair.from).count(pair, reached);
            }
        }
        var classRows = classes.entrySet().stream().map(e -> new ClassRow(e.getKey(), label(classLabels, e.getKey()),
                e.getValue().counts, e.getValue().conversions())).toList();
        var order = new ArrayList<>(stageLabels.keySet());
        var displayStages = Arrays.stream(Stage.values()).sorted(Comparator.comparingInt(stage -> {
            if (stage == Stage.BS && !order.contains("BS")) {
                return List.of("BC", "BB", "BA").stream()
                        .mapToInt(code -> ReferenceRepository.displayPosition(order, code)).min().orElse(Integer.MAX_VALUE);
            }
            return ReferenceRepository.displayPosition(order, stage.name());
        })).toList();
        var goals = new ArrayList<Goal>();
        var gaps = new ArrayList<Gap>();
        long achieved = 0;
        for (var stage : displayStages) {
            long total = 0, compared = 0, remaining = 0;
            int configured = 0;
            String label = stageLabels.getOrDefault(stage.name(), stage.label);
            for (var row : targets) {
                if (!(row.get(stage.name()) instanceof Number number)) continue;
                var district = key(row);
                if (district == null || !districtNames.containsKey(district)) continue;
                configured++;
                long target = number.longValue();
                var group = districts.get(district);
                long actual = group == null ? 0 : group.counts.getOrDefault(stage, 0);
                long gap = Math.max(0, target - actual);
                total += target;
                compared += actual;
                remaining += gap;
                if (gap > 0) gaps.add(new Gap(districtNames.get(district), label, actual, target, gap,
                        district.regionCode(), district.districtCode()));
                else if (target > 0) achieved++;
            }
            goals.add(new Goal(label, overall.counts.getOrDefault(stage, 0), configured, configured == 0 ? null : total, compared, remaining));
        }
        var districtOrder = new ArrayList<>(districtNames.values());
        gaps.sort(Comparator.comparingLong(Gap::remaining).reversed().thenComparingInt(gap ->
                ReferenceRepository.displayPosition(districtOrder, gap.district())));
        return new Result(history, overall.conversions(), classRows, goals, gaps, achieved,
                activity(regional, participation, history.get(history.size() - 2), found, channels, jobs));
    }

    private static Group classGroup(Map<String, Group> groups, Map<String, String> labels, Map<String, Object> person, Stage stage) {
        Object raw = person.get(stage == Stage.CB ? "findingClass" : "className");
        String code = ReportFilterOptions.classCode(labels, java.util.Objects.toString(raw, ""));
        return groups.computeIfAbsent(code, ignored -> new Group());
    }

    private static DistrictKey key(Map<String, Object> row) {
        String region = (String) row.get("regionCode"), district = (String) row.get("districtCode");
        return DistrictKey.valid(region, district) ? new DistrictKey(region, district) : null;
    }

    private static String label(Map<String, String> labels, Object raw) {
        String value = raw == null ? "" : raw.toString().trim();
        return value.isEmpty() ? "미입력" : labels.getOrDefault(value, value);
    }

    private static Activity activity(DashboardRegionalActivity regional, DashboardActivityMetrics.Totals participation,
            Period prior, Map<String, Integer> found, Map<String, String> channels, Map<String, String> jobs) {
        var employment = new LinkedHashMap<String, Long>();
        regional.activeRoster().forEach(member -> employment.merge(jobs.getOrDefault(ReportFilterOptions.employmentCode(jobs, member.jobCode()), "미입력"), 1L, Long::sum));
        var workers = participation.workersByChannel();
        var names = new java.util.LinkedHashSet<>(channels.values());
        names.addAll(found.keySet());
        names.addAll(workers.keySet());
        var mix = names.stream().map(name -> new Channel(name, workers.getOrDefault(name, 0L), found.getOrDefault(name, 0)))
                .filter(row -> row.findings > 0 || row.workers > 0).sorted(Comparator.comparingLong(Channel::findings).reversed()
                        .thenComparing(Comparator.comparingLong(Channel::workers).reversed())).toList();
        var eligible = regional.current();
        long coverageMembers = (long) eligible.active() + eligible.inactive() + eligible.missing();
        return new Activity(regional.activeRoster().size(), coverage(eligible), coverage(regional.previous()), mix, employment,
                coverageMembers, participation.workers(), participation.streetWorkers(), participation.streetSocialWorkers(),
                participation.streetMinutes(), participation.streetUnknownTimeCount(), participation.streetUnassignedTimeCount(),
                participation.externalWorkers(), participation.inactiveWorkers(), participation.unknownActivityCount(),
                participation.activityCount(), prior.from(), prior.to());
    }

    private static Coverage coverage(ActivityCoverage result) {
        return new Coverage(result.active(), result.inactive(), result.missing());
    }
}
