package com.smoa.analytics;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.access.AccessGrant;
import com.smoa.common.ApiException;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.ScopeType;
import com.smoa.program.ProgramAction;
import com.smoa.reference.ReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

@Service
@Profile({"local", "prod"})
public class StageFlowService {
    static final String PROGRAM = "stages";
    private static final ZoneId KOREA = ZoneId.of("Asia/Seoul");

    enum Stage {
        CB("찾B"), MP("만픽"), CA("찾A"), HB("합B"), HA("합A"), YD("영따"),
        BS("복음방 신규"), SC("신카접수"), SD("센터등록");

        final String label;
        Stage(String label) { this.label = label; }
    }

    public record Inventory(String stage, long entered, Long target, Double achievement, long retained, long stock) { }
    public record Progress(String from, String to, long started, long reached, Double rate) { }
    public record Period(String from, String to, String observedThrough,
            List<Inventory> inventory, List<Progress> progression, long undated) { }

    private record Pair(Stage start, Stage end) { }
    private static final List<Pair> PAIRS = List.of(new Pair(Stage.CB, Stage.MP), new Pair(Stage.CB, Stage.CA),
            new Pair(Stage.MP, Stage.CA), new Pair(Stage.CA, Stage.HB), new Pair(Stage.HB, Stage.HA),
            new Pair(Stage.HA, Stage.YD), new Pair(Stage.YD, Stage.BS), new Pair(Stage.BS, Stage.SC),
            new Pair(Stage.SC, Stage.SD));

    private final StageFlowMapper mapper;
    private final AnalyticsMapper analyticsMapper;
    private final AnalyticsService analytics;
    private final ScopeEnforcer enforcer;
    private final ReferenceRepository reference;

    public StageFlowService(StageFlowMapper mapper, AnalyticsMapper analyticsMapper, AnalyticsService analytics,
            ScopeEnforcer enforcer, ReferenceRepository reference) {
        this.mapper = mapper;
        this.analyticsMapper = analyticsMapper;
        this.analytics = analytics;
        this.enforcer = enforcer;
        this.reference = reference;
    }

    public List<AnalyticsService.DistrictOption> options(AccessGrant grant) {
        require(grant, ProgramAction.READ);
        return analytics.districts(grant);
    }

    public List<ReportFilterOptions.Option> stageCodes(AccessGrant grant) {
        require(grant, ProgramAction.READ);
        return reference.displayCodes("JD01").entrySet().stream()
                .map(e -> new ReportFilterOptions.Option(e.getKey(), e.getValue())).toList();
    }

    @Transactional(readOnly = true)
    public Period period(AccessGrant grant, ProgramAction action, Map<String, String> params) {
        require(grant, action);
        var criteria = StageFlowFilter.from(params);
        String region = params.get("regionCode");
        String district = params.get("districtCode");
        var selectedPeriod = PerformanceService.reportPeriod(params.get("from"), params.get("to"),
                region, district, criteria.allPeriod());
        var scope = enforcer.effectiveScope(grant,selectedPeriod.to()==null?null:LocalDate.parse(selectedPeriod.to()));
        if (region != null && !scope.covers(new DistrictKey(region, district))) {
            throw ApiException.forbidden("OUT_OF_SCOPE", "조회할 수 없는 구역입니다.");
        }
        LocalDate today = LocalDate.now(KOREA);
        LocalDate start = AnalyticsService.date(selectedPeriod.from(), LocalDate.MIN);
        LocalDate end = AnalyticsService.date(selectedPeriod.to(), today);
        if (start.isAfter(end)) {
            throw ApiException.badRequest("INVALID_PERIOD", "시작일은 종료일보다 늦을 수 없습니다.");
        }
        if (end.isAfter(today)) {
            throw ApiException.badRequest("INVALID_PERIOD", "종료일은 오늘까지 선택할 수 있습니다.");
        }
        var query = new AnalyticsService.Query(selectedPeriod.from(), end.toString(), region, district);
        var districts = scope.districts().stream().sorted().toList();
        boolean unassigned = scope.type() == ScopeType.ALL && region == null;
        List<Map<String, Object>> rows = List.of();
        Map<String, Object> targets = Map.of();
        if (!scope.isEmptyAssignment()) {
            var schema = analyticsMapper.dashboardSchema();
            if (!criteria.personal()) {
                rows = mapper.selectDatedStages(schema, query, districts, unassigned);
                if (selectedPeriod.from() != null && selectedPeriod.to() != null) {
                    targets = mapper.selectPeriodTargets(query, districts, unassigned);
                }
            } else if (!criteria.needsTransition() || mapper.hasTransitions()) {
                rows = mapper.selectFilteredStages(schema, query, districts, unassigned, criteria);
                if (criteria.member() != null) rows = rows.stream()
                        .filter(row -> criteria.member().equals(ReportFilterOptions.memberKey(row, "groupKey"))).toList();
            }
        }
        return summarize(start, end, today, rows, targets == null ? Map.of() : targets);
    }

    static Period summarize(LocalDate start, LocalDate end, LocalDate observedThrough,
            List<Map<String, Object>> rows, Map<String, Object> targets) {
        Stage[] stages = Stage.values();
        long[] entered = new long[stages.length], retained = new long[stages.length], stock = new long[stages.length];
        long[] started = new long[PAIRS.size()], reached = new long[PAIRS.size()];
        long undated = 0;
        for (var row : rows) {
            var dates = new EnumMap<Stage, LocalDate>(Stage.class);
            Stage latest = null;
            LocalDate latestDate = null;
            for (Stage stage : stages) {
                LocalDate date = compactDate(row.get(stage.name()));
                if (date == null || date.isAfter(observedThrough)) continue;
                dates.put(stage, date);
                if (between(date, start, end)) entered[stage.ordinal()]++;
                // 같은 날 여러 단계에 도달했다면 단계 순서가 뒤인 기록으로 그날의 보유를 계산한다.
                if (!date.isAfter(end) && (latestDate == null || !date.isBefore(latestDate))) {
                    latest = stage;
                    latestDate = date;
                }
            }
            LocalDate dropout = "상신".equals(row.get("failReason")) ? null : compactDate(row.get("failDate"));
            if (latest != null && (dropout == null || dropout.isAfter(end))) {
                stock[latest.ordinal()]++;
                if (latestDate.isBefore(start)) retained[latest.ordinal()]++;
            }
            if (dates.isEmpty() && !"NEW".equals(row.get("statusCode"))) undated++;
            for (int i = 0; i < PAIRS.size(); i++) {
                Pair pair = PAIRS.get(i);
                LocalDate begin = dates.get(pair.start());
                if (begin == null || !between(begin, start, end)) continue;
                started[i]++;
                LocalDate destination = dates.get(pair.end());
                if (destination != null && !destination.isBefore(begin)) reached[i]++;
            }
        }
        List<Inventory> inventory = new ArrayList<>(stages.length);
        for (Stage stage : stages) {
            int i = stage.ordinal();
            Long target = targets.get(stage.name()) instanceof Number value ? value.longValue() : null;
            inventory.add(new Inventory(stage.label, entered[i], target, target == null ? null : ratio(entered[i], target),
                    retained[i], stock[i]));
        }
        List<Progress> progression = new ArrayList<>(PAIRS.size());
        for (int i = 0; i < PAIRS.size(); i++) {
            Pair pair = PAIRS.get(i);
            progression.add(new Progress(pair.start().label, pair.end().label, started[i], reached[i], ratio(reached[i], started[i])));
        }
        return new Period(start.equals(LocalDate.MIN) ? null : start.toString(), end.toString(), observedThrough.toString(),
                List.copyOf(inventory), List.copyOf(progression), undated);
    }

    private static boolean between(LocalDate date, LocalDate start, LocalDate end) {
        return !date.isBefore(start) && !date.isAfter(end);
    }

    static LocalDate compactDate(Object raw) {
        if (!(raw instanceof String date) || date.length() != 8) return null;
        try {
            return LocalDate.parse(date, DateTimeFormatter.BASIC_ISO_DATE);
        } catch (DateTimeParseException invalid) {
            return null;
        }
    }

    private static Double ratio(long numerator, long denominator) {
        return denominator == 0 ? null : (double) numerator / denominator;
    }

    private static void require(AccessGrant grant, ProgramAction action) {
        if (!grant.canAll(PROGRAM, ProgramAction.ACCESS, action)) {
            throw ApiException.forbidden("OUT_OF_SCOPE", "단계 이동 분석을 조회할 권한이 없습니다.");
        }
    }
}
