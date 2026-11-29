package com.smoa.analysis;

import java.text.Collator;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import com.smoa.analysis.AnalysisData.*;
import com.smoa.analysis.FindingAnalysis.Span;
import com.smoa.permission.DistrictKey;

final class FindingVenueScores {
    record Score(int rank, String name, String jobCode, String place, int sessions, int findings, double perSession) {}
    record Scores(List<Score> rows, int assigned, int outsideJob, int ambiguous, int unmatched, int unclearSessions, int untimedLeaders) {}
    private record Person(String type, String value, DistrictKey district) {}
    private record Name(DistrictKey district, String name) {}
    private record Slot(String source, DistrictKey district, String place, Span span) {}
    private record Entry(Activity row, Person person, Span span, boolean manager, String place) {}
    private record Workday(DistrictKey district, Person person, LocalDate day) {}
    private record Credit(Group group, Span span) {}
    private record Location(DistrictKey district, String place) {}
    private record Detail(Person leader, String place) {}
    private static final class Group {
        final List<Entry> members = new ArrayList<>(), leaders = new ArrayList<>();
        Detail score;
    }
    private static final class Count { String name, job; int sessions, found; }
    private FindingVenueScores() {}

    static Scores summarize(Filter filter, Rows rows, List<Member> roster, String jobFilter, Map<String, String> jobAliases,
            VenueActivityAnalysis.Labels places) {
        var names = new HashMap<Name, Set<String>>();
        var jobs = new HashMap<String, String>();
        for (var m : roster) {
            remember(names, m.district(), m.name(), m.id());
            if (m.jobCode() != null) jobs.put(m.id(), m.jobCode());
        }
        for (var a : rows.activities()) remember(names, a.district(), a.workerName(), a.workerId());
        var groups = new LinkedHashMap<Slot, Group>();
        var legacy = new ArrayList<Entry>();
        int untimed = 0;
        for (var a : rows.activities()) {
            boolean leader = FindingAnalysis.isManager(a);
            boolean selected = includes(filter, a.district());
            Span span = FindingAnalysis.clipped(a, filter);
            if (span == null && !(filter.includes(a.date()) && (a.start() == null || a.end() == null || a.start().equals(a.end())))) continue;
            if (span == null && leader && selected) untimed++;
            var person = person(names, a.district(), a.workerId(), a.workerCode(), a.workerName());
            var entry = new Entry(a, person, span, leader, places.label(a.place()));
            String session = FindingAnalysis.clean(a.sessionKey());
            if (session == null) {
                if (selected && span != null && person != null && a.district() != null && !entry.place().isEmpty()) legacy.add(entry);
                if (!leader || !selected || span == null) continue;
            }
            var key = session == null ? new Slot(null, a.district(), entry.place(), span) : new Slot(session, null, "", null);
            var group = groups.computeIfAbsent(key, k -> new Group());
            if (span != null) group.members.add(entry);
            if (leader) group.leaders.add(entry);
        }
        var credits = new HashMap<Workday, List<Credit>>();
        var legacyLeaders = new HashMap<Location, List<Credit>>();
        var counts = new LinkedHashMap<Detail, Count>();
        int unclear = 0;
        for (var entry : groups.entrySet()) {
            var group = entry.getValue();
            var local = group.members.stream().filter(m -> includes(filter, m.row().district())).toList();
            if (local.isEmpty()) continue;
            var leads = group.leaders.stream().filter(e -> e.span() != null).toList();
            boolean clear = !leads.isEmpty() && group.leaders.stream().map(Entry::person).distinct().count() == 1
                    && leads.getFirst().person() != null && group.leaders.stream().map(Entry::place).distinct().count() == 1
                    && !leads.getFirst().place().isEmpty();
            boolean explicit = entry.getKey().source() != null, documented = false;
            for (var m : local) {
                if (explicit && clear) {
                    for (var lead : leads) {
                        var overlap = overlap(m.span(), lead.span());
                        if (overlap != null) {
                            documented = true;
                            credit(credits, m, overlap, group);
                        }
                    }
                } else if (explicit) credit(credits, m, m.span(), group);
                else legacyLeaders.computeIfAbsent(new Location(m.row().district(), m.place()), k -> new ArrayList<>())
                            .add(new Credit(group, m.span()));
            }
            if (explicit && clear && !documented) continue;
            if (clear) {
                var lead = leads.getFirst();
                group.score = new Detail(lead.person(), lead.place());
                var count = counts.computeIfAbsent(group.score, k -> new Count());
                count.name = lead.row().workerName() == null ? "이름 미입력" : lead.row().workerName();
                count.job = FindingAnalysis.job(lead.row(), jobs, jobAliases);
                count.sessions++;
            } else unclear++;
        }
        for (var m : legacy) for (var lead : legacyLeaders.getOrDefault(new Location(m.row().district(), m.place()), List.of())) {
            var overlap = overlap(m.span(), lead.span());
            if (overlap != null) credit(credits, m, overlap, lead.group());
        }
        int ambiguous = 0, unmatched = 0, assigned = 0;
        for (var f : rows.findings()) {
            if (!filter.includes(f.date()) || !includes(filter, f.district())) continue;
            var id = person(names, f.district(), f.workerId(), null, f.workerName());
            if (id == null || f.time() == null || f.district() == null) { unmatched++; continue; }
            var at = f.date().atTime(f.time());
            var candidates = credits.getOrDefault(new Workday(f.district(), id, f.date()), List.of()).stream()
                    .filter(c -> c.span().matches(at)).map(Credit::group).distinct().toList();
            if (candidates.size() > 1) { ambiguous++; continue; }
            if (candidates.isEmpty() || candidates.getFirst().score == null) { unmatched++; continue; }
            counts.get(candidates.getFirst().score).found++;
            assigned++;
        }
        var collator = Collator.getInstance(Locale.KOREAN);
        var ranked = counts.entrySet().stream().filter(e -> jobFilter == null || jobFilter.equals(e.getValue().job))
                .sorted(Comparator.<Map.Entry<Detail, Count>>comparingInt(e -> e.getValue().found).reversed()
                        .thenComparing(e -> e.getValue().name, collator).thenComparing(e -> e.getKey().place(), collator)).toList();
        List<Score> scores = new ArrayList<>();
        int rank = 0, last = -1, shown = 0;
        for (var node : ranked) {
            var c = node.getValue();
            if (c.found != last) rank++;
            last = c.found; shown += c.found;
            scores.add(new Score(rank, c.name, c.job, node.getKey().place(), c.sessions, c.found, (double)c.found / c.sessions));
        }
        return new Scores(scores, shown, assigned - shown, ambiguous, unmatched, unclear, untimed);
    }

    static boolean includes(Filter filter, DistrictKey district) {
        return filter.regionCode() == null || district != null && district.regionCode().equals(filter.regionCode())
                && district.districtCode().equals(filter.districtCode());
    }

    private static void remember(Map<Name, Set<String>> names, DistrictKey district, String name, String id) {
        if (FindingAnalysis.clean(name) != null && FindingAnalysis.clean(id) != null)
            names.computeIfAbsent(new Name(district, FindingAnalysis.clean(name)), k -> new HashSet<>()).add(id);
    }

    private static Person person(Map<Name, Set<String>> names, DistrictKey district, String id, String code, String rawName) {
        if (FindingAnalysis.clean(id) != null) return new Person("id", id, null);
        if (FindingAnalysis.clean(code) != null) return new Person("code", code, null);
        var name = FindingAnalysis.clean(rawName);
        if (name == null) return null;
        var known = names.getOrDefault(new Name(district, name), Set.of());
        if (known.size() > 1) return null;
        return known.isEmpty() ? new Person("name", name, district) : new Person("id", known.iterator().next(), null);
    }

    private static Span overlap(Span a, Span b) {
        LocalDateTime start = a.start().isAfter(b.start()) ? a.start() : b.start();
        LocalDateTime end = a.end().isBefore(b.end()) ? a.end() : b.end();
        return start.isBefore(end) ? new Span(start, end) : null;
    }

    private static void credit(Map<Workday, List<Credit>> index, Entry member, Span span, Group group) {
        if (member.person() == null || member.row().district() == null) return;
        for (var day = span.start().toLocalDate(); !day.isAfter(span.end().toLocalDate()); day = day.plusDays(1))
            index.computeIfAbsent(new Workday(member.row().district(), member.person(), day), k -> new ArrayList<>()).add(new Credit(group, span));
    }
}
