package com.smoa.analysis;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import com.smoa.analysis.AnalysisData.Activity;
import com.smoa.analysis.AnalysisData.Filter;
import com.smoa.analysis.AnalysisData.Member;

/** Activity participation counts use current roster identity. Time uses the union of each worker's clipped intervals. */
public final class DashboardActivityMetrics {
    private DashboardActivityMetrics() {}

    public record Totals(long workers, long streetWorkers, long streetSocialWorkers, long streetMinutes,
            long streetUnknownTimeCount, long streetUnassignedTimeCount, long externalWorkers, long inactiveWorkers,
            long unknownActivityCount, long activityCount, Map<String, Long> workersByChannel) {
        public static Totals empty() {
            return new Totals(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, Map.of());
        }
    }

    private record Worker(String kind, String value, String region, String district) {}

    public static Totals summarize(Filter period, List<Member> activeRoster, List<Member> inactiveRoster, List<Activity> records) {
        Map<String, Member> byId = new HashMap<>();
        Map<String, List<Member>> byName = new HashMap<>();
        Set<String> activeIds = new HashSet<>();
        for (var member : activeRoster) {
            addMember(member, byId, byName);
            activeIds.add(member.id());
        }
        for (var member : inactiveRoster) addMember(member, byId, byName);

        Set<Worker> workers = new HashSet<>(), streetSocial = new HashSet<>(), external = new HashSet<>(), inactive = new HashSet<>();
        Map<String, Set<Worker>> workersByChannel = new LinkedHashMap<>();
        Map<Worker, List<FindingAnalysis.Span>> spans = new HashMap<>();
        long attempts = 0, unknown = 0, unknownStreet = 0, unassignedStreet = 0;
        for (var row : records) {
            var span = row.date() == null ? null : FindingAnalysis.clipped(row, period);
            if (span == null && !period.includes(row.date())) continue;
            attempts++;
            String name = normalizedName(row.workerName());
            Member member = firstMatch(row, name, byId, byName);
            Worker worker = identity(row, member, name);
            String channel = FindingAnalysis.clean(row.classification());
            if (channel == null) channel = "미입력";
            boolean street = "노방".equals(channel);

            if (worker == null) unknown++;
            else if (member == null) external.add(worker);
            else if (!activeIds.contains(member.id())) inactive.add(worker);
            else {
                workers.add(worker);
                workersByChannel.computeIfAbsent(channel, ignored -> new HashSet<>()).add(worker);
                if (street || "소셜링".equals(channel)) streetSocial.add(worker);
            }

            if (street) {
                if (span == null) unknownStreet++;
                else if (worker == null) unassignedStreet++;
                else spans.computeIfAbsent(worker, ignored -> new ArrayList<>()).add(span);
            }
        }
        long streetMinutes = spans.values().stream().flatMap(parts -> FindingAnalysis.mergeSpans(parts).stream())
                .mapToLong(FindingAnalysis.Span::minutes).sum();
        Map<String, Long> channelCounts = new LinkedHashMap<>();
        workersByChannel.forEach((channel, values) -> channelCounts.put(channel, (long) values.size()));
        return new Totals(workers.size(), channelCounts.getOrDefault("노방", 0L), streetSocial.size(), streetMinutes,
                unknownStreet, unassignedStreet, external.size(), inactive.size(), unknown, attempts, Map.copyOf(channelCounts));
    }

    private static void addMember(Member member, Map<String, Member> byId, Map<String, List<Member>> byName) {
        if (byId.putIfAbsent(member.id(), member) != null) return;
        String name = normalizedName(member.name());
        if (name != null) byName.computeIfAbsent(name, ignored -> new ArrayList<>()).add(member);
    }

    private static Member firstMatch(Activity activity, String name, Map<String, Member> byId, Map<String, List<Member>> byName) {
        String id = FindingAnalysis.clean(activity.workerId());
        if (id != null) return byId.get(id);
        if (name == null) return null;
        var candidates = byName.getOrDefault(name, List.of());
        var local = candidates.stream().filter(member -> java.util.Objects.equals(member.district(), activity.district())).toList();
        if (local.size() == 1) return local.getFirst();
        return candidates.size() == 1 ? candidates.getFirst() : null;
    }

    private static Worker identity(Activity activity, Member member, String name) {
        if (member != null) return new Worker("member", member.id(), null, null);
        String id = FindingAnalysis.clean(activity.workerId());
        if (id != null) return new Worker("id", id, null, null);
        return name == null ? null : new Worker("name", name, activity.regionCode(), activity.districtCode());
    }

    private static String normalizedName(String value) {
        String name = FindingAnalysis.clean(value);
        return name == null ? null : name.replaceAll("(?U)\\s+", "").toLowerCase(Locale.ROOT);
    }
}
