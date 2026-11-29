package com.smoa.analysis;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.smoa.analysis.AnalysisData.Filter;
import com.smoa.analysis.AnalysisData.Member;
import com.smoa.analysis.AnalysisData.Rows;
import com.smoa.permission.DistrictKey;
import com.smoa.records.RecordRepository.CodeItem;

final class DiagnosticStaffing {
    static final List<String> ROLES = List.of("전일자", "반일자", "직장인", "기타", "미입력");
    record Staffing(String label, long roster, Map<String, Long> roles, long participants,
            Map<String, Long> participantRoles, long minutes, long matched, long findings,
            long completed, long reached, long observing) {}
    record Association(String role, int samples, long districts, Double rho, String reason) {}
    record Summary(List<Staffing> classes, List<Association> associations) {}
    private record Team(DistrictKey district, String label) {}
    private static final class Group {
        Map<String, Long> roles = new LinkedHashMap<>(), participants = new LinkedHashMap<>();
        Set<String> seen = new HashSet<>();
        long roster, minutes, matched, findings, completed, reached, observing;
        boolean observed;
        Staffing toRow(String label) {
            return new Staffing(label.isEmpty() ? "반 미입력" : label, roster, roles, seen.size(), participants,
                    minutes, matched, findings, completed, reached, observing);
        }
    }

    private DiagnosticStaffing() {}

    static Summary summarize(Rows rows, List<Member> members, Filter filter, LocalDate today,
            VenueActivityAnalysis.Result venues, Map<String, List<CodeItem>> codes) {
        var classes = new VenueActivityAnalysis.Labels(codes.getOrDefault("PS02", codes.getOrDefault("CLASS_NAME", List.of())), true);
        var jobs = new VenueActivityAnalysis.Labels(codes.getOrDefault("PS03", codes.getOrDefault("EMPLOYMENT", List.of())), false);
        Map<String, Group> groups = new HashMap<>();
        Map<Team, Group> teams = new HashMap<>();
        Map<String, Member> roster = new HashMap<>();
        for (Member m : members) {
            if (filter.regionCode() != null && !new DistrictKey(filter.regionCode(), filter.districtCode()).equals(m.district())) continue;
            String label = classes.label(m.className());
            if (zeroClass(label)) continue;
            roster.put(m.id(), m);
            for (Group group : List.of(groups.computeIfAbsent(label, k -> new Group()),
                    teams.computeIfAbsent(new Team(m.district(), label), k -> new Group()))) {
                group.roster++;
                group.roles.merge(roleOf(jobs.label(m.jobCode())), 1L, Long::sum);
            }
        }
        for (var activity : rows.activities()) {
            if (!filter.includes(activity.date()) && FindingAnalysis.clipped(activity, filter) == null) continue;
            String label = classes.label(activity.className());
            if (zeroClass(label)) continue;
            teams.computeIfAbsent(new Team(activity.district(), label), k -> new Group()).observed = true;
            if (!"노방".equals(activity.classification())) continue;
            var member = roster.get(activity.workerId());
            var group = groups.computeIfAbsent(label, k -> new Group());
            if (member != null && label.equals(classes.label(member.className())) && group.seen.add(member.id()))
                group.participants.merge(roleOf(jobs.label(member.jobCode())), 1L, Long::sum);
        }
        for (var row : venues.details()) {
            String label = row.className();
            if (zeroClass(label)) continue;
            var group = groups.computeIfAbsent(label, k -> new Group());
            group.minutes += row.metrics().minutes();
            group.matched += row.metrics().matched();
        }
        for (var finding : rows.findings()) {
            if (!filter.includes(finding.date())) continue;
            String label = classes.label(finding.className());
            if (zeroClass(label)) continue;
            var group = groups.computeIfAbsent(label, k -> new Group());
            var team = teams.computeIfAbsent(new Team(finding.district(), label), k -> new Group());
            team.observed = true;
            team.findings++;
            group.findings++;
            var deadline = finding.date().plusDays(7);
            if (deadline.isAfter(today)) group.observing++;
            else {
                group.completed++;
                var finish = finding.manpikDate();
                if (finish != null && !finish.isBefore(finding.date()) && !finish.isAfter(deadline)) group.reached++;
            }
        }
        var samples = teams.entrySet().stream().filter(e -> e.getKey().district() != null && !e.getKey().label().isBlank()
                && e.getValue().observed && e.getValue().roster > 0 && !e.getValue().roles.containsKey("미입력")).toList();
        long districts = samples.stream().map(e -> e.getKey().district()).distinct().count();
        var associations = List.of("전일자", "반일자").stream().map(role -> {
            Double rho = samples.size() < 5 || districts < 2 ? null : correlation(
                    samples.stream().map(e -> e.getValue().roles.getOrDefault(role, 0L)).toList(),
                    samples.stream().map(e -> e.getValue().findings).toList());
            String reason = rho != null ? null : samples.size() < 5 || districts < 2
                    ? "직업구분이 모두 입력되고 실적 또는 활동이 있는 반이 2개 구역에 걸쳐 5개 이상 필요합니다."
                    : "인원 또는 실적의 순위가 모두 같아 계산할 수 없습니다.";
            return new Association(role, samples.size(), districts, rho, reason);
        }).toList();
        return new Summary(groups.entrySet().stream().sorted(Map.Entry.comparingByKey(classes.comparator()))
                .map(e -> e.getValue().toRow(e.getKey())).toList(), associations);
    }

    private static String roleOf(String value) {
        value = value.replace(" ", "");
        return value.isEmpty() ? "미입력" : ROLES.contains(value) ? value : "기타";
    }

    private static boolean zeroClass(String label) { return "0".equals(label) || "0반".equals(label); }

    static Double correlation(List<Long> x, List<Long> y) {
        double[] a = ranks(x), b = ranks(y);
        double center = (x.size() - 1) / 2.0, xx = 0, yy = 0, xy = 0;
        for (int i = 0; i < a.length; i++) {
            double dx = a[i] - center, dy = b[i] - center;
            xx += dx * dx; yy += dy * dy; xy += dx * dy;
        }
        return xx == 0 || yy == 0 ? null : xy / Math.sqrt(xx * yy);
    }

    private static double[] ranks(List<Long> values) {
        var indices = new ArrayList<Integer>();
        for (int i = 0; i < values.size(); i++) indices.add(i);
        indices.sort(Comparator.comparingLong(values::get));
        var result = new double[values.size()];
        for (int start = 0; start < indices.size();) {
            int end = start + 1;
            while (end < indices.size() && values.get(indices.get(end)).equals(values.get(indices.get(start)))) end++;
            for (int i = start; i < end; i++) result[indices.get(i)] = (start + end - 1) / 2.0;
            start = end;
        }
        return result;
    }
}
