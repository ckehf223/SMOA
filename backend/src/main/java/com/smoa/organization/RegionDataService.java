package com.smoa.organization;

import static com.smoa.organization.BusinessService.date;
import static com.smoa.organization.BusinessService.key;
import static com.smoa.organization.BusinessService.normalize;
import static com.smoa.organization.BusinessService.text;

import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Predicate;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.access.AccessGrant;
import com.smoa.analysis.AnalysisData;
import com.smoa.analysis.AnalysisData.Activity;
import com.smoa.analysis.DatabaseAnalysis;
import com.smoa.common.ApiException;
import com.smoa.permission.DistrictKey;
import com.smoa.scope.ScopeEnforcer;

@Service
@Profile({"local", "prod"})
@Transactional(readOnly = true)
public class RegionDataService {
    private static final String STREET = "노방";
    private static final String SOCIALING = "소셜링";
    private static final String UNCLASSIFIED = "__unclassified__";
    private final com.smoa.analytics.PerformanceService performance;
    private final BusinessService shared;
    private final DatabaseAnalysis database;
    private final ScopeEnforcer enforcer;

    public RegionDataService(BusinessService shared, DatabaseAnalysis database, ScopeEnforcer enforcer) {
        this(shared, database, enforcer, null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public RegionDataService(BusinessService shared, DatabaseAnalysis database, ScopeEnforcer enforcer,
            com.smoa.analytics.PerformanceService performance) {
        this.performance = performance;
        this.shared = shared;
        this.database = database;
        this.enforcer = enforcer;
    }

    public record Query(String from, String to, String regionCode, String districtCode, String classification2,
            String className, String employment, Boolean allPeriod, Integer ageFrom, Integer ageTo, Boolean ageUnknown) {
        public Query(String from, String to, String regionCode, String districtCode, String classification2,
                String className, String employment, Boolean allPeriod) {
            this(from, to, regionCode, districtCode, classification2, className, employment, allPeriod, null, null, false);
        }
        public Query(String from, String to, String regionCode, String districtCode, String classification2) {
            this(from, to, regionCode, districtCode, classification2, null, null, false);
        }
    }

    public record DistrictRow(String regionCode, String districtCode, String name, int members, int street,
            int socialing, int combined, int streetOnly, int socialingOnly, int both, int neither, long minutes,
            int matched, int findings, Integer previous, Integer change) {
    }

    public record TimeRow(String time, int findings, int streetFindings, int matched, long minutes) {
    }

    public record DistrictHours(String name, List<TimeRow> hours, List<TimeRow> weekdays) {
    }

    public record Result(LocalDate from, LocalDate to, LocalDate previousFrom, LocalDate previousTo, String classification2,
            DistrictRow total, List<DistrictRow> items, List<TimeRow> days, List<TimeRow> hours,
            List<DistrictHours> districtHours, List<TimeRow> weekdays, List<String> classifications, List<Map<String, Object>> districts, com.smoa.analytics.PerformanceService.Overview stages) {
    }

    private record Credited(DistrictKey district, String member) {
    }

    private record Span(LocalDateTime from, LocalDateTime to) {
    }

    public Result overview(AccessGrant grant, Query request) {
        var ages = new com.smoa.analytics.TargetAgeFilter(request.ageFrom(), request.ageTo(), Boolean.TRUE.equals(request.ageUnknown()));
        boolean open = Boolean.TRUE.equals(request.allPeriod());
        LocalDate to = date(request.to());
        LocalDate from = date(request.from());
        if (!open && to == null) to = LocalDate.now(BusinessService.SEOUL);
        if (!open && from == null) from = to.withDayOfMonth(1);
        boolean compare = from != null && to != null;
        long period = compare ? java.time.temporal.ChronoUnit.DAYS.between(from, to) + 1 : 0;
        if (compare && (period < 1 || from.minusDays(period).getYear() < 1000)) {
            throw ApiException.badRequest("INVALID_DATE_RANGE", "조회 기간을 확인해 주세요.");
        }
        boolean sparse = !compare || period > 3660;
        String selectedClassification = "all".equals(request.classification2()) ? null : BusinessService.optional(request.classification2(), 60);
        LocalDate previousFrom = compare ? from.minusDays(period) : null;
        // A period that is still running (end date after today) is compared with the same number of elapsed days
        // of the previous period, so a half-finished week is not shown as a large drop against a full week.
        LocalDate today = LocalDate.now(BusinessService.SEOUL);
        long comparedDays = compare && to.isAfter(today) && !from.isAfter(today)
                ? java.time.temporal.ChronoUnit.DAYS.between(from, today) + 1 : period;
        LocalDate previousTo = compare ? previousFrom.plusDays(comparedDays - 1) : null;
        var scope = enforcer.effectiveScope(grant);
        String regionCode = BusinessService.optional(request.regionCode(), 60);
        String districtCode = BusinessService.optional(request.districtCode(), 60);
        if ((regionCode != null || districtCode != null) && !DistrictKey.valid(regionCode, districtCode)) {
            throw ApiException.badRequest("INVALID_DISTRICT", "지역과 구역을 함께 지정해 주세요.");
        }
        DistrictKey selectedDistrict = regionCode != null ? new DistrictKey(regionCode, districtCode) : null;
        if (selectedDistrict != null && !scope.allows(selectedDistrict)) {
            throw ApiException.forbidden("OUT_OF_SCOPE", "접근할 수 없는 구역입니다.");
        }
        var filter = new AnalysisData.Filter(from, to, regionCode, districtCode, false);
        var rows = database.read(scope, filter, compare ? previousFrom : from, true);
        String selectedClass = BusinessService.optional(request.className(), 60);
        String job = BusinessService.optional(request.employment(), 60);
        Map<String, String> classes = shared.displayCodes("PS02");
        Map<String, String> jobs = shared.displayCodes("PS03");
        Map<String, String> kinds = shared.displayCodes("AT02");
        selectedClassification = kinds.getOrDefault(selectedClassification == null ? "" : selectedClassification, selectedClassification);
        var districts = shared.districts(grant);
        Predicate<DistrictKey> isSelected = district -> scope.covers(district)
                && (selectedDistrict == null || selectedDistrict.equals(district));

        var tally = new LinkedHashMap<DistrictKey, Tally>();
        for (var district : districts) {
            DistrictKey group = key(text(district, "regionCode"), text(district, "districtCode"));
            if (isSelected.test(group)) {
                tally.put(group, new Tally(text(district, "regionName") + " / " + text(district, "districtName")));
            }
        }
        var total = new Tally("조회 합계");
        var rosterByName = new HashMap<Credited, List<String>>();
        for (var member : database.districtMembers(scope, filter, LocalDate.now(BusinessService.SEOUL))) {
            var district = member.district();
            if (!isSelected.test(district)) continue;
            rosterByName.computeIfAbsent(new Credited(district, normalize(member.name())), unused -> new ArrayList<>()).add(member.id());
            if (!dimension(selectedClass, member.className(), classes) || !employment(job, member.jobCode(), jobs)) continue;
            group(tally, district).members.add(member.id());
            total.members.add(member.id());
        }

        var days = new java.util.TreeMap<LocalDate, Time>();
        if (!sparse) from.datesUntil(to.plusDays(1)).forEach(day -> days.put(day, new Time(day.toString())));
        var low = from == null ? LocalDateTime.MIN : from.atStartOfDay();
        var high = to == null ? LocalDateTime.MAX : to.plusDays(1).atStartOfDay();
        var spans = new HashMap<Credited, List<Span>>();
        for (var row : rows.activities()) {
            var district = row.district();
            if (!isSelected.test(district)) continue;
            if (!dimension(selectedClass, row.className(), classes) || !employment(job, row.jobCode(), jobs)) continue;
            String classification = row.classification();
            String member = resolveMember(row.workerId(), row.workerName(), district, rosterByName);
            LocalDate day = row.date();
            Span span = clipped(row, low, high);
            if (sparse && filter.includes(day)) {
                days.computeIfAbsent(day, date -> new Time(date.toString()));
                if (span != null && !span.to().toLocalDate().equals(day) && !span.to().toLocalTime().equals(LocalTime.MIDNIGHT)) {
                    days.computeIfAbsent(span.to().toLocalDate(), date -> new Time(date.toString()));
                }
            }
            if (member != null && (span != null || days.containsKey(day))) {
                var count = group(tally, district);
                if (count.members.contains(member)) {
                    count.mark(member, classification);
                    total.mark(member, classification);
                }
            }
            if (member != null && span != null && STREET.equals(classification)) {
                spans.computeIfAbsent(new Credited(district, member), unused -> new ArrayList<>()).add(span);
            }
        }
        var totalSpans = new HashMap<String, List<Span>>();
        for (var entry : spans.entrySet()) {
            List<Span> merged = merge(entry.getValue());
            entry.setValue(merged);
            group(tally, entry.getKey().district()).addTime(merged, Map.of());
            totalSpans.computeIfAbsent(entry.getKey().member(), ignored -> new ArrayList<>()).addAll(merged);
        }
        totalSpans.values().forEach(workerSpans -> total.addTime(merge(workerSpans), days));

        var classifications = new java.util.TreeSet<String>();
        for (var row : rows.findings()) {
            if (!ages.includes(row.age())) continue;
            var district = row.district();
            if (!isSelected.test(district) || !dimension(selectedClass, row.className(), classes)
                    || !employment(job, row.jobCode(), jobs)) continue;
            var day = row.date();
            if (day == null) {
                continue;
            }
            String classification = row.classification();
            if (classification != null) {
                classifications.add(classification);
            }
            boolean included = selectedClassification == null || (UNCLASSIFIED.equals(selectedClassification)
                    ? classification == null : selectedClassification.equals(classification));
            if (compare && included && !day.isBefore(previousFrom) && !day.isAfter(previousTo)) {
                group(tally, district).previous++;
                total.previous++;
            }
            if (sparse && filter.includes(day)) days.computeIfAbsent(day, date -> new Time(date.toString()));
            if (!days.containsKey(day)) {
                continue;
            }
            var daily = days.get(day);
            LocalTime time = row.time();
            Tally group = group(tally, district);
            if (included) {
                group.findings++;
                total.findings++;
                daily.findings++;
                group.weekdays.get(day.getDayOfWeek().getValue() - 1).findings++;
                total.weekdays.get(day.getDayOfWeek().getValue() - 1).findings++;
                if (time != null) {
                    total.hours.get(time.getHour()).findings++;
                    group.hours.get(time.getHour()).findings++;
                }
            }
            if (STREET.equals(classification)) {
                daily.streetFindings++;
                int weekday = day.getDayOfWeek().getValue() - 1;
                group.weekdays.get(weekday).streetFindings++;
                total.weekdays.get(weekday).streetFindings++;
                if (time != null) {
                    Time hourly = total.hours.get(time.getHour());
                    Time districtHour = group.hours.get(time.getHour());
                    hourly.streetFindings++;
                    districtHour.streetFindings++;
                    String member = resolveMember(row.workerId(), row.workerName(), district, rosterByName);
                    LocalDateTime at = day.atTime(time);
                    if (member != null && district != null && spans.getOrDefault(new Credited(district, member), List.of())
                            .stream().anyMatch(span -> matches(span, at))) {
                        group.matched++;
                        total.matched++;
                        daily.matched++;
                        hourly.matched++;
                        districtHour.matched++;
                        group.weekdays.get(weekday).matched++;
                        total.weekdays.get(weekday).matched++;
                    }
                }
            }
        }
        return new Result(from, to, previousFrom, previousTo, selectedClassification,
                total.row(null, compare), tally.entrySet().stream().map(e -> e.getValue().row(e.getKey(), compare)).toList(),
                days.values().stream().map(Time::row).toList(), total.hours.stream().map(Time::row).toList(),
                tally.values().stream().map(t -> new DistrictHours(t.name, t.hours.stream().map(Time::row).toList(),
                        t.weekdays.stream().map(Time::row).toList())).toList(),
                total.weekdays.stream().map(Time::row).toList(),
                List.copyOf(classifications), districts, performance == null ? null : performance.overview(grant,
                        "regionData", request.from(), request.to(), regionCode, districtCode, selectedClass,
                        selectedClassification, job, null, open, ages.from(), ages.to(), ages.unknown()));
    }

    private static boolean dimension(String selected, String recorded, Map<String, String> codes) {
        if (selected == null) return true;
        boolean empty = recorded == null || recorded.isBlank();
        if (UNCLASSIFIED.equals(selected)) return empty;
        return !empty && (selected.equals(recorded) || codes.getOrDefault(selected, selected).equals(recorded));
    }

    private static boolean employment(String selected, String recorded, Map<String, String> codes) {
        return selected == null || com.smoa.analytics.ReportFilterOptions.employmentCode(codes, selected)
                .equals(com.smoa.analytics.ReportFilterOptions.employmentCode(codes, recorded));
    }

    private static List<Span> merge(List<Span> spans) {
        spans.sort(Comparator.comparing(Span::from).thenComparing(Span::to));
        var merged = new ArrayList<Span>();
        for (var span : spans) {
            if (merged.isEmpty() || span.from().isAfter(merged.getLast().to())) {
                merged.add(span);
            } else if (span.to().isAfter(merged.getLast().to())) {
                merged.set(merged.size() - 1, new Span(merged.getLast().from(), span.to()));
            }
        }
        return merged;
    }

    private static Span clipped(Activity row, LocalDateTime low, LocalDateTime high) {
        LocalTime start = row.start();
        LocalTime end = row.end();
        LocalDate day = row.date();
        if (day == null || start == null || end == null || start.equals(end)) {
            return null;
        }
        LocalDateTime left = day.atTime(start);
        LocalDateTime right = (end.isBefore(start) ? day.plusDays(1) : day).atTime(end);
        left = left.isBefore(low) ? low : left;
        right = right.isAfter(high) ? high : right;
        return left.isBefore(right) ? new Span(left, right) : null;
    }

    private static boolean matches(Span span, LocalDateTime at) {
        if (at.getMinute() == 0) {
            return !at.isBefore(span.from().withMinute(0)) && !at.isAfter(span.to().withMinute(0));
        }
        return !at.isBefore(span.from()) && at.isBefore(span.to());
    }

    private static String resolveMember(String id, String workerName, DistrictKey district, Map<Credited, List<String>> roster) {
        if (id != null && !id.isBlank()) {
            return id;
        }
        String name = workerName == null ? "" : normalize(workerName);
        var names = roster.getOrDefault(new Credited(district, name), List.of());
        if (names.size() == 1) {
            return names.getFirst();
        }
        return name.isEmpty() || names.size() > 1 ? null : "external:" + district + ":" + name;
    }

    private static Tally group(Map<DistrictKey, Tally> groups, DistrictKey key) {
        return groups.computeIfAbsent(key, unused -> new Tally(key == null ? "구역 미입력" : key.districtCode()));
    }

    private static final class Tally {
        private final String name;
        private final Set<String> members = new HashSet<>();
        private final Set<String> street = new HashSet<>();
        private final Set<String> socialing = new HashSet<>();
        private final List<Time> hours = new ArrayList<>(24);
        private final List<Time> weekdays = List.of("월", "화", "수", "목", "금", "토", "일").stream().map(Time::new).toList();
        private long minutes;
        private int matched;
        private int findings;
        private int previous;

        private Tally(String name) {
            this.name = name;
            for (int hour = 0; hour < 24; hour++) {
                hours.add(new Time(String.format(java.util.Locale.ROOT, "%02d시", hour)));
            }
        }

        private void mark(String member, String classification) {
            if (STREET.equals(classification)) {
                street.add(member);
            } else if (SOCIALING.equals(classification)) {
                socialing.add(member);
            }
        }

        private void addTime(List<Span> spans, Map<LocalDate, Time> days) {
            for (Span span : spans) {
                for (LocalDateTime start = span.from(); start.isBefore(span.to());) {
                    LocalDateTime hourEnd = start.withMinute(0).plusHours(1);
                    LocalDateTime end = hourEnd.isAfter(span.to()) ? span.to() : hourEnd;
                    long elapsed = Duration.between(start, end).toMinutes();
                    minutes += elapsed;
                    hours.get(start.getHour()).minutes += elapsed;
                    weekdays.get(start.getDayOfWeek().getValue() - 1).minutes += elapsed;
                    Time day = days.get(start.toLocalDate());
                    if (day != null) {
                        day.minutes += elapsed;
                    }
                    start = end;
                }
            }
        }

        private DistrictRow row(DistrictKey key, boolean compare) {
            var combined = new HashSet<>(street);
            combined.addAll(socialing);
            int both = street.size() + socialing.size() - combined.size();
            return new DistrictRow(key == null ? null : key.regionCode(), key == null ? null : key.districtCode(),
                    name, members.size(), street.size(), socialing.size(), combined.size(), street.size() - both,
                    socialing.size() - both, both, members.size() - combined.size(), minutes, matched, findings, compare ? previous : null,
                    compare ? findings - previous : null);
        }
    }

    private static final class Time {
        private final String label;
        private int findings;
        private int streetFindings;
        private int matched;
        private long minutes;

        private Time(String label) {
            this.label = label;
        }

        private TimeRow row() {
            return new TimeRow(label, findings, streetFindings, matched, minutes);
        }
    }
}
