package com.smoa.regiontrend;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.access.AccessGrant;
import com.smoa.analytics.AnalyticsService;
import com.smoa.common.ApiException;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.ReferenceRepository;
import com.smoa.reference.Region;
import com.smoa.scope.ScopeEnforcer;
import com.smoa.settings.SystemSettingsService;

@Service
@Profile({"local", "prod"})
@Transactional(readOnly = true)
public class RegionTrendService {
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final DateTimeFormatter DB_DATE = DateTimeFormatter.BASIC_ISO_DATE;
    private static final List<Stage> STAGES = List.of(
            new Stage("findings", "찾B"), new Stage("manpik", "만픽"), new Stage("findA", "찾A"),
            new Stage("habB", "합B"), new Stage("habA", "합A"), new Stage("youngTta", "영따"),
            new Stage("bokshin", "복음방"), new Stage("cardReceived", "신카접수"), new Stage("centerRegistered", "센터등록"));
    private static final Map<String, Integer> SNAPSHOT_STAGES = Map.of(
            "findB", 0, "findA", 2, "hapB", 3, "hapA", 4, "youngTta", 5, "gospelHolding", 6);

    public record Stage(String key, String label) {}
    public record DistrictOption(String regionCode, String districtCode, String name, String regionName) {
        DistrictKey key() { return new DistrictKey(regionCode, districtCode); }
    }
    public record Measure(Long count, Double rate, Long stock, String stockSource) {}
    public record DistrictMeasures(String regionCode, String districtCode, Map<String, Measure> stages) {}
    public record Week(LocalDate from, LocalDate to, LocalDate end, boolean partial,
            Map<String, Measure> total, List<DistrictMeasures> districts) {}
    public record Trend(LocalDate anchor, int weekStart, List<Stage> stages, List<DistrictOption> districts,
            List<DistrictOption> compareDistricts, List<Week> weeks, Week comparison) {}

    record Slot(int index, LocalDate from, LocalDate to, LocalDate end, boolean partial) {}
    record Plan(List<Slot> weeks, Slot comparison) {}
    public record DbWindow(int index, String from, String to) {
        DbWindow(Slot slot) { this(slot.index(), slot.from().format(DB_DATE), slot.to().format(DB_DATE)); }
    }
    private record FactKey(int slot, DistrictKey district, int stage) {}
    private record Sources(Map<FactKey, Long> arrivals, Map<FactKey, Long> datedStock, Map<FactKey, Long> snapshots) {}

    private final RegionTrendMapper mapper;
    private final AnalyticsMapper analytics;
    private final ReferenceRepository reference;
    private final ScopeEnforcer scope;
    private final SystemSettingsService settings;

    public RegionTrendService(RegionTrendMapper mapper, AnalyticsMapper analytics, ReferenceRepository reference,
            ScopeEnforcer scope, SystemSettingsService settings) {
        this.mapper = mapper;
        this.analytics = analytics;
        this.reference = reference;
        this.scope = scope;
        this.settings = settings;
    }

    public Trend trend(AccessGrant grant, String rawAnchor, boolean includeCurrent, String regionCode, String districtCode) {
        return load(grant, rawAnchor, includeCurrent, regionCode, districtCode, LocalDate.now(SEOUL));
    }

    Trend load(AccessGrant grant, String rawAnchor, boolean includeCurrent, String rawRegion, String rawDistrict, LocalDate today) {
        return load(grant, rawAnchor, includeCurrent, rawRegion, rawDistrict, today, null, null);
    }

    public Trend trend(AccessGrant grant, String anchor, boolean current, String region, String district,
            String compareRegion, String compareDistrict) {
        return load(grant, anchor, current, region, district, LocalDate.now(SEOUL), compareRegion, compareDistrict);
    }

    private Trend load(AccessGrant grant, String rawAnchor, boolean includeCurrent, String rawRegion, String rawDistrict,
            LocalDate today, String compareRegion, String compareDistrict) {
        LocalDate anchor = anchor(rawAnchor, today);
        String region = code(rawRegion);
        String district = code(rawDistrict);
        if (district != null && !DistrictKey.valid(region, district)) {
            throw ApiException.badRequest("INVALID_DISTRICT", "구역을 선택할 때 지역도 지정해 주세요.");
        }

        var visible = scope.effectiveScope(grant,anchor);
        Map<String, String> regionNames = new HashMap<>();
        var regions = reference.regions();
        for (Region option : regions) {
            regionNames.put(option.regionCode(), option.name());
        }
        var available = scope.districtsOn(anchor).stream().filter(option -> option.active())
                .map(option -> new DistrictOption(option.key().regionCode(), option.key().districtCode(), option.name(),
                        regionNames.getOrDefault(option.key().regionCode(), option.key().regionCode())))
                .toList();
        var options = available.stream().filter(option -> visible.allows(option.key())).toList();
        var activeRegions = regions.stream().filter(Region::active).map(Region::regionCode)
                .collect(java.util.stream.Collectors.toSet());
        var compareOptions = options.isEmpty() ? List.<DistrictOption>of() : available.stream()
                .filter(option -> activeRegions.contains(option.regionCode())).toList();
        var selected = options.stream().filter(option -> region == null || option.regionCode().equals(region))
                .filter(option -> district == null || option.districtCode().equals(district)).map(DistrictOption::key).toList();
        if (region != null && selected.isEmpty()) {
            throw ApiException.forbidden("OUT_OF_SCOPE", "접근할 수 없는 지역 또는 구역입니다.");
        }

        int weekStart = settings.read(grant).weekStart();
        Plan plan = plan(anchor, today, weekStart, includeCurrent);
        List<Slot> windows = new ArrayList<>(plan.weeks());
        if (plan.comparison() != null) windows.add(plan.comparison());
        var series = new ArrayList<>(selected);
        if (compareRegion != null || compareDistrict != null) {
            if (!DistrictKey.valid(compareRegion, compareDistrict)) throw ApiException.badRequest("INVALID_DISTRICT", "비교할 지역과 구역을 함께 선택해 주세요.");
            var pair = new DistrictKey(compareRegion, compareDistrict);
            if (compareOptions.stream().noneMatch(option -> option.key().equals(pair)))
                throw ApiException.forbidden("OUT_OF_SCOPE", "비교할 수 없는 구역입니다.");
            if (!series.contains(pair)) series.add(pair);
        }
        Sources sources = series.isEmpty() ? new Sources(Map.of(), Map.of(), Map.of()) : readSources(anchor, windows, series);
        var weeks = plan.weeks().stream().map(slot -> summarize(slot, selected, series, sources)).toList();
        Week comparison = plan.comparison() == null ? null : summarize(plan.comparison(), selected, series, sources);
        return new Trend(anchor, weekStart, STAGES, options, compareOptions, weeks, comparison);
    }

    static Plan plan(LocalDate anchor, LocalDate today, int weekStart, boolean includeCurrent) {
        int day = anchor.getDayOfWeek().getValue() % 7;
        LocalDate weekFrom = anchor.minusDays(Math.floorMod(day - weekStart, 7));
        LocalDate weekTo = weekFrom.plusDays(6);
        boolean complete = !weekTo.isAfter(anchor) && weekTo.isBefore(today);
        LocalDate lastFrom = includeCurrent || complete ? weekFrom : weekFrom.minusWeeks(1);
        List<Slot> weeks = new ArrayList<>(8);
        for (int index = 0; index < 8; index++) {
            LocalDate from = lastFrom.minusWeeks(7L - index);
            LocalDate end = from.plusDays(6);
            boolean partial = end.isAfter(anchor) || !end.isBefore(today);
            weeks.add(new Slot(index, from, partial ? anchor : end, end, partial));
        }
        Slot latest = weeks.getLast();
        Slot prior = latest.partial()
                ? new Slot(8, latest.from().minusWeeks(1), latest.to().minusWeeks(1), latest.end().minusWeeks(1), false) : null;
        return new Plan(List.copyOf(weeks), prior);
    }

    private Sources readSources(LocalDate anchor, List<Slot> windows, List<DistrictKey> districts) {
        var parameters = Map.<String, Object>of("schema", analytics.dashboardSchema(),
                "f", new AnalyticsService.Query(windows.getFirst().from().toString(), anchor.toString(), null, null),
                "windows", windows.stream().map(DbWindow::new).toList(), "districts", districts,
                "scopeAll", false, "unassigned", false);
        Map<FactKey, Long> arrivals = new HashMap<>();
        Map<FactKey, Long> stock = new HashMap<>();
        for (var row : mapper.selectFacts(parameters)) {
            var target = "stock".equals(row.get("kind")) ? stock : arrivals;
            target.put(new FactKey(number(row, "periodIndex").intValue(), district(row),
                    number(row, "stageIndex").intValue()), number(row, "amount").longValue());
        }
        Map<FactKey, Long> snapshots = new HashMap<>();
        if (mapper.hasStockSnapshots()) {
            record Boundary(String region, LocalDate date) {}
            var changed = new HashMap<Boundary,Boolean>();
            for (var row : mapper.selectStockSnapshots(parameters)) {
                Integer stage = SNAPSHOT_STAGES.get(row.get("metric"));
                var index = number(row, "periodIndex").intValue();
                var district = district(row);
                // A pre-reorganization district total cannot be split by employee. Recompute from milestones.
                if (windows.stream().anyMatch(slot -> slot.index() == index
                        && changed.computeIfAbsent(new Boundary(district.regionCode(), slot.to()),
                            boundary -> reference.changedBetween(boundary.region(),boundary.date(),anchor)))) continue;
                if (stage != null) snapshots.put(new FactKey(index, district, stage),
                        number(row, "amount").longValue());
            }
        }
        return new Sources(arrivals, stock, snapshots);
    }

    private Week summarize(Slot slot, List<DistrictKey> districts, List<DistrictKey> series, Sources sources) {
        List<DistrictMeasures> rows = series.stream().map(district -> new DistrictMeasures(
                district.regionCode(), district.districtCode(), measures(slot, List.of(district), sources))).toList();
        return new Week(slot.from(), slot.to(), slot.end(), slot.partial(), measures(slot, districts, sources), rows);
    }

    private Map<String, Measure> measures(Slot slot, List<DistrictKey> districts, Sources sources) {
        Map<String, Measure> result = new LinkedHashMap<>();
        Long previous = null;
        for (int stage = 0; stage < STAGES.size(); stage++) {
            final int stageIndex = stage;
            List<FactKey> keys = districts.stream().map(district -> new FactKey(slot.index(), district, stageIndex)).toList();
            boolean populated = !keys.isEmpty();
            Long count = populated ? keys.stream().mapToLong(key -> sources.arrivals().getOrDefault(key, 0L)).sum() : null;
            boolean exact = populated && keys.stream().allMatch(sources.snapshots()::containsKey);
            Map<FactKey, Long> stockSource = exact ? sources.snapshots() : sources.datedStock();
            Long stock = populated ? keys.stream().mapToLong(key -> stockSource.getOrDefault(key, 0L)).sum() : null;
            Long base = stage == 0 ? count : previous;
            Double rate = count != null && base != null && base > 0 ? 100.0 * count / base : null;
            result.put(STAGES.get(stage).key(), new Measure(count, rate, stock,
                    populated ? exact ? "snapshot" : "milestone" : null));
            previous = count;
        }
        return result;
    }

    private static DistrictKey district(Map<String, Object> row) {
        return new DistrictKey(Objects.toString(row.get("regionCode")), Objects.toString(row.get("districtCode")));
    }

    private static Number number(Map<String, Object> row, String key) {
        return (Number) row.get(key);
    }

    private static String code(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String value = raw.strip();
        if (value.length() > 60) throw ApiException.badRequest("INVALID_DISTRICT", "지역·구역 코드를 확인해 주세요.");
        return value;
    }

    private static LocalDate anchor(String raw, LocalDate today) {
        if (raw == null || raw.isBlank()) return today;
        try {
            LocalDate value = LocalDate.parse(raw);
            if (!value.isAfter(today) && value.getYear() >= 1900) return value;
        } catch (DateTimeParseException ignored) {
            // Invalid format and unsupported ranges share the same validation response.
        }
        throw ApiException.badRequest("INVALID_TREND_DATE", "오늘까지의 조회 기준일을 입력해 주세요.");
    }
}
