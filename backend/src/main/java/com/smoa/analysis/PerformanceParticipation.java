package com.smoa.analysis;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import com.smoa.access.AccessGrant;
import com.smoa.analytics.PerformanceService.Filter;
import com.smoa.analytics.ReportFilterOptions;
import com.smoa.analytics.ClassReportScope;
import com.smoa.callingsheet.PhoneMasker;
import com.smoa.organization.BusinessService;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.ReferenceRepository;

@Service
@Profile({"local", "prod"})
public class PerformanceParticipation {
    public record Interval(String name, String district, LocalDate date, String start, String end, Long minutes) {}
    public record Engagement(String className, int roster, int active, int proactive, int street, int social) {}
    public record Goal(String className, String stage, long actual, long target) {}
    public record Summary(@com.fasterxml.jackson.annotation.JsonIgnore List<Map<String, Object>> counts, @com.fasterxml.jackson.annotation.JsonIgnore List<Interval> allIntervals, List<Engagement> engagement, List<Goal> goals) {
        @com.fasterxml.jackson.annotation.JsonProperty("intervals")
        public List<Interval> preview() { return allIntervals.subList(0, Math.min(500, allIntervals.size())); }
        @com.fasterxml.jackson.annotation.JsonProperty("intervalCount")
        public int intervalCount() { return allIntervals.size(); }
        public static Summary empty() { return new Summary(List.of(), List.of(), List.of(), List.of()); }
    }

    private record Worker(DistrictKey district, String key) {}
    private record SegmentGroup(Worker worker, String group) {}
    private static final class Tally {
        String name;
        long attempts;
        long minutes;
        long matched;
    }
    private static final class ClassActivity {
        int roster;
        int active;
        int proactive;
        Set<String> street = new HashSet<>();
        Set<String> social = new HashSet<>();
    }

    private final DatabaseAnalysis database;
    private final BusinessService business;
    private final ReferenceRepository reference;

    public PerformanceParticipation(DatabaseAnalysis database, BusinessService business, ReferenceRepository reference) {
        this.database = database;
        this.business = business;
        this.reference = reference;
    }

    public Summary read(AccessGrant grant, DataScope scope, Filter request, String member, Map<DistrictKey, String> names) {
        var filter = new AnalysisData.Filter(request.from() == null ? null : LocalDate.parse(request.from()),
                request.to() == null ? null : LocalDate.parse(request.to()), request.regionCode(), request.districtCode(), false);
        var data = database.read(scope, filter, filter.from(), true);
        var ages = new com.smoa.analytics.TargetAgeFilter(request.ageFrom(), request.ageTo(), request.ageUnknown());
        var roster = database.districtMembers(scope, filter, filter.to() == null ? LocalDate.now(ZoneId.of("Asia/Seoul")) : filter.to());
        var classes = reference.displayCodes("PS02");
        var jobs = reference.displayCodes("PS03");
        var kinds = reference.displayCodes("AT02");
        boolean byClass = request.mode().equals("CLASS");
        var tally = new LinkedHashMap<SegmentGroup, Tally>();
        var groups = new LinkedHashMap<String, ClassActivity>();
        var employees = new HashMap<Worker, String>();
        for (var row : roster) {
            if (!classVisible(request, scope, row.district(), row.className())) continue;
            if (!dimension(request.className(), row.className(), classes) || !job(request.employment(), row.jobCode(), jobs)) continue;
            Worker worker = worker(row.district(), row.id(), row.name());
            if (!selected(worker, member)) continue;
            String cls = code(row.className(), classes);
            if (byClass && !ReportFilterOptions.visibleClass(cls, classes)) continue;
            employees.put(worker, cls);
            groups.computeIfAbsent(cls, ignored -> new ClassActivity()).roster++;
            tally.computeIfAbsent(new SegmentGroup(worker, byClass ? cls : worker.key()), ignored -> new Tally()).name = row.name();
        }

        var spans = new HashMap<SegmentGroup, List<FindingAnalysis.Span>>();
        var intervals = new ArrayList<Interval>();
        for (var row : data.activities()) {
            if (!classVisible(request, scope, row.district(), row.className())) continue;
            if (row.date() == null || !dimension(request.className(), row.className(), classes)
                    || !job(request.employment(), row.jobCode(), jobs)) continue;
            var span = FindingAnalysis.clipped(row, filter);
            if (span == null && !filter.includes(row.date())) continue;
            Worker worker = worker(row.district(), row.workerId(), row.workerName());
            if (!selected(worker, member)) continue;
            String cls = code(row.className(), classes);
            if (byClass && !ReportFilterOptions.visibleClass(cls, classes)) continue;
            String kind = Objects.toString(row.classification(), "");
            if (byClass && cls.equals(employees.get(worker))) {
                var group = groups.get(cls);
                if (kind.equals("노방")) group.street.add(worker.key());
                if (kind.equals("소셜링")) group.social.add(worker.key());
            }
            if (!dimension(request.classification(), kind, kinds)) continue;
            var key = new SegmentGroup(worker, byClass ? cls : worker.key());
            var count = tally.computeIfAbsent(key, ignored -> new Tally());
            count.name = row.workerName();
            count.attempts++;
            if (!kind.equals("노방")) continue;
            intervals.add(new Interval(PhoneMasker.maskForDisplay(Objects.toString(row.workerName(), "이름 미입력")),
                    row.district() == null ? "구역 미지정" : names.getOrDefault(row.district(), "구역 미지정"), row.date(), Objects.toString(row.start(), ""),
                    Objects.toString(row.end(), ""), row.start() == null || row.end() == null || row.start().equals(row.end()) ? null
                    : (long) Math.floorMod(row.end().toSecondOfDay() - row.start().toSecondOfDay(), 86400) / 60));
            if (span != null && !worker.key().isEmpty()) spans.computeIfAbsent(key, ignored -> new ArrayList<>()).add(span);
        }
        for (var entry : spans.entrySet()) {
            var merged = FindingAnalysis.mergeSpans(entry.getValue());
            entry.setValue(merged);
            tally.get(entry.getKey()).minutes = merged.stream().mapToLong(FindingAnalysis.Span::minutes).sum();
        }
        for (var row : data.findings()) {
            if (!ages.includes(row.age())) continue;
            if (!classVisible(request, scope, row.district(), row.className())) continue;
            if (row.district() == null || !filter.includes(row.date()) || row.time() == null || !"노방".equals(row.classification())
                    || !dimension(request.classification(), row.classification(), kinds)
                    || !dimension(request.className(), row.className(), classes) || !job(request.employment(), row.jobCode(), jobs)) continue;
            Worker worker = worker(row.district(), row.workerId(), row.workerName());
            String cls = code(row.className(), classes);
            var key = new SegmentGroup(worker, byClass ? cls : worker.key());
            LocalDateTime at = row.date().atTime(row.time());
            if (spans.getOrDefault(key, List.of()).stream().anyMatch(span -> span.matches(at))) tally.get(key).matched++;
        }
        var values = new ArrayList<Map<String, Object>>();
        tally.forEach((key, count) -> {
            var row = new HashMap<String, Object>();
            DistrictKey district = key.worker().district();
            if (district != null) { row.put("regionCode", district.regionCode()); row.put("districtCode", district.districtCode()); }
            row.put("groupKey", key.group()); row.put("itemName", count.name); row.put("activities", count.attempts);
            row.put("minutes", count.minutes); row.put("matched", count.matched);
            values.add(row);
        });
        List<Goal> goals = List.of();
        if (byClass) {
            var conditions = new BusinessService.Filters(request.regionCode(), request.districtCode(), request.from(), request.to(),
                    null, null, "all", null, null, null, null, null, null, null);
            var readGrant = request.classScope() == null ? grant : new ClassReportScope.Access(scope, request.classScope()).readGrant(grant);
            markStatuses(business.regionalActivity(readGrant, conditions), employees, groups);
            if (request.from() != null && request.to() != null) goals = goals(request.classScope() == null
                    ? business.goals(readGrant, conditions) : business.classReportGoals(readGrant, conditions, request.classScope()), request, classes);
        }
        var engagement = groups.entrySet().stream().map(e -> {
            var v = e.getValue();
            return new Engagement(classes.getOrDefault(e.getKey(), e.getKey().isEmpty() ? "반 미입력" : e.getKey()),
                    v.roster, v.active, v.proactive, v.street.size(), v.social.size());
        }).toList();
        engagement = engagement.stream().sorted(java.util.Comparator.comparingInt((Engagement item) ->
                ReferenceRepository.displayPosition(List.copyOf(classes.values()), item.className())).thenComparing(Engagement::className)).toList();
        intervals.sort(java.util.Comparator.comparing(Interval::date).thenComparing(Interval::start).thenComparing(Interval::name));
        return new Summary(values, intervals, byClass ? engagement : List.of(), goals);
    }

    private static boolean classVisible(Filter request, DataScope scope, DistrictKey district, String className) {
        return request.classScope() == null || scope.covers(district)
                && ClassReportScope.allows(request.classScope(), district == null ? null : district.regionCode(), className);
    }

    private static void markStatuses(Map<String, Object> data, Map<Worker, String> employees, Map<String, ClassActivity> groups) {
        var status = new HashMap<String, Integer>();
        for (var value : (List<?>) data.get("items")) {
            if (value instanceof Map<?, ?> row && row.get("status") instanceof Number rank && rank.intValue() >= 1) {
                status.merge("id:" + row.get("memberId"), rank.intValue(), Math::min);
            }
        }
        employees.forEach((worker, cls) -> {
            int rank = status.getOrDefault(worker.key(), 4);
            if (rank <= 3) groups.get(cls).active++;
            if (rank == 1) groups.get(cls).proactive++;
        });
    }

    private static List<Goal> goals(Map<String, Object> data, Filter filter, Map<String, String> classes) {
        record Key(String cls, String stage) {}
        record Target(boolean whole, long actual, long target) {}
        var grouped = new LinkedHashMap<Key, List<Target>>();
        for (var value : (List<?>) data.get("items")) {
            if (!(value instanceof Map<?, ?> row) || !"BAN".equals(row.get("goalType"))
                    || !filter.from().equals(Objects.toString(row.get("from"))) || !filter.to().equals(Objects.toString(row.get("to")))) continue;
            String cls = Objects.toString(row.get("className"), "");
            String region = Objects.toString(row.get("regionCode"), null);
            boolean wholeClass = region == null && row.get("districtCode") == null;
            if (!(wholeClass ? ClassReportScope.allowsWholeClass(filter.classScope(), cls)
                    : ClassReportScope.allows(filter.classScope(), region, cls))) continue;
            if (!dimension(filter.className(), cls, classes) || !ReportFilterOptions.visibleClass(cls, classes)) continue;
            grouped.computeIfAbsent(new Key(classes.getOrDefault(cls, cls), Objects.toString(row.get("stageName"))), ignored -> new ArrayList<>())
                    .add(new Target(row.get("districtCode") == null, ((Number) row.get("actual")).longValue(), ((Number) row.get("target")).longValue()));
        }
        return grouped.entrySet().stream().map(e -> {
            var whole = e.getValue().stream().filter(Target::whole).toList();
            var rows = whole.isEmpty() ? e.getValue() : whole;
            return new Goal(e.getKey().cls(), e.getKey().stage(), rows.stream().mapToLong(Target::actual).sum(), rows.stream().mapToLong(Target::target).sum());
        }).toList();
    }

    private static Worker worker(DistrictKey district, String id, String name) {
        return new Worker(district, id != null && !id.isBlank() ? "id:" + id : name == null || name.isBlank() ? "" : "name:" + name.strip());
    }

    private static boolean selected(Worker worker, String selection) {
        var district = worker.district();
        return selection == null || selection.equals(ReportFilterOptions.memberKey(district == null ? "" : district.regionCode(),
                district == null ? "" : district.districtCode(), worker.key()));
    }

    private static String code(String raw, Map<String, String> codes) {
        String value = Objects.toString(raw, "").strip();
        if (value.isEmpty() || codes.containsKey(value)) return value;
        return codes.entrySet().stream().filter(e -> e.getValue().equals(value)).map(Map.Entry::getKey).findFirst().orElse(value);
    }

    private static boolean dimension(String selected, String recorded, Map<String, String> codes) {
        if (selected == null) return true;
        if (selected.equals("__unclassified__")) return recorded == null || recorded.isBlank();
        return code(selected, codes).equals(code(recorded, codes));
    }

    private static boolean job(String selected, String recorded, Map<String, String> codes) {
        return selected == null || com.smoa.analytics.ReportFilterOptions.employmentCode(codes, selected)
                .equals(com.smoa.analytics.ReportFilterOptions.employmentCode(codes, recorded));
    }
}
