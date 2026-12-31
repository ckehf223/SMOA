package com.smoa.memberhistory;

import java.nio.charset.StandardCharsets;
import java.text.Collator;
import java.text.Normalizer;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.access.AccessGrant;
import com.smoa.analytics.AnalyticsService.DistrictOption;
import com.smoa.analytics.ClassReportScope;
import com.smoa.analytics.TargetAgeFilter;
import com.smoa.callingsheet.PhoneMasker;
import com.smoa.common.ApiException;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.ScopeType;
import com.smoa.program.ProgramAction;
import com.smoa.reference.ReferenceRepository;
import com.smoa.scope.ScopeEnforcer;
import com.smoa.settings.SystemSettingsService;

@Service
@Profile({"local", "prod"})
public class MemberHistoryService {
    static final String MEMBER = "memberData";
    static final String CLASS = "classData";
    static final String FINDING_EFFICIENCY = "findingEfficiency";
    static final ZoneId KOREA = ZoneId.of("Asia/Seoul");
    private static final DateTimeFormatter BASIC = DateTimeFormatter.BASIC_ISO_DATE;
    private static final List<String> WEEKDAYS = List.of("월요일", "화요일", "수요일", "목요일", "금요일", "토요일", "일요일");
    private static final List<Stage> STAGES = List.of(new Stage("findings", "찾B"), new Stage("manpik", "만픽"),
            new Stage("findA", "찾A"), new Stage("habB", "합B"), new Stage("habA", "합A"),
            new Stage("youngTta", "영따"), new Stage("bokshin", "복음방"), new Stage("cardReceived", "신카접수"),
            new Stage("centerRegistered", "센터등록"));

    private final MemberHistoryMapper mapper;
    private final AnalyticsMapper analytics;
    private final ReferenceRepository reference;
    private final ScopeEnforcer scope;
    private final SystemSettingsService settings;
    private final ClassReportScope classScopes;

    public MemberHistoryService(MemberHistoryMapper mapper, AnalyticsMapper analytics, ReferenceRepository reference,
            ScopeEnforcer scope, SystemSettingsService settings, ClassReportScope classScopes) {
        this.mapper = mapper;
        this.analytics = analytics;
        this.reference = reference;
        this.scope = scope;
        this.settings = settings;
        this.classScopes = classScopes;
    }

    public record Criteria(String from, String to, String regionCode, String districtCode, String className,
            String classification, String employment,
            @com.fasterxml.jackson.annotation.JsonIgnore List<ClassReportScope.ClassKey> classScope,
            Integer ageFrom, Integer ageTo, boolean ageUnknown) {
        public Criteria(String from, String to, String regionCode, String districtCode, String className,
                String classification, String employment, List<ClassReportScope.ClassKey> classScope) {
            this(from, to, regionCode, districtCode, className, classification, employment, classScope, null, null, false);
        }
        public Criteria(String from, String to, String regionCode, String districtCode, String className,
                String classification, String employment) {
            this(from, to, regionCode, districtCode, className, classification, employment, null);
        }
    }
    public record Period(LocalDate from, LocalDate to) { }
    public record Stage(String key, String label) { }
    public record Counts(int members, long[] current, long[] previous, long[] holdings) { }
    public record Member(String id, String name, String className, long[] current, long[] previous, long[] holdings) { }
    public record District(String regionCode, String districtCode, String label, List<Member> rows, Counts totals) { }
    public record FullTime(LocalDate asOf, LocalDate anchor, Period current, Period previous, List<Stage> stages,
            List<District> groups, Counts totals) { }
    public record Choice(String key, String label, String district) { }
    public record Hour(Integer hour, long findings) { }
    public record Place(String label, long findings, List<Hour> hours) { }
    public record Weekday(String label, long findings, List<Place> places) { }
    public record Bucket(String label, long findings) {}
    public record ClassTrend(String label, List<Bucket> dates, List<Hour> hours) {}
    public record FindingScore(String place, Integer hour, String weekday, long findings, long findA, long habB) {
        public long getScore() { return findings + 2 * findA + 3 * habB; }
    }
    public record EfficiencyTotal(long findings, long findA, long habB) {}
    public record EfficiencyPlaceHour(String place, Integer hour, long findings, long findA, long habB) {}
    public record EfficiencyPlace(String label, long findings, long findA, long habB) {}
    public record EfficiencyHour(Integer hour, long findings, long findA, long habB) {}
    public record FindingEfficiency(EfficiencyTotal total, List<EfficiencyPlaceHour> placeHours,
            List<EfficiencyPlace> places, List<EfficiencyHour> hours) {}
    public record FindingDetail(Period period, List<Choice> choices, String selected, long findings,
            long missingPlaces, long missingTimes, List<Weekday> weekdays, List<Place> places, List<Hour> hours,
            List<Bucket> ages, List<ClassTrend> classTrends, List<FindingScore> scores, FindingEfficiency efficiency) { }
    private record FindingSlot(String place, Integer hour, int weekday) {}
    private record PlaceHour(String place, Integer hour) {}

    @Transactional(readOnly = true)
    public FullTime fullTime(AccessGrant grant, String anchor, String region, String district, String search) {
        return fullTime(grant, anchor, region, district, search, null, null, false);
    }

    @Transactional(readOnly = true)
    public FullTime fullTime(AccessGrant grant, String anchor, String region, String district, String search,
            Integer ageFrom, Integer ageTo, boolean ageUnknown) {
        return fullTimeAt(grant, anchor, region, district, search, LocalDate.now(KOREA), new TargetAgeFilter(ageFrom, ageTo, ageUnknown));
    }

    FullTime fullTimeAt(AccessGrant grant, String rawAnchor, String region, String district, String rawSearch,
            LocalDate asOf) {
        return fullTimeAt(grant, rawAnchor, region, district, rawSearch, asOf, new TargetAgeFilter(null, null, false));
    }

    private FullTime fullTimeAt(AccessGrant grant, String rawAnchor, String region, String district, String rawSearch,
            LocalDate asOf, TargetAgeFilter ages) {
        requireRead(grant, MEMBER);
        LocalDate anchor = date(rawAnchor, asOf);
        if (anchor.isAfter(asOf)) anchor = asOf;
        DataScope allowed = scope.effectiveScope(grant,anchor);
        DistrictKey selected = selectedDistrict(allowed, region, district);
        String search = normalize(optional(rawSearch, 100));
        int weekStart = settings.read(grant).weekStart();
        var current = new Period(anchor.minusDays(Math.floorMod(anchor.getDayOfWeek().getValue() % 7 - weekStart, 7)), anchor);
        var previous = new Period(current.from().minusDays(7), anchor.minusDays(7));
        if (allowed.isEmptyAssignment()) return new FullTime(asOf, anchor, current, previous, STAGES, List.of(), counts(0));

        List<DistrictKey> pairs = allowed.districts().stream().sorted().toList();
        boolean unassigned = allowed.type() == ScopeType.ALL;
        var roster = mapper.roster(anchor.format(BASIC), pairs, unassigned, reference.hasRosterSort());
        var unique = uniqueRosterNames(roster);
        Map<String, Member> members = new HashMap<>();
        Map<DistrictKey, List<Member>> groups = new HashMap<>();
        for (var row : roster) {
            DistrictKey pair = rowDistrict(row);
            String name = text(row, "name");
            if (!truth(row.get("fullTime")) || selected != null && !selected.equals(pair)
                    || !normalize(name).contains(search)) continue;
            String id = text(row, "memberId");
            if (id.isEmpty()) continue;
            String className = text(row, "className");
            if (className.matches("[0-9]+")) className += "반";
            var member = new Member(id, safe(name), safe(className), stageCounts(), stageCounts(), stageCounts());
            members.put(id, member);
            groups.computeIfAbsent(pair, ignored -> new ArrayList<>()).add(member);
        }
        if (!members.isEmpty()) {
            var filter = new Criteria(previous.from().toString(), current.to().toString(), null, null, null, null, null, null, ages.from(), ages.to(), ages.unknown());
            var people = mapper.holdingPeople(analytics.dashboardSchema(), filter, anchor.format(BASIC),
                    mapper.hasTargetJournal(), pairs, unassigned);
            for (var row : people) {
                String id = text(row, "memberId");
                if (id.isEmpty()) id = unique.get(new RosterName(rowDistrict(row), normalize(text(row, "memberName"))));
                Member member = members.get(id);
                if (member != null) countPerson(row, member, current, previous, anchor.equals(asOf));
            }
        }

        var labels = labels(allowed,anchor);
        var districtOrder = List.copyOf(labels.keySet());
        var result = new ArrayList<District>();
        if (selected != null && search.isEmpty()) groups.computeIfAbsent(selected, ignored -> new ArrayList<>());
        groups.forEach((pair, rows) -> {
            result.add(new District(pair == null ? null : pair.regionCode(), pair == null ? null : pair.districtCode(),
                    pair == null ? "구역 미지정" : labels.getOrDefault(pair, pair.districtCode()), List.copyOf(rows), summarize(rows)));
        });
        result.sort(Comparator.comparing((District item) -> item.regionCode() != null)
                .thenComparingInt(item -> ReferenceRepository.displayPosition(districtOrder,
                        DistrictKey.valid(item.regionCode(), item.districtCode()) ? new DistrictKey(item.regionCode(), item.districtCode()) : null))
                .thenComparing(item -> Objects.toString(item.regionCode(), ""))
                .thenComparing(item -> Objects.toString(item.districtCode(), "")));
        return new FullTime(asOf, anchor, current, previous, STAGES, List.copyOf(result), summarize(members.values()));
    }

    @Transactional(readOnly = true)
    public List<DistrictOption> findingEfficiencyOptions(AccessGrant grant) {
        requireRead(grant, FINDING_EFFICIENCY);
        return labels(scope.effectiveScope(grant)).entrySet().stream()
                .map(entry -> new DistrictOption(entry.getKey().regionCode(), entry.getKey().districtCode(), entry.getValue()))
                .toList();
    }

    @Transactional(readOnly = true)
    public FindingDetail findingDetail(AccessGrant grant, String program, String rawFrom, String rawTo, String region,
            String district, String className, String classification, String requestedGroup) {
        return findingDetail(grant, program, rawFrom, rawTo, region, district, className, classification, requestedGroup, null, false);
    }

    @Transactional(readOnly = true)
    public FindingDetail findingDetail(AccessGrant grant, String program, String rawFrom, String rawTo, String region,
            String district, String className, String classification, String requestedGroup, String employment, boolean allPeriod) {
        return findingDetail(grant, program, rawFrom, rawTo, region, district, className, classification, requestedGroup,
                employment, allPeriod, null, null, false);
    }

    @Transactional(readOnly = true)
    public FindingDetail findingDetail(AccessGrant grant, String program, String rawFrom, String rawTo, String region,
            String district, String className, String classification, String requestedGroup, String employment, boolean allPeriod,
            Integer ageFrom, Integer ageTo, boolean ageUnknown) {
        var ages = new TargetAgeFilter(ageFrom, ageTo, ageUnknown);
        if (!Set.of(MEMBER, CLASS, FINDING_EFFICIENCY).contains(program)) {
            throw ApiException.notFound("찾기 상세 메뉴를 찾을 수 없습니다.");
        }
        requireRead(grant, program);
        var requested = com.smoa.analytics.PerformanceService.reportPeriod(rawFrom, rawTo, region, district, allPeriod);
        var period = new Period(requested.from() == null ? null : LocalDate.parse(requested.from()),
                requested.to() == null ? null : LocalDate.parse(requested.to()));
        var access = classScopes.resolve(grant, program,period.to());
        var allowed = access.scope();
        String classFilter = access.classFilter(optional(className, 60));
        selectedDistrict(allowed, region, district);
        List<Map<String, Object>> facts = allowed.isEmptyAssignment() ? List.of() : mapper.findingGroups(
                analytics.dashboardSchema(), new Criteria(requested.from(), requested.to(), region, district,
                        classFilter, optional(classification, 60), optional(employment, 60), access.classes(), ages.from(), ages.to(), ages.unknown()), allowed.districts().stream().sorted().toList(),
                allowed.type() == ScopeType.ALL);
        if (access.classes() != null) facts = facts.stream().filter(row -> allowed.covers(rowDistrict(row))
                && access.includes(text(row, "regionCode"), text(row, "className"))).toList();
        return summarizeFindings(program, period, facts, labels(allowed,period.to()),
                CLASS.equals(program) ? reference.displayCodes("PS02") : Map.of(), optional(requestedGroup, 360));
    }

    static FindingDetail summarizeFindings(String program, Period period, List<Map<String, Object>> facts,
            Map<DistrictKey, String> labels, Map<String, String> classes, String requestedGroup) {
        var choices = new LinkedHashMap<String, Choice>();
        var sourceOrder = new HashMap<String, Integer>();
        var districtOrder = List.copyOf(labels.keySet());
        var classOrder = List.copyOf(classes.keySet());
        var comparable = names();
        boolean memberView = MEMBER.equals(program);
        boolean classView = CLASS.equals(program);
        if (classView) facts = facts.stream().filter(row ->
                com.smoa.analytics.ReportFilterOptions.visibleClass(text(row, "className"), classes)).toList();
        if (memberView || classView) for (var row : facts) {
            String key = findingKey(row, memberView);
            if (!choices.containsKey(key)) {
                DistrictKey district = rowDistrict(row);
                String label = text(row, memberView ? "memberName" : "className");
                sourceOrder.put(key, memberView ? ReferenceRepository.displayPosition(districtOrder, district)
                        : ReferenceRepository.displayPosition(classOrder, label));
                if (!memberView) label = classes.getOrDefault(label, label);
                if (label.isEmpty()) label = memberView ? "인도자 미입력" : "반 미입력";
                choices.put(key, new Choice(key, safe(label), memberView && district != null ? labels.get(district) : null));
            }
        }
        String selected = (memberView || classView) && requestedGroup != null ? requestedGroup : "";
        var days = WEEKDAYS.stream().map(label -> new DayCount(label, new HashMap<>())).toList();
        long findings = 0;
        var placeTotals = new DayCount("전체", new HashMap<>());
        var ageCounts = new java.util.TreeMap<Integer, Long>(Comparator.nullsLast(Comparator.naturalOrder()));
        var hourCounts = new java.util.TreeMap<Integer, Long>(Comparator.nullsLast(Comparator.naturalOrder()));
        var classDays = new LinkedHashMap<String, java.util.SortedMap<String, Long>>();
        var classHours = new LinkedHashMap<String, java.util.SortedMap<Integer, Long>>();
        var scored = new HashMap<FindingSlot, long[]>();
        long missingPlaces = 0;
        long missingTimes = 0;
        for (var row : facts) {
            if (!selected.isEmpty() && !selected.equals(findingKey(row, memberView))) continue;
            int dayIndex = ((Number) row.get("weekday")).intValue();
            long count = ((Number) row.get("amount")).longValue();
            String place = Normalizer.normalize(text(row, "place"), Normalizer.Form.NFC);
            Integer hour = row.get("hourOfDay") instanceof Number n ? n.intValue() : null;
            var amounts = scored.computeIfAbsent(new FindingSlot(place, hour, dayIndex), ignored -> new long[3]);
            amounts[0] += count;
            amounts[1] += ((Number) row.getOrDefault("findA", 0)).longValue();
            amounts[2] += ((Number) row.getOrDefault("habB", 0)).longValue();
            findings += count;
            Integer age = row.get("age") instanceof Number n ? n.intValue() : null;
            ageCounts.merge(age, count, Long::sum);
            hourCounts.merge(hour, count, Long::sum);
            placeTotals.places().computeIfAbsent(place, ignored -> new HashMap<>()).merge(hour, count, Long::sum);
            if (classView) {
                String code = text(row, "className");
                String label = classes.getOrDefault(code, code.isEmpty() ? "반 미입력" : safe(code));
                String date = text(row, "day");
                if (!date.isEmpty()) classDays.computeIfAbsent(label, ignored -> new java.util.TreeMap<>()).merge(date, count, Long::sum);
                if (hour != null) classHours.computeIfAbsent(label, ignored -> new java.util.TreeMap<>()).merge(hour, count, Long::sum);
            }
            if (place.isEmpty()) missingPlaces += count;
            if (hour == null) missingTimes += count;
            days.get(dayIndex).places().computeIfAbsent(place, ignored -> new HashMap<>()).merge(hour, count, Long::sum);
        }
        var visibleChoices = choices.values().stream().sorted(Comparator.comparingInt((Choice option) -> sourceOrder.get(option.key()))
                .thenComparing(Choice::label, comparable)
                .thenComparing(option -> Objects.toString(option.district(), ""), comparable).thenComparing(Choice::key)).toList();
        var result = days.stream().map(day -> weekday(day, comparable)).toList();
        var trends = new java.util.LinkedHashSet<>(classes.values());
        trends.addAll(classDays.keySet());
        return new FindingDetail(period, visibleChoices, selected, findings, missingPlaces, missingTimes, result,
                weekday(placeTotals, comparable).places(), hours(hourCounts),
                ageCounts.entrySet().stream().map(e -> new Bucket(e.getKey() == null ? "나이 미입력" : e.getKey() + "세", e.getValue())).toList(),
                trends.stream().filter(classDays::containsKey).map(label -> new ClassTrend(label,
                        classDays.get(label).entrySet().stream().map(e -> new Bucket(e.getKey(), e.getValue())).toList(),
                        hours(classHours.getOrDefault(label, java.util.Collections.emptySortedMap())))).toList(),
                scored.entrySet().stream().map(entry -> {
                    var slot = entry.getKey();
                    var amounts = entry.getValue();
                    return new FindingScore(slot.place().isEmpty() ? "장소 미입력" : safe(slot.place()), slot.hour(),
                            WEEKDAYS.get(slot.weekday()), amounts[0], amounts[1], amounts[2]);
                }).sorted(Comparator.comparingLong(FindingScore::getScore).reversed()
                        .thenComparing(FindingScore::place, comparable)
                        .thenComparing(FindingScore::hour, Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparingInt(score -> WEEKDAYS.indexOf(score.weekday()))).toList(),
                findingEfficiency(scored, comparable));
    }

    private static FindingEfficiency findingEfficiency(Map<FindingSlot, long[]> scored, Comparator<String> names) {
        var total = new long[3];
        var placeHours = new HashMap<PlaceHour, long[]>();
        var places = new HashMap<String, long[]>();
        var hours = new HashMap<Integer, long[]>();
        scored.forEach((slot, counts) -> {
            addMilestones(total, counts);
            addMilestones(placeHours.computeIfAbsent(new PlaceHour(slot.place(), slot.hour()), key -> new long[3]), counts);
            addMilestones(places.computeIfAbsent(slot.place(), key -> new long[3]), counts);
            addMilestones(hours.computeIfAbsent(slot.hour(), key -> new long[3]), counts);
        });
        var hourOrder = Comparator.nullsLast(Comparator.<Integer>naturalOrder());
        return new FindingEfficiency(new EfficiencyTotal(total[0], total[1], total[2]),
                placeHours.entrySet().stream().map(entry -> {
                    var slot = entry.getKey();
                    var counts = entry.getValue();
                    return new EfficiencyPlaceHour(placeLabel(slot.place()), slot.hour(), counts[0], counts[1], counts[2]);
                }).sorted(Comparator.comparingLong(EfficiencyPlaceHour::findings).reversed()
                        .thenComparing(EfficiencyPlaceHour::place, names).thenComparing(EfficiencyPlaceHour::hour, hourOrder))
                        .toList(),
                places.entrySet().stream().map(entry -> {
                    var counts = entry.getValue();
                    return new EfficiencyPlace(placeLabel(entry.getKey()), counts[0], counts[1], counts[2]);
                }).sorted(Comparator.comparingLong(EfficiencyPlace::findings).reversed()
                        .thenComparing(EfficiencyPlace::label, names)).toList(),
                hours.entrySet().stream().sorted(Map.Entry.comparingByKey(hourOrder)).map(entry -> {
                    var counts = entry.getValue();
                    return new EfficiencyHour(entry.getKey(), counts[0], counts[1], counts[2]);
                }).toList());
    }

    private static void addMilestones(long[] total, long[] count) {
        for (int i = 0; i < total.length; i++) total[i] += count[i];
    }

    private static String placeLabel(String place) {
        return place.isEmpty() ? "장소 미입력" : safe(place);
    }

    private static List<Hour> hours(Map<Integer, Long> counts) {
        return counts.entrySet().stream().map(e -> new Hour(e.getKey(), e.getValue())).toList();
    }

    private record DayCount(String label, Map<String, Map<Integer, Long>> places) { }
    private record RosterName(DistrictKey district, String name) { }

    private static Weekday weekday(DayCount day, Comparator<String> order) {
        var places = day.places().entrySet().stream().map(entry -> new Place(
                placeLabel(entry.getKey()),
                entry.getValue().values().stream().mapToLong(Long::longValue).sum(),
                entry.getValue().entrySet().stream().sorted(Map.Entry.comparingByKey(Comparator.nullsLast(Comparator.naturalOrder())))
                        .map(hour -> new Hour(hour.getKey(), hour.getValue())).toList()))
                .sorted(Comparator.comparing((Place p) -> "장소 미입력".equals(p.label()))
                        .thenComparing(Comparator.comparingLong(Place::findings).reversed()).thenComparing(Place::label, order)).toList();
        return new Weekday(day.label(), places.stream().mapToLong(Place::findings).sum(), places);
    }

    private static String findingKey(Map<String, Object> row, boolean memberView) {
        String key = memberView ? text(row, "regionCode") + "/" + text(row, "districtCode") + "/" + text(row, "memberKey")
                : "class:" + text(row, "className");
        return UUID.nameUUIDFromBytes(key.getBytes(StandardCharsets.UTF_8)).toString();
    }

    private static Map<RosterName, String> uniqueRosterNames(List<Map<String, Object>> roster) {
        Map<RosterName, String> unique = new HashMap<>();
        Set<RosterName> ambiguous = new java.util.HashSet<>();
        for (var row : roster) {
            var name = new RosterName(rowDistrict(row), normalize(text(row, "name")));
            if (name.district() == null || name.name().isEmpty()) continue;
            if (unique.putIfAbsent(name, text(row, "memberId")) != null) ambiguous.add(name);
        }
        ambiguous.forEach(unique::remove);
        return unique;
    }

    static void countPerson(Map<String, Object> row, Member member, Period current, Period previous, boolean asOf) {
        LocalDate latest = null;
        int holding = -1;
        for (int i = 0; i < STAGES.size(); i++) {
            LocalDate reached = storedDate(text(row, STAGES.get(i).key()));
            if (reached == null) continue;
            if (within(current, reached)) member.current()[i]++;
            if (within(previous, reached)) member.previous()[i]++;
            if (!reached.isAfter(current.to()) && (latest == null || !reached.isBefore(latest))) {
                latest = reached;
                holding = i;
            }
        }
        LocalDate eventDate = storedDate(text(row, "eventDate"));
        LocalDate failDate = storedDate(text(row, "failDate"));
        boolean eventReached = eventDate != null && !eventDate.isAfter(current.to());
        if (failDate != null && !failDate.isAfter(current.to()) && (!eventReached || !eventDate.isAfter(failDate))) return;
        if (eventReached && (latest == null || !eventDate.isBefore(latest))) {
            if ("DROP".equals(text(row, "eventKind"))) return;
            holding = stageIndex(text(row, "eventStage"));
        }
        if (asOf && latest != null && !eventReached && !text(row, "stage").isEmpty()) {
            holding = stageIndex(text(row, "stage"));
        }
        if (holding >= 0) member.holdings()[holding]++;
    }

    private static int stageIndex(String stage) {
        return switch (normalize(stage)) {
            case "cb", "찾b" -> 0;
            case "mp", "만픽" -> 1;
            case "ca", "찾a" -> 2;
            case "hb", "합b" -> 3;
            case "ha", "합a", "육따", "합a(육따)" -> 4;
            case "yd", "영따", "따기" -> 5;
            case "bb", "ba", "bc", "bd", "bs", "복a", "복b", "복c", "복d", "복신", "복음방" -> 6;
            case "sc", "신카접수", "신가접수", "수강신청서", "수신서" -> 7;
            case "sd", "센터등록" -> 8;
            default -> -1;
        };
    }

    private static boolean within(Period period, LocalDate date) {
        return !date.isBefore(period.from()) && !date.isAfter(period.to());
    }

    private static long[] stageCounts() {
        return new long[STAGES.size()];
    }

    private static Counts counts(int members) {
        return new Counts(members, stageCounts(), stageCounts(), stageCounts());
    }

    private static Counts summarize(java.util.Collection<Member> rows) {
        var result = counts(rows.size());
        for (var row : rows) {
            for (int i = 0; i < STAGES.size(); i++) {
                result.current()[i] += row.current()[i];
                result.previous()[i] += row.previous()[i];
                result.holdings()[i] += row.holdings()[i];
            }
        }
        return result;
    }

    private Map<DistrictKey, String> labels(DataScope dataScope) { return labels(dataScope,null); }

    private Map<DistrictKey, String> labels(DataScope dataScope,LocalDate day) {
        Map<String, String> regions = new HashMap<>();
        reference.regions().forEach(region -> regions.put(region.regionCode(), region.name()));
        Map<DistrictKey, String> result = new LinkedHashMap<>();
        scope.districtsOn(day).stream().filter(district -> dataScope.covers(district.key())).forEach(district -> {
            String region = regions.get(district.key().regionCode());
            result.put(district.key(), safe(region == null ? district.name() : region + " / " + district.name()));
        });
        return result;
    }

    private static DistrictKey selectedDistrict(DataScope allowed, String region, String district) {
        if (region == null && district == null) return null;
        if (!DistrictKey.valid(region, district)) throw ApiException.badRequest("INVALID_DISTRICT", "지역과 구역을 함께 선택하세요.");
        var key = new DistrictKey(region, district);
        if (!allowed.covers(key)) throw ApiException.forbidden("OUT_OF_SCOPE", "접근할 수 없는 구역입니다.");
        return key;
    }

    private static DistrictKey rowDistrict(Map<String, Object> row) {
        String region = text(row, "regionCode");
        String district = text(row, "districtCode");
        return DistrictKey.valid(region, district) ? new DistrictKey(region, district) : null;
    }

    private static void requireRead(AccessGrant grant, String program) {
        if (!grant.canAll(program, ProgramAction.ACCESS, ProgramAction.READ)) {
            throw ApiException.forbidden("REPORT_ACCESS_DENIED", "자료 조회 권한을 확인해 주세요.");
        }
    }

    private static boolean truth(Object value) {
        return Boolean.TRUE.equals(value) || value instanceof Number n && n.intValue() != 0;
    }

    private static String text(Map<String, Object> row, String key) {
        return Objects.toString(row.get(key), "").strip();
    }

    private static String safe(String value) {
        return PhoneMasker.maskForDisplay(value);
    }

    private static String normalize(String text) {
        return Normalizer.normalize(Objects.toString(text, ""), Normalizer.Form.NFC)
                .replaceAll("[\\p{Z}\\s]+", "").toLowerCase(Locale.ROOT);
    }

    private static Comparator<String> names() {
        return Collator.getInstance(Locale.KOREAN)::compare;
    }

    private static String optional(String value, int limit) {
        if (value == null || value.isBlank()) return null;
        if (value.length() > limit) throw ApiException.badRequest("INVALID_FILTER", "조회 조건을 확인하세요.");
        return value.strip();
    }

    private static LocalDate storedDate(String value) {
        if (value.length() != 8) return null;
        try {
            LocalDate parsed = LocalDate.parse(value, BASIC);
            return parsed.getYear() > 0 ? parsed : null;
        } catch (DateTimeParseException ignored) {
            return null;
        }
    }

    private static LocalDate date(String raw, LocalDate fallback) {
        if (raw == null || raw.isBlank()) return fallback;
        try {
            LocalDate day = LocalDate.parse(raw);
            if (day.getYear() >= 1900 && day.getYear() <= 9999) return day;
        } catch (DateTimeParseException ignored) {
            // 오류 메시지에 요청 원문을 넣지 않는다.
        }
        throw invalidPeriod();
    }

    private static ApiException invalidPeriod() {
        return ApiException.badRequest("INVALID_PERIOD", "조회 기간을 확인하세요. 시작일과 종료일은 1년 이내로 지정할 수 있습니다.");
    }
}
