package com.smoa.organization;

import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Predicate;
import java.util.stream.Collectors;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.access.AccessGrant;
import com.smoa.analysis.AnalysisData.GoalAttainment;
import com.smoa.analysis.AnalysisData.Member;
import com.smoa.analysis.DatabaseAnalysis;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.organization.persistence.BusinessMapper;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.ScopeType;
import com.smoa.reference.ReferenceRepository;
import com.smoa.reference.Region;
import com.smoa.scope.ScopeEnforcer;

/** Reads organizational records from the configured library with the requesting account's scope. */
@Service
@Profile({"local", "prod"})
@Transactional(readOnly = true)
public class BusinessService {
    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    static final DateTimeFormatter ROSTER_DATE = DateTimeFormatter.BASIC_ISO_DATE;
    private static final List<String> ACTIVITY_LABELS = List.of("미기록", "적극적 활동자", "전도비 후원자", "소극적 활동자", "비활동자");

    private final BusinessMapper mapper;
    private final LibraryContext library;
    private final ScopeEnforcer enforcer;
    private final ReferenceRepository reference;
    private final DatabaseAnalysis database;
    private final RegionalActivityStore regionalActivityStore;

    public BusinessService(BusinessMapper mapper, LibraryContext library, ScopeEnforcer enforcer,
            ReferenceRepository reference, DatabaseAnalysis database, RegionalActivityStore regionalActivityStore) {
        this.mapper = mapper;
        this.library = library;
        this.enforcer = enforcer;
        this.reference = reference;
        this.database = database;
        this.regionalActivityStore = regionalActivityStore;
    }

    RegionalActivityStore regionalActivityStore() {
        return regionalActivityStore;
    }

    public record Filters(String regionCode, String districtCode, String from, String to, String className,
            String stage, String mode, String month, String date, Integer status, String programId, String q,
            String use, String socialStatus) {
    }

    public record ActivityCoverage(int active, int inactive, int missing) {}

    public record DashboardRegionalActivity(List<Member> activeRoster, List<Member> inactiveRoster,
            ActivityCoverage current, ActivityCoverage previous) {
        public static DashboardRegionalActivity empty() {
            var coverage = new ActivityCoverage(0, 0, 0);
            return new DashboardRegionalActivity(List.of(), List.of(), coverage, coverage);
        }
    }

    /** Compares the strongest activity status for each eligible member on the period-end roster. */
    public DashboardRegionalActivity dashboardRegionalActivity(AccessGrant grant, Filters filters,
            LocalDate previousFrom, LocalDate previousTo, boolean monthly) {
        var criteria = query(grant, filters, date(filters.to()));
        criteria.put("activityAsOf", criteria.get("memberAsOf"));
        var members = mapper.selectOrganizationMembers(criteria);
        var rules = regionalActivityStore.readRules();
        var excluded = new HashSet<String>();
        var roster = RegionalActivityReport.roster(activityMembers(members, rules, excluded), null);
        var current = new RegionalActivityReport.Window((LocalDate) criteria.get("from"), (LocalDate) criteria.get("to"));
        var previous = new RegionalActivityReport.Window(previousFrom, previousTo);
        var records = activityRecords(grant, criteria, previous.from(), current.to(), rules, excluded, Map.of());
        var selected = key(text(criteria, "regionCode"), text(criteria, "districtCode"));
        var datedOrMonthly = RegionalActivityReport.visible(records, selected).stream()
                .filter(row -> monthly || !text(row, "date").isEmpty()).toList();
        List<Member> active = new ArrayList<>(), inactive = new ArrayList<>();
        for (var row : members) {
            String id = text(row, "id");
            if (id.isEmpty()) continue;
            var member = new Member(id, text(row, "name"), text(row, "regionCode"), text(row, "districtCode"),
                    text(row, "job"), text(row, "className"));
            (activeMember(row) ? active : inactive).add(member);
        }
        return new DashboardRegionalActivity(List.copyOf(active), List.copyOf(inactive),
                dashboardCoverage(datedOrMonthly, current, roster), dashboardCoverage(datedOrMonthly, previous, roster));
    }

    private static ActivityCoverage dashboardCoverage(List<Map<String, Object>> records,
            RegionalActivityReport.Window window, Map<String, Map<String, Object>> roster) {
        var greatest = RegionalActivityReport.strongest(records, window, roster);
        var tally = RegionalActivityReport.tally(List.copyOf(greatest.values()), roster);
        return new ActivityCoverage(tally.active(), tally.inactive(), tally.unrecorded());
    }

    public Map<String, Object> organization(AccessGrant grant, Filters filters, String regionFilter, LocalDate asOf) {
        List<Map<String, Object>> districts = districts(grant,asOf);
        var regionCodes = new LinkedHashSet<>();
        districts.forEach(row -> regionCodes.add(row.get("regionCode")));
        boolean all = grant.scope().type() == ScopeType.ALL;
        List<Region> regions = reference.regions().stream()
                .filter(region -> all || regionCodes.contains(region.regionCode())).toList();
        var memberCodes = mapper.selectCodes(Map.of("libraryId", library.id())).stream()
                .filter(row -> List.of("PS01", "PS02", "PS03").contains(text(row, "groupCode"))).toList();
        var classLabels = new LinkedHashMap<String, String>();
        memberCodes.stream().filter(row -> "PS02".equals(text(row, "groupCode")))
                .forEach(row -> classLabels.put(text(row, "code"), text(row, "name")));
        String search = Objects.toString(optional(filters.q(), 120), "").toLowerCase(Locale.ROOT);
        var query = query(grant, filters,asOf);
        query.put("rosterSort", hasRosterSort());
        String region = optional(regionFilter, 60);
        if (region != null && regions.stream().noneMatch(item -> region.equals(item.regionCode()))) {
            throw ApiException.forbidden("OUT_OF_SCOPE", "접근할 수 없는 지역입니다.");
        }
        query.put("regionFilter", region);
        if (asOf != null) query.put("memberAsOf", asOf.format(ROSTER_DATE));
        query.put("strictRosterDate", true);
        var districtNames = new java.util.HashMap<DistrictKey,String>();
        for(var area:districts) districtNames.put(new DistrictKey(text(area,"regionCode"),text(area,"districtCode")),text(area,"districtName"));
        var members = mapper.selectOrganizationMembers(query).stream()
                .map(row -> {
                    var copy = new LinkedHashMap<>(row);
                    var name = districtNames.get(key(text(row,"regionCode"),text(row,"districtCode")));
                    if(name!=null) copy.put("districtName",name);
                    return copy;
                })
                .filter(row -> search.isEmpty() || List.of("name", "code", "className", "districtName").stream()
                        .anyMatch(field -> text(row, field).toLowerCase(Locale.ROOT).contains(search))
                        || classLabels.getOrDefault(text(row, "className"), "").toLowerCase(Locale.ROOT).contains(search))
                .map(row -> {
                    var member = new LinkedHashMap<>(row);
                    List.of("storedCode", "nextEffectiveFrom", "memo", "rosterSortNo", "status", "useInd")
                            .forEach(member::remove);
                    return member;
                })
                .toList();
        return Map.of("regions", regions, "districts", districts, "members", members, "memberCodes", memberCodes,
                "canReorganize", ReorganizationService.allowed(grant));
    }

    public Map<String, Object> codes() {
        var query = Map.<String, Object>of("libraryId", library.id());
        return Map.of("groups", mapper.selectCodeGroups(query), "items", mapper.selectCodes(query));
    }

    Map<String, String> displayCodes(String group) {
        return reference.displayCodes(group);
    }

    boolean hasRosterSort() {
        return reference.hasRosterSort();
    }

    String unassignedMemberRegion() {
        var regions = reference.regions().stream().filter(Region::active).toList();
        if (regions.size() != 1) {
            throw ApiException.badRequest("INVALID_DISTRICT", "구성원의 소속 구역을 선택해 주세요.");
        }
        return regions.get(0).regionCode();
    }

    public Map<String, Object> goals(AccessGrant grant, Filters filters) {
        return goals(grant, filters, null);
    }

    /** Class-report read only: include unscoped whole-class targets only when their region is unambiguous. */
    public Map<String, Object> classReportGoals(AccessGrant grant, Filters filters,
            List<com.smoa.analytics.ClassReportScope.ClassKey> classes) {
        if (!grant.canAll("classData", com.smoa.program.ProgramAction.ACCESS, com.smoa.program.ProgramAction.READ)) {
            throw ApiException.forbidden("REPORT_ACCESS_DENIED", "반별 자료 조회 권한을 확인해 주세요.");
        }
        return goals(grant, filters, classes);
    }

    private Map<String, Object> goals(AccessGrant grant, Filters filters,
            List<com.smoa.analytics.ClassReportScope.ClassKey> classes) {
        var query = query(grant, filters);
        if (classes != null && grant.scope().type() == ScopeType.ORG && query.get("regionCode") == null) {
            var regions = reference.activeDistricts().stream().map(DistrictKey::regionCode).distinct().toList();
            if (regions.size() == 1) query.put("classReportGoals", classes.stream()
                    .filter(c -> c.regionCode().equals(regions.getFirst())).toList());
        }
        var registered = mapper.selectCodes(query);
        var stageCodes = new LinkedHashMap<String, Map<String, Object>>();
        registered.stream().filter(item -> "JD01".equals(text(item, "groupCode")))
                .forEach(item -> stageCodes.put(text(item, "code"), item));
        var stageOrder = Arrays.stream(GoalStage.values())
                .sorted(Comparator.comparingInt(stage -> goalStageOrder(stage, stageCodes))).toList();
        var stages = new ArrayList<Map<String, Object>>();
        var stageLabels = new EnumMap<GoalStage, String>(GoalStage.class);
        for (GoalStage stage : stageOrder) {
            String configured = text(stageCodes.getOrDefault(stage.name(), Map.of()), "name");
            String label = configured.isBlank() ? stage.label : configured;
            stageLabels.put(stage, label);
            stages.add(Map.of("code", stage.name(), "name", label, "useInd", "Y"));
        }
        var periods = mapper.selectGoals(query).stream().map(GoalPeriod::read).filter(Objects::nonNull).toList();
        String selectedStage = text(query, "stage");
        var classOptions = new LinkedHashMap<String, String>();
        registered.stream().filter(item -> "PS02".equals(text(item, "groupCode")))
                .forEach(item -> classOptions.put(text(item, "code"), text(item, "name")));
        var classKeys = classKeys(classOptions);
        periods.forEach(period -> {
            String className = text(period.values(), "className");
            if (!className.isBlank()) classOptions.putIfAbsent(className, className);
        });
        var rows = new ArrayList<Map<String, Object>>();
        var periodRows = new ArrayList<Map<String, Object>>();
        if (!periods.isEmpty()) {
            LocalDate earliest = periods.stream().map(GoalPeriod::from).min(LocalDate::compareTo).orElseThrow();
            LocalDate latest = periods.stream().map(GoalPeriod::to).max(LocalDate::compareTo).orElseThrow();
            var attainments = database.goalAttainments(enforcer.effectiveScope(grant), earliest, latest).stream()
                    .collect(Collectors.groupingBy(GoalAttainment::stageId));
            for (var period : periods) {
                var metadata = period.metadata(classOptions);
                var targets = new LinkedHashMap<String, Long>();
                var actuals = new LinkedHashMap<String, Long>();
                for (GoalStage stage : stageOrder) {
                    Long target = stage.target(period.values());
                    long actual = attainments.getOrDefault(stage.name(), List.of()).stream()
                            .filter(entry -> period.includes(entry, classKeys)).mapToLong(GoalAttainment::count).sum();
                    targets.put(stage.name(), target);
                    actuals.put(stage.name(), actual);
                    if (target == null || (!selectedStage.isEmpty() && !selectedStage.equals(stage.name()))) continue;
                    var goal = new LinkedHashMap<>(metadata);
                    goal.put("id", text(period.values(), "id") + "-" + stage.name());
                    goal.put("stageId", stage.name());
                    goal.put("stageName", stageLabels.get(stage));
                    goal.put("target", target);
                    goal.put("actual", actual);
                    goal.put("shortfall", Math.max(0L, target - actual));
                    goal.put("rate", target == 0 ? null : 100.0 * actual / target);
                    rows.add(goal);
                }
                if (targets.values().stream().anyMatch(Objects::nonNull)) {
                    metadata.put("targets", targets);
                    metadata.put("actuals", actuals);
                    periodRows.add(metadata);
                }
            }
        }
        return Map.of("items", rows, "periods", periodRows, "districts", districts(grant), "stages", stages,
                "classes", List.copyOf(classOptions.keySet()), "classOptions", classOptions, "targetLimit", GoalStage.MAX_TARGET);
    }

    private static int goalStageOrder(GoalStage stage, Map<String, Map<String, Object>> stageCodes) {
        if (stageCodes.getOrDefault(stage.name(), Map.of()).get("sortOrder") instanceof Number rank) {
            return rank.intValue();
        }
        if (stage == GoalStage.BS) {
            return List.of("BC", "BB", "BA").stream()
                    .map(code -> stageCodes.getOrDefault(code, Map.of()).get("sortOrder"))
                    .filter(Number.class::isInstance).mapToInt(rank -> ((Number) rank).intValue())
                    .min().orElse(stage.ordinal() + 1);
        }
        return stage.ordinal() + 1;
    }

    private static Map<String, String> classKeys(Map<String, String> codes) {
        var labels = codes.entrySet().stream().filter(entry -> !entry.getValue().isBlank())
                .collect(Collectors.groupingBy(entry -> normalize(entry.getValue())));
        var keys = new LinkedHashMap<String, String>();
        labels.forEach((label, choices) -> {
            if (choices.size() == 1) keys.put(label, choices.getFirst().getKey());
        });
        codes.keySet().forEach(code -> keys.put(normalize(code), code));
        return keys;
    }

    private record GoalPeriod(Map<String, Object> values, LocalDate from, LocalDate to) {
        static GoalPeriod read(Map<String, Object> row) {
            try {
                LocalDate from = LocalDate.parse(text(row, "from"), ROSTER_DATE);
                LocalDate to = LocalDate.parse(text(row, "to"), ROSTER_DATE);
                return to.isBefore(from) ? null : new GoalPeriod(row, from, to);
            } catch (DateTimeParseException invalidPeriod) {
                return null;
            }
        }

        Map<String, Object> metadata(Map<String, String> classOptions) {
            var metadata = new LinkedHashMap<>(values);
            for (GoalStage stage : GoalStage.values()) metadata.remove(stage.name());
            metadata.put("from", from);
            metadata.put("to", to);
            metadata.put("periodUnit", unit());
            metadata.put("periodLabel", label());
            metadata.put("classLabel", classOptions.get(text(values, "className")));
            return metadata;
        }

        String unit() {
            if (from.getDayOfMonth() == 1 && from.withDayOfMonth(from.lengthOfMonth()).equals(to)) return "month";
            return from.plusDays(6).equals(to) ? "week" : "custom";
        }

        String label() {
            return switch (unit()) {
                case "week" -> "주간";
                case "month" -> "월간";
                default -> "직접 지정";
            };
        }

        boolean includes(GoalAttainment attainment, Map<String, String> classKeys) {
            if (attainment.day().isBefore(from) || attainment.day().isAfter(to)) return false;
            String district = text(values, "districtCode");
            String region = text(values, "regionCode");
            String className = normalize(text(values, "className"));
            String attainedClass = normalize(Objects.toString(attainment.className(), ""));
            return (region.isEmpty() || region.equals(attainment.regionCode()))
                    && (district.isEmpty() || district.equals(attainment.districtCode()))
                    && (className.isEmpty() || classKeys.getOrDefault(className, className)
                            .equals(classKeys.getOrDefault(attainedClass, attainedClass)));
        }
    }

    public Map<String, Object> regionalActivity(AccessGrant grant, Filters filters) {
        String mode = Objects.requireNonNullElse(optional(filters.mode(), 10), "all");
        if (!List.of("all", "month", "day", "range").contains(mode)) {
            throw ApiException.badRequest("INVALID_ACTIVITY_MODE", "조회 기준을 확인해 주세요.");
        }
        LocalDate now = LocalDate.now(SEOUL);
        var asOf = switch (mode) {
            case "day" -> date(filters.date());
            case "range" -> date(filters.to());
            case "month" -> optional(filters.month(), 7) == null ? now :
                    YearMonth.parse(month(filters.month())).atEndOfMonth();
            default -> null;
        };
        if ("month".equals(mode) && asOf.isAfter(now)) asOf = now;
        var query = query(grant, filters, asOf);
        if ("range".equals(mode)) query.put("activityAsOf", query.get("memberAsOf"));
        query.put("rosterSort", hasRosterSort());
        LocalDate from = (LocalDate) query.get("from");
        LocalDate to = (LocalDate) query.get("to");
        boolean range = "range".equals(mode);
        if (range && (from == null || to == null)) {
            throw ApiException.badRequest("INVALID_DATE_RANGE", "시작일과 종료일을 지정해 주세요.");
        }
        if (filters.status() != null && (filters.status() < 0 || filters.status() > 4)) {
            throw ApiException.badRequest("INVALID_ACTIVITY_STATUS", "활동 상태를 확인해 주세요.");
        }
        var day = "day".equals(mode) ? Objects.requireNonNullElse(date(filters.date()), now) : null;
        var month = day == null ? optional(filters.month(), 7) == null ? YearMonth.from(now) : YearMonth.parse(month(filters.month()))
                : YearMonth.from(day);
        boolean monthly = "month".equals(mode) || day != null;
        DistrictKey selected = key(text(query, "regionCode"), text(query, "districtCode"));
        var allowed = new LinkedHashMap<>(query);
        allowed.put("regionCode", null);
        allowed.put("districtCode", null);
        var labels = activityLabels(query);
        var districts = districts(grant, asOf);
        var rules = regionalActivityStore.readRules();
        var excluded = new HashSet<String>();
        var rosters = activityMembers(allowed, rules, excluded);
        var active = RegionalActivityReport.roster(rosters, selected);
        var output = new LinkedHashMap<String, Object>();
        List<Map<String, Object>> items;
        if (range) {
            var period = new RegionalActivityReport.Window(from, to);
            var week = RegionalActivityReport.Window.week(to, regionalActivityStore.weekStart(grant));
            var previousWeek = week.previousWeek().bounded();
            var reportMonth = RegionalActivityReport.Window.month(YearMonth.from(to));
            var previousReportMonth = RegionalActivityReport.Window.month(YearMonth.from(to).minusMonths(1)).bounded();
            LocalDate first = List.of(from, previousWeek.from(), previousReportMonth.from()).stream()
                    .min(LocalDate::compareTo).orElseThrow();
            LocalDate last = List.of(to, week.bounded().to(), reportMonth.to()).stream().max(LocalDate::compareTo).orElseThrow();
            var records = activityRecords(grant, allowed, first, last, rules, excluded, labels);
            var periodRecords = RegionalActivityReport.strongest(records, period, active);
            output.put("period", RegionalActivityReport.tally(List.copyOf(periodRecords.values()), active));
            for (var entry : periodRecords.entrySet()) {
                var shown = new LinkedHashMap<>(entry.getValue());
                var member = active.get(entry.getKey());
                shown.put("memberName", member.get("name"));
                shown.put("className", member.get("classLabel"));
                for (String key : List.of("regionCode", "districtCode", "regionName", "districtName")) {
                    shown.put(key, member.get(key));
                }
                entry.setValue(shown);
            }
            output.put("weekly", RegionalActivityReport.periodText(week.bounded(), previousWeek, records, active, labels, false));
            output.put("monthly", RegionalActivityReport.periodText(reportMonth, previousReportMonth, records, active, labels, true));
            output.put("from", from);
            output.put("to", to);
            items = withUnrecorded(active, periodRecords);
        } else if (monthly) {
            var window = new RegionalActivityReport.Window(month.minusMonths(1).atDay(1), month.atEndOfMonth()).bounded();
            var records = activityRecords(grant, allowed, window.from(), window.to(), rules, excluded, labels);
            RegionalActivityReport.monthly(output, month, day, selected, records, rosters, districts);
            var selectedRecords = new LinkedHashMap<String, Map<String, Object>>();
            if (day == null) {
                var latest = RegionalActivityReport.latest(records.stream().filter(row -> month.toString().equals(text(row, "month"))).toList());
                RegionalActivityReport.visible(latest.values(), selected)
                        .forEach(record -> selectedRecords.put(text(record, "memberId"), record));
            } else {
                var dayRoster = new LinkedHashMap<>(query);
                dayRoster.put("memberAsOf", day.format(ROSTER_DATE));
                dayRoster.put("regionalRosterFallback", true);
                active = RegionalActivityReport.roster(activityMembers(dayRoster, rules, excluded), selected);
                RegionalActivityReport.visible(records, selected).stream()
                        .filter(row -> day.toString().equals(text(row, "date")) && !excluded.contains(text(row, "memberId")))
                        .forEach(record -> selectedRecords.put(text(record, "memberId"), record));
                output.put("date", day);
            }
            items = withUnrecorded(active, selectedRecords);
        } else {
            items = activityRecords(grant, query, from, to, rules, excluded, labels);
            items = RegionalActivityReport.visible(items, selected);
        }
        var names = new java.util.HashMap<DistrictKey,String>();
        districts.forEach(row -> names.put(RegionalActivityReport.district(row), text(row,"districtName")));
        items = items.stream().map(row -> {
            var name = names.get(RegionalActivityReport.district(row));
            if (name == null) return row;
            Map<String,Object> copy = new LinkedHashMap<>(row);
            copy.put("districtName", name);
            return copy;
        }).toList();
        addActivityList(output, items, active, districts, now, filters.status(), labels, range);
        return output;
    }

    private List<Map<String, Object>> activityMembers(Map<String, Object> query, RegionalActivityStore.Rules rules, Set<String> excluded) {
        return activityMembers(mapper.selectOrganizationMembers(query), rules, excluded);
    }

    private List<Map<String, Object>> activityMembers(List<Map<String, Object>> rows, RegionalActivityStore.Rules rules, Set<String> excluded) {
        var members = new ArrayList<Map<String, Object>>();
        for (var row : rows) {
            var district = RegionalActivityReport.district(row);
            String name = text(row, "name");
            if (rules.hides(district, name)) {
                excluded.add(text(row, "id"));
            } else {
                var member = new LinkedHashMap<>(row);
                member.put("name", rules.displayName(district, name));
                members.add(member);
            }
        }
        return members;
    }

    private List<Map<String, Object>> activityRecords(AccessGrant grant, Map<String, Object> query, LocalDate from, LocalDate to,
            RegionalActivityStore.Rules rules, Set<String> excluded, Map<Integer, String> labels) {
        var criteria = new LinkedHashMap<>(query);
        criteria.put("activityFrom", from == null ? null : from.format(ROSTER_DATE));
        criteria.put("activityTo", to == null ? null : to.format(ROSTER_DATE));
        var raw = new ArrayList<>(mapper.selectRegionalRecords(criteria));
        raw.addAll(regionalActivityStore.monthRows(grant, from == null ? null : YearMonth.from(from),
                to == null ? null : YearMonth.from(to)));
        var rows = new ArrayList<Map<String, Object>>(raw.size());
        for (var source : raw) {
            var district = RegionalActivityReport.district(source);
            String name = text(source, "memberName");
            if (excluded.contains(text(source, "memberId")) || rules.hides(district, name)) continue;
            var row = new LinkedHashMap<>(source);
            row.put("memberName", rules.displayName(district, name));
            row.put("editable", district != null);
            row.put("statusName", activityLabel(source, labels));
            rows.add(row);
        }
        return rows;
    }

    private static List<Map<String, Object>> withUnrecorded(Map<String, Map<String, Object>> active,
            Map<String, Map<String, Object>> recorded) {
        var remaining = new LinkedHashMap<>(recorded);
        var rows = new ArrayList<Map<String, Object>>(Math.max(active.size(), recorded.size()));
        active.forEach((id, member) -> {
            var record = remaining.remove(id);
            rows.add(record == null ? unrecorded(id, member) : record);
        });
        rows.addAll(remaining.values());
        return rows;
    }

    private Map<Integer, String> activityLabels(Map<String, Object> query) {
        var configured = new LinkedHashMap<Integer, String>();
        for (int code = 0; code < ACTIVITY_LABELS.size(); code++) configured.put(code, ACTIVITY_LABELS.get(code));
        for (var code : mapper.selectCodes(query)) {
            String value = text(code, "code");
            String label = text(code, "name");
            if ("AT01".equals(text(code, "groupCode")) && value.matches("AT[1-4]") && !label.isBlank()) {
                configured.put(value.charAt(2) - '0', label);
            }
        }
        return configured;
    }

    private static void addActivityList(Map<String, Object> output, List<Map<String, Object>> items,
            Map<String, Map<String, Object>> active, List<Map<String, Object>> districts,
            LocalDate now, Integer selectedStatus, Map<Integer, String> labels, boolean range) {
        var counts = new LinkedHashMap<Integer, Integer>();
        labels.keySet().forEach(code -> counts.put(code, 0));
        int unknown = 0;
        for (var row : items) {
            int rank = activityRank(row);
            if (counts.containsKey(rank)) counts.merge(rank, 1, Integer::sum);
            else unknown++;
        }
        var buckets = new LinkedHashMap<String, Integer>();
        counts.forEach((code, count) -> buckets.merge(labels.get(code), count, Integer::sum));
        var normalized = new ArrayList<Map<String, Object>>(items.size());
        for (var item : items) {
            int rank = activityRank(item);
            if (selectedStatus != null && rank != selectedStatus) continue;
            var row = new LinkedHashMap<>(item);
            row.put("statusName", activityLabel(item, labels));
            row.put("editable", !range && RegionalActivityReport.district(item) != null);
            normalized.add(row);
        }
        output.putAll(Map.of("items", normalized, "counts", buckets, "districts", districts, "today", now,
                "members", active.values(), "statusLabels", labels, "statusOrder", List.copyOf(labels.keySet()),
                "countsByStatus", counts, "unknownCount", unknown));
    }

    private static String activityLabel(Map<String, Object> row, Map<Integer, String> labels) {
        String unresolved = text(row, "configuredStatusName");
        if (unresolved.isBlank()) unresolved = text(row, "statusCode");
        return labels.getOrDefault(activityRank(row), "미분류" + (unresolved.isBlank() ? "" : " · " + unresolved));
    }

    private static int activityRank(Map<String, Object> row) {
        return row.get("status") instanceof Number status ? status.intValue() : Integer.MAX_VALUE;
    }

    private static Map<String, Object> unrecorded(String id, Map<String, Object> member) {
        var row = new LinkedHashMap<String, Object>();
        row.put("memberId", id);
        row.put("memberName", member.get("name"));
        row.put("className", member.get("classLabel"));
        for (String key : List.of("regionCode", "districtCode", "regionName", "districtName")) {
            row.put(key, member.get(key));
        }
        row.put("status", 0);
        return row;
    }

    public Map<String, Object> socialing(AccessGrant grant, Filters filters) {
        var query = query(grant, filters);
        String search = optional(filters.q(), 120);
        query.put("search", search == null ? null : search.toLowerCase(Locale.ROOT));
        String status = optional(filters.socialStatus(), 20);
        if (status != null && !List.of("pending", "converted").contains(status)) {
            throw ApiException.badRequest("INVALID_SOCIAL_STATUS", "진행 상태를 확인해 주세요.");
        }
        query.put("socialStatus", status);
        List<Map<String, Object>> raw = mapper.selectSocialInflows(query);
        var rows = new ArrayList<Map<String, Object>>(raw.size());
        int converted = 0;
        for (var item : raw) {
            var row = new LinkedHashMap<>(item);
            row.put("date", date(text(item, "date")));
            if ("converted".equals(text(row, "status"))) {
                converted++;
            }
            rows.add(row);
        }
        return Map.of("programs", mapper.selectSocialPrograms(query), "items", rows, "total", rows.size(),
                "converted", converted, "pending", rows.size() - converted, "districts", districts(grant));
    }

    public Map<String, Object> socialingStats(AccessGrant grant, Filters filters) {
        var query = query(grant, filters);
        var rows = mapper.selectSocialStats(query);
        int total = rows.stream().mapToInt(row -> number(row, "total")).sum();
        int converted = rows.stream().mapToInt(row -> number(row, "converted")).sum();
        return Map.of("programs", mapper.selectSocialPrograms(query), "items", rows, "total", total,
                "converted", converted, "pending", total - converted, "districts", districts(grant));
    }

    List<Map<String, Object>> districts(AccessGrant grant) { return districts(grant,null); }

    List<Map<String, Object>> districts(AccessGrant grant,LocalDate asOf) {
        Predicate<DistrictKey> visible = enforcer.visibility(grant,asOf);
        var names = new LinkedHashMap<String, String>();
        reference.regions().forEach(region -> names.put(region.regionCode(), region.name()));
        return enforcer.districtsOn(asOf).stream().filter(district -> visible.test(district.key())).map(district ->
                Map.<String, Object>of("regionCode", district.key().regionCode(), "districtCode", district.key().districtCode(),
                        "regionName", names.getOrDefault(district.key().regionCode(), ""), "districtName", district.name(),
                        "active", district.active())).toList();
    }

    Map<String, Object> query(AccessGrant grant, Filters filters) { return query(grant,filters,null); }

    private Map<String, Object> query(AccessGrant grant, Filters filters,LocalDate asOf) {
        var scope = enforcer.effectiveScope(grant,asOf);
        String region = optional(filters.regionCode(), 60);
        String district = optional(filters.districtCode(), 60);
        if ((region != null || district != null) && !DistrictKey.valid(region, district)) {
            throw ApiException.badRequest("INVALID_DISTRICT", "지역과 구역을 함께 지정해 주세요.");
        }
        if (district != null && !scope.allows(new DistrictKey(region, district))) {
            throw ApiException.forbidden("OUT_OF_SCOPE", "접근할 수 없는 구역입니다.");
        }
        LocalDate from = date(filters.from());
        LocalDate to = date(filters.to());
        if (from != null && to != null && from.isAfter(to)) {
            throw ApiException.badRequest("INVALID_DATE_RANGE", "시작일은 종료일보다 늦을 수 없습니다.");
        }
        var q = new LinkedHashMap<String, Object>();
        q.put("libraryId", library.id());
        q.put("memberAsOf", (asOf == null ? LocalDate.now(SEOUL) : asOf).format(ROSTER_DATE));
        q.put("unassigned", scope.type() == ScopeType.ALL);
        q.put("districts", scope.districts());
        q.put("regionCode", region);
        q.put("districtCode", district);
        q.put("from", from);
        q.put("to", to);
        q.put("fromMonth", from == null ? null : YearMonth.from(from).plusMonths(from.getDayOfMonth() == 1 ? 0 : 1).toString());
        q.put("toMonth", to == null ? null : YearMonth.from(to).minusMonths(to.getDayOfMonth() == to.lengthOfMonth() ? 0 : 1).toString());
        q.put("className", optional(filters.className(), 60));
        q.put("stage", optional(filters.stage(), 60));
        q.put("programId", optional(filters.programId(), 60));
        return q;
    }

    static String text(Map<String, Object> row, String field) {
        return Objects.toString(row.get(field), "");
    }

    static int number(Map<String, Object> row, String field) {
        return ((Number) row.get(field)).intValue();
    }

    static boolean activeMember(Map<String, Object> row) {
        return "Y".equals(text(row, "useInd")) && !"inactive".equalsIgnoreCase(text(row, "status"));
    }

    static String normalize(String text) {
        return text.replaceAll("\\s+", "").toLowerCase(Locale.ROOT);
    }

    static DistrictKey key(String region, String district) {
        return region.isBlank() || district.isBlank() ? null : new DistrictKey(region, district);
    }

    static String optional(String value, int max) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String trimmed = value.strip();
        if (trimmed.length() > max) {
            throw ApiException.badRequest("INVALID_FILTER", "입력값이 너무 깁니다.");
        }
        return trimmed;
    }

    static LocalDate date(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            if (!value.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) {
                throw new DateTimeParseException("invalid date", value, 0);
            }
            LocalDate day = LocalDate.parse(value);
            if (day.getYear() < 1000) {
                throw new DateTimeParseException("invalid date", value, 0);
            }
            return day;
        } catch (DateTimeParseException error) {
            throw ApiException.badRequest("INVALID_DATE", "날짜는 YYYY-MM-DD 형식으로 입력해 주세요.");
        }
    }

    static String month(String value) {
        try {
            if (!value.matches("[0-9]{4}-[0-9]{2}")) {
                throw new DateTimeParseException("invalid month", value, 0);
            }
            YearMonth month = YearMonth.parse(value);
            if (month.getYear() < 1000) {
                throw new DateTimeParseException("invalid month", value, 0);
            }
            return month.toString();
        } catch (DateTimeParseException error) {
            throw ApiException.badRequest("INVALID_MONTH", "월은 YYYY-MM 형식으로 입력해 주세요.");
        }
    }
}
