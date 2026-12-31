package com.smoa.analytics;

import java.nio.charset.StandardCharsets;
import java.text.Collator;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import org.springframework.context.annotation.Profile;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.callingsheet.PhoneMasker;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.ScopeType;
import com.smoa.reference.ReferenceRepository;
import com.smoa.security.CurrentAccount;
import com.smoa.settings.SystemSettingsService;

@RestController
@Profile({"local", "prod"})
public class ReportFilterOptions {
    public record Option(String value, String label) {}
    public record Member(String value, String label, String regionCode, String districtCode,
            String className, String employment) {}
    public record Pair(String regionCode, String districtCode, String name) {
        @com.fasterxml.jackson.annotation.JsonProperty
        public String selection() { return memberKey(regionCode, districtCode, ""); }
    }
    public record Choices(List<Pair> districts, int weekStart, List<Option> classes, List<Option> employments,
            List<Option> classifications, List<Member> members) {}

    private final AnalyticsMapper mapper;
    private final ReferenceRepository reference;
    private final SystemSettingsService settings;
    private final ClassReportScope classScopes;

    public ReportFilterOptions(AnalyticsMapper mapper, ReferenceRepository reference,
            SystemSettingsService settings, ClassReportScope classScopes) {
        this.mapper = mapper;
        this.reference = reference;
        this.settings = settings;
        this.classScopes = classScopes;
    }

    public Choices choices(String program) { return choices(program, null); }

    @GetMapping("/api/programs/{program:regionData|memberData|classData|findingEfficiency|stagePerformance|stages}/data/filter-options")
    @Transactional(readOnly = true)
    public Choices choices(@PathVariable String program,
            @org.springframework.web.bind.annotation.RequestParam(required = false) LocalDate asOf) {
        var grant = CurrentAccount.require();
        var access = classScopes.resolve(grant, program, asOf);
        var scope = access.scope();
        boolean includeMembers = "memberData".equals(program) || "stages".equals(program);
        String today = (asOf == null ? LocalDate.now(ZoneId.of("Asia/Seoul")) : asOf).toString();
        var schema = mapper.dashboardSchema();
        var rows = scope.isEmptyAssignment() ? List.<Map<String, Object>>of() : mapper.performanceOptions(
                schema, new AnalyticsService.Query(null, today, null, null),
                List.copyOf(scope.districts()), scope.type() == ScopeType.ALL, includeMembers);
        if ("classData".equals(program)) rows = rows.stream()
                .filter(row -> access.includes(text(row, "regionCode"), text(row, "className"))).toList();
        var classes = reference.displayCodes("PS02");
        var jobs = reference.displayCodes("PS03");
        var kinds = reference.displayCodes("AT02");
        Set<Member> members = new LinkedHashSet<>();
        if (includeMembers) {
            for (var row : rows) {
                members.add(new Member(memberKey(row, "groupKey"), PhoneMasker.maskForDisplay(
                        Objects.toString(row.get("name"), "인도자 미입력")), text(row, "regionCode"),
                        text(row, "districtCode"), classCode(classes, text(row, "className")),
                        employmentCode(jobs, text(row, "employment"))));
            }
        }
        var ranks = includeMembers ? memberOrder(mapper, schema, scope, asOf) : Map.<String, Integer>of();
        var ordered = members.stream().sorted(Comparator.comparingInt((Member m) -> ranks.getOrDefault(m.value(), Integer.MAX_VALUE))
                .thenComparing(Member::label, Collator.getInstance(Locale.KOREAN))
                .thenComparing(Member::value)).toList();
        // The region dashboard can open directly on growth, without loading the overview's filter labels.
        Map<String, String> regions = new LinkedHashMap<>();
        if (asOf != null || "regionData".equals(program)) reference.regions().forEach(r -> regions.put(r.regionCode(), r.name()));
        var districts = (asOf != null && reference.hasDistrictCalendar() ? reference.districtsOn(asOf) : reference.districts()).stream().filter(d -> scope.covers(d.key()))
                .map(d -> new Pair(d.key().regionCode(), d.key().districtCode(), asOf != null || "regionData".equals(program)
                        ? regions.getOrDefault(d.key().regionCode(), d.key().regionCode()) + " / " + d.name() : null)).toList();
        List<Option> classOptions = options(classes, rows, "className");
        if ("classData".equals(program)) classOptions = classOptions.stream()
                .filter(option -> visibleClass(option.value(), classes))
                .filter(option -> access.classes() == null || access.classes().stream().anyMatch(c -> c.code().equals(option.value())))
                .toList();
        return new Choices(districts, settings.read(grant).weekStart(), classOptions,
                jobs.entrySet().stream().filter(e -> isEmploymentLabel(e.getValue()))
                        .map(e -> new Option(e.getKey(), e.getValue())).toList(), options(kinds, rows, "classification"), ordered);
    }

    static Map<String, Integer> memberOrder(AnalyticsMapper mapper, Map<String, Object> schema, com.smoa.permission.DataScope scope, LocalDate asOf) {
        Object flag = schema.get("rosterSort");
        if (scope.isEmptyAssignment() || !(Boolean.TRUE.equals(flag) || flag instanceof Number n && n.intValue() != 0)) return Map.of();
        var today = (asOf == null ? LocalDate.now(ZoneId.of("Asia/Seoul")) : asOf).toString();
        var ranks = new java.util.HashMap<String, Integer>();
        for (var row : mapper.memberDisplayOrder(new AnalyticsService.Query(null, today, null, null),
                List.copyOf(scope.districts()), scope.type() == ScopeType.ALL)) {
            if (row.get("sortOrder") instanceof Number n) ranks.put(memberKey(row, "groupKey"), n.intValue());
        }
        return ranks;
    }

    public static boolean visibleClass(String value, Map<String, String> codes) {
        String key = Objects.toString(value, "").replace(" ", "");
        String label = codes.getOrDefault(Objects.toString(value, ""), "").replace(" ", "");
        return !Set.of("0", "0반").contains(key) && !Set.of("0", "0반").contains(label);
    }

    private static List<Option> options(Map<String, String> codes, List<Map<String, Object>> rows, String field) {
        var result = new LinkedHashMap<>(codes);
        rows.stream().map(row -> "className".equals(field) ? classCode(codes, text(row, field)) : code(codes, text(row, field))).filter(value -> !value.isEmpty())
                .distinct().sorted(Collator.getInstance(Locale.KOREAN)).forEach(value -> result.putIfAbsent(value, value));
        return result.entrySet().stream().map(e -> new Option(e.getKey(), e.getValue())).toList();
    }

    public static String classCode(Map<String, String> codes, String raw) {
        String value = Objects.toString(raw, "").strip();
        if (value.matches("[123]") && codes.containsKey(value + "B")) return value + "B";
        return code(codes, value);
    }

    public static boolean isEmploymentLabel(String value) {
        return value != null && Set.of("전일자", "반일자", "직장인").contains(value);
    }

    public static String employmentCode(Map<String, String> codes, String raw) {
        String value = code(codes, Objects.toString(raw, "").strip());
        return isEmploymentLabel(codes.get(value)) ? value : "__unclassified__";
    }

    private static String code(Map<String, String> codes, String value) {
        if (value.isEmpty() || codes.containsKey(value)) return value;
        return codes.entrySet().stream().filter(entry -> value.equals(entry.getValue())).map(Map.Entry::getKey)
                .findFirst().orElse(value);
    }

    public static String memberKey(Map<String, Object> row, String groupField) {
        return memberKey(text(row, "regionCode"), text(row, "districtCode"), text(row, groupField));
    }

    public static String memberKey(String region, String district, String group) {
        String key = region + "/" + district + "/" + group;
        return UUID.nameUUIDFromBytes(key.getBytes(StandardCharsets.UTF_8)).toString();
    }

    private static String text(Map<String, Object> row, String field) {
        return Objects.toString(row.get(field), "").strip();
    }
}
