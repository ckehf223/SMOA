package com.smoa.analysis;

import java.text.Collator;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

import com.fasterxml.jackson.annotation.JsonUnwrapped;
import com.smoa.analysis.AnalysisData.Activity;
import com.smoa.analysis.AnalysisData.Filter;
import com.smoa.analysis.AnalysisData.Member;
import com.smoa.analysis.AnalysisData.Rows;
import com.smoa.analysis.FindingAnalysis.Span;
import com.smoa.permission.DistrictKey;
import com.smoa.records.RecordRepository.CodeItem;

final class VenueActivityAnalysis {
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("HH:mm");
    private static final String UNLINKED = "활동 미연결";
    private static final String MULTIPLE = "중복 회차";
    private static final String UNCERTAIN = "회차 구분 불가";

    record Metrics(long minutes, long findings, long matched, long unmatched, int workers, int sessions,
            long matureMinutes, long reached7, Double perHour, Double perTenHours7) {}
    record Quality(long missingPlace, long missingTime, long unknownActivityTime, long unknownActivityPlace,
            long unknownWorker, long conflictMinutes) {}
    record Cell(String place, Integer hour, @JsonUnwrapped Metrics metrics) {}
    record Detail(String place, Integer hour, LocalDate date, String district, String className,
            String session, @JsonUnwrapped Metrics metrics) {}
    record Result(Metrics totals, Quality quality, List<Cell> cells, List<Detail> details) {}

    private record Worker(String kind, String value, DistrictKey district) {}
    private record Team(DistrictKey district, String place, String className) {}
    private record NameAtDistrict(String name, DistrictKey district) {}
    private record SessionSource(String source, LocalDate day, DistrictKey district, String place, String range) {}
    private record Session(int ordinal, Team team, String range, SessionSource source) {}
    private record Event(LocalDateTime at, boolean opened, Session session) {}
    private record Hour(String place, Integer hour) {}
    private record Round(Hour hour, LocalDate day, DistrictKey district, String className, String session) {}
    private record Lookup(Worker worker, Team team, LocalDate day, Integer hour) {}
    private record Segment(Span span, String session) {}

    private static final class Count {
        long minutes;
        long findings;
        long matched;
        long matureMinutes;
        long reached7;
        final Set<Worker> workers = new HashSet<>();
        final Set<SessionSource> sessions = new HashSet<>();

        Metrics value() {
            return new Metrics(minutes, findings, matched, findings - matched, workers.size(), sessions.size(),
                    matureMinutes, reached7, ratio(matched * 60d, minutes), ratio(reached7 * 600d, matureMinutes));
        }
    }

    private static final class Zones {
        final Count total = new Count();
        final Map<Hour, Count> cells = new HashMap<>();
        final Map<Round, Count> details = new HashMap<>();
        long missingPlace;
        long missingTime;
        long unknownActivityTime;
        long unknownActivityPlace;
        long unknownWorker;
        long conflictMinutes;

        List<Count> counts(Team team, LocalDate day, Integer hour, String session) {
            var cell = new Hour(team.place(), hour);
            var detail = new Round(cell, day, team.district(), team.className(), session);
            return List.of(total, cells.computeIfAbsent(cell, key -> new Count()), details.computeIfAbsent(detail, key -> new Count()));
        }
    }

    static final class Labels {
        final Map<String, String> names = new HashMap<>();
        final Map<String, Integer> order = new HashMap<>();
        final boolean classLabel;

        Labels(List<CodeItem> items, boolean classLabel) {
            this.classLabel = classLabel;
            for (var item : items) {
                String label = clean(item.label());
                if (!item.active() || label.isEmpty()) continue;
                names.putIfAbsent(clean(item.value()), label);
                names.putIfAbsent(label, label);
                if (classLabel && label.matches("[0-9]+반")) names.putIfAbsent(label.substring(0, label.length() - 1), label);
                order.putIfAbsent(label, item.sortOrder());
            }
        }

        String label(String value) {
            String raw = clean(value);
            String fallback = classLabel && raw.matches("[0-9]+") ? raw + "반" : raw;
            return names.getOrDefault(raw, fallback);
        }

        Comparator<String> comparator() {
            var collator = Collator.getInstance(Locale.KOREAN);
            return Comparator.<String>comparingInt(label -> order.getOrDefault(label, Integer.MAX_VALUE))
                    .thenComparing(String::isEmpty).thenComparing(collator).thenComparing(Comparator.naturalOrder());
        }
    }

    private VenueActivityAnalysis() {}

    static Result summarize(Rows rows, Filter filter, LocalDate asOf, Integer weekday,
            Map<DistrictKey, String> districts, Map<String, List<CodeItem>> codes, List<Member> members) {
        var locations = new Labels(codes.getOrDefault("ACTIVITY_PLACE", codes.getOrDefault("activityPlace", List.of())), false);
        var classes = new Labels(codes.getOrDefault("PS02", codes.getOrDefault("CLASS_NAME", List.of())), true);
        var zones = new Zones();
        var identities = new HashMap<NameAtDistrict, Set<Worker>>();
        members.forEach(member -> register(identities, member.id(), null, member.name(), member.district()));
        rows.activities().forEach(row -> register(identities, row.workerId(), row.workerCode(), row.workerName(), row.district()));
        rows.findings().forEach(row -> register(identities, row.workerId(), null, row.workerName(), row.district()));

        var events = new HashMap<Worker, List<Event>>();
        int ordinal = 0;
        for (Activity row : rows.activities()) {
            if (!road(row.classification()) || row.date() == null) continue;
            Span span = FindingAnalysis.clipped(row, filter);
            if (span == null) {
                if (included(row.date(), row.district(), filter, weekday)
                        && (row.start() == null || row.end() == null || row.start().equals(row.end()))) zones.unknownActivityTime++;
                continue;
            }
            var team = new Team(row.district(), locations.label(row.place()), classes.label(row.className()));
            var worker = resolve(identities, row.workerId(), row.workerCode(), row.workerName(), row.district());
            boolean visible = included(span.start().toLocalDate(), row.district(), filter, weekday)
                    || included(span.end().minusNanos(1).toLocalDate(), row.district(), filter, weekday);
            if (visible && team.place().isEmpty()) zones.unknownActivityPlace++;
            if (worker == null) {
                if (visible) zones.unknownWorker++;
                continue;
            }
            String range = TIME.format(row.start()) + "–" + TIME.format(row.end());
            String key = FindingAnalysis.clean(row.sessionKey());
            var source = new SessionSource(key, row.date(), row.district(), key == null ? team.place() : "", key == null ? range : "");
            var session = new Session(ordinal++, team, range, source);
            var workerEvents = events.computeIfAbsent(worker, ignored -> new ArrayList<>());
            workerEvents.add(new Event(span.start(), true, session));
            workerEvents.add(new Event(span.end(), false, session));
        }

        var available = new HashMap<Lookup, List<Segment>>();
        events.forEach((worker, list) -> splitWorker(zones, available, worker, list, filter, asOf, weekday));

        for (var finding : rows.findings()) {
            if (!road(finding.classification()) || !included(finding.date(), finding.district(), filter, weekday)) continue;
            var team = new Team(finding.district(), locations.label(finding.place()), classes.label(finding.className()));
            var worker = resolve(identities, finding.workerId(), null, finding.workerName(), finding.district());
            Integer hour = finding.time() == null ? null : finding.time().getHour();
            if (team.place().isEmpty()) zones.missingPlace++;
            if (hour == null) zones.missingTime++;
            String session = hour == null || worker == null ? UNLINKED
                    : sessionAt(available.getOrDefault(new Lookup(worker, team, finding.date(), hour), List.of()),
                            finding.date().atTime(finding.time()));
            for (var count : zones.counts(team, finding.date(), hour, session)) {
                count.findings++;
                if (!UNLINKED.equals(session)) {
                    count.matched++;
                    var deadline = finding.date().plusDays(7);
                    if (!deadline.isAfter(asOf) && finding.manpikDate() != null
                            && !finding.manpikDate().isBefore(finding.date()) && !finding.manpikDate().isAfter(deadline)) count.reached7++;
                }
            }
        }
        var hours = Comparator.comparing(Hour::place, locations.comparator())
                .thenComparing(Hour::hour, Comparator.nullsLast(Comparator.naturalOrder()));
        var districtOrder = new HashMap<DistrictKey, Integer>();
        districts.keySet().forEach(key -> districtOrder.put(key, districtOrder.size()));
        var rounds = Comparator.comparing(Round::hour, hours).thenComparing(Round::day)
                .thenComparingInt(round -> districtOrder.getOrDefault(round.district(), Integer.MAX_VALUE))
                .thenComparing(Round::className, classes.comparator()).thenComparing(Round::session);
        var cells = zones.cells.entrySet().stream().sorted(Map.Entry.comparingByKey(hours))
                .map(entry -> new Cell(entry.getKey().place(), entry.getKey().hour(), entry.getValue().value())).toList();
        var details = zones.details.entrySet().stream().sorted(Map.Entry.comparingByKey(rounds)).map(entry -> {
            var row = entry.getKey();
            String district = row.district() == null ? "구역 미입력" : districts.getOrDefault(row.district(), "구역 미확인");
            return new Detail(row.hour().place(), row.hour().hour(), row.day(), district, row.className(),
                    row.session(), entry.getValue().value());
        }).toList();
        return new Result(zones.total.value(), new Quality(zones.missingPlace, zones.missingTime, zones.unknownActivityTime,
                zones.unknownActivityPlace, zones.unknownWorker, zones.conflictMinutes), cells, details);
    }

    private static void splitWorker(Zones zones, Map<Lookup, List<Segment>> available, Worker worker,
            List<Event> events, Filter filter, LocalDate asOf, Integer weekday) {
        events.sort(Comparator.comparing(Event::at));
        var active = new LinkedHashSet<Session>();
        LocalDateTime last = events.getFirst().at();
        for (var event : events) {
            if (last.isBefore(event.at()) && !active.isEmpty()) {
                var first = active.getFirst();
                boolean consistent = active.stream().allMatch(session -> first.team().equals(session.team()));
                var sources = active.stream().map(Session::source).collect(Collectors.toSet());
                String session = sources.size() == 1 ? first.range() : MULTIPLE;
                for (var start = last; start.isBefore(event.at());) {
                    var hourEnd = start.truncatedTo(ChronoUnit.HOURS).plusHours(1);
                    var end = hourEnd.isBefore(event.at()) ? hourEnd : event.at();
                    var day = start.toLocalDate();
                    long minutes = Duration.between(start, end).toMinutes();
                    if (consistent && included(day, first.team().district(), filter, weekday)) {
                        recordPortion(zones, available, worker, first.team(), session, sources, new Span(start, end), minutes, asOf);
                    } else if (!consistent && active.stream().anyMatch(row -> included(day, row.team().district(), filter, weekday))) {
                        zones.conflictMinutes += minutes;
                    }
                    start = end;
                }
            }
            if (event.opened()) active.add(event.session());
            else active.remove(event.session());
            last = event.at();
        }
    }

    private static void recordPortion(Zones zones, Map<Lookup, List<Segment>> available, Worker worker, Team team,
            String session, Set<SessionSource> sources, Span span, long minutes, LocalDate asOf) {
        LocalDate day = span.start().toLocalDate();
        int hour = span.start().getHour();
        for (var row : zones.counts(team, day, hour, session)) {
            row.minutes += minutes;
            row.workers.add(worker);
            row.sessions.addAll(sources);
            if (!day.plusDays(7).isAfter(asOf)) row.matureMinutes += minutes;
        }
        if (!team.place().isEmpty() && team.district() != null) {
            var lookup = new Lookup(worker, team, day, hour);
            available.computeIfAbsent(lookup, ignored -> new ArrayList<>()).add(new Segment(span, session));
        }
    }

    private static String sessionAt(List<Segment> segments, LocalDateTime at) {
        // 정각 기록은 데스크톱과 같은 시간대 버킷으로 연결하며 분이 있으면 실제 구간을 검사한다.
        var choices = segments.stream().filter(segment -> segment.span().matches(at)).map(Segment::session).distinct().toList();
        return choices.isEmpty() ? UNLINKED : choices.size() == 1 ? choices.getFirst() : UNCERTAIN;
    }

    private static Worker knownWorker(String id, String code) {
        if (FindingAnalysis.clean(id) != null) return new Worker("id", clean(id), null);
        return FindingAnalysis.clean(code) == null ? null : new Worker("code", clean(code), null);
    }

    private static void register(Map<NameAtDistrict, Set<Worker>> identities, String id, String code, String name, DistrictKey district) {
        var worker = knownWorker(id, code);
        var normalized = workerName(name);
        if (worker != null && !normalized.isEmpty() && district != null) {
            identities.computeIfAbsent(new NameAtDistrict(normalized, district), key -> new HashSet<>()).add(worker);
        }
    }

    private static Worker resolve(Map<NameAtDistrict, Set<Worker>> identities, String id, String code, String name, DistrictKey district) {
        var known = knownWorker(id, code);
        if (known != null) return known;
        var normalized = workerName(name);
        if (normalized.isEmpty()) return null;
        var choices = identities.getOrDefault(new NameAtDistrict(normalized, district), Set.of());
        if (choices.size() > 1) return null;
        return choices.isEmpty() ? new Worker("name", normalized, district) : choices.iterator().next();
    }

    private static boolean included(LocalDate day, DistrictKey district, Filter filter, Integer weekday) {
        return filter.includes(day) && (weekday == null || day.getDayOfWeek().getValue() % 7 == weekday)
                && (filter.regionCode() == null || district != null && filter.regionCode().equals(district.regionCode())
                        && filter.districtCode().equals(district.districtCode()));
    }

    private static Double ratio(double numerator, long denominator) {
        return denominator == 0 ? null : numerator / denominator;
    }

    private static boolean road(String classification) {
        return "노방".equals(classification);
    }

    private static String clean(String value) {
        return Objects.toString(FindingAnalysis.clean(value), "");
    }

    private static String workerName(String value) {
        return clean(value).replaceAll("(?U)\\s+", " ").toLowerCase(Locale.ROOT);
    }
}
