package com.smoa.analytics;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;

import com.smoa.analytics.PerformanceService.DayWork;
import com.smoa.analytics.PerformanceService.ParticipationChange;
import com.smoa.analytics.PerformanceService.FindingSlot;
import com.smoa.analytics.PerformanceService.Line;
import com.smoa.analytics.PerformanceService.Window;
import com.smoa.callingsheet.PhoneMasker;
import com.smoa.permission.DistrictKey;

/** Combines independently recorded work with stage totals. No individual source rows are returned. */
final class GrowthSignals {
    // Request-local. Capture the anchor first and compare each prior window to it, never to its neighbour.
    private final Map<String,Participation> anchor = new HashMap<>();

    Window combine(Window stages, List<Map<String,Object>> facts, PerformanceService.Filter filter,
            ClassReportScope.Access access, String member, Map<DistrictKey,String> names, Map<String,String> classes) {
        var rows = new LinkedHashMap<String,Line>();
        var groups = new HashMap<String,Measures>();
        var total = new Measures();
        var slots = new LinkedHashMap<Slot,Findings>();
        for (var row : stages.rows()) rows.put(row.selection(),row);
        String start = stages.from().replace("-",""), end = stages.to().replace("-","");
        for (var row : facts) {
            String date = text(row,"dayKey");
            if (date.compareTo(start)<0 || date.compareTo(end)>0) continue;
            String region = text(row,"regionCode"), district = text(row,"districtCode");
            var key = DistrictKey.valid(region,district) ? new DistrictKey(region,district) : null;
            String raw = text(row,"className");
            if (!access.scope().covers(key) || !access.includes(region,raw)) continue;
            if (filter.regionCode()!=null && (!region.equals(filter.regionCode()) || !district.equals(filter.districtCode()))) continue;
            String name = key==null ? "구역 미지정" : names.getOrDefault(key,"구역 미지정"), label = "", id = text(row,"employeeId");
            boolean finding = "FIND".equals(row.get("kind"));
            String selection = ReportFilterOptions.memberKey(region,district,"");
            if ("CLASS".equals(filter.mode())) {
                if (!ReportFilterOptions.visibleClass(raw,classes)) continue;
                selection = ReportFilterOptions.classCode(classes,raw);
                label = selection.isBlank() ? "반 미지정" : classes.getOrDefault(selection,selection);
                if (filter.regionCode()==null) name="조회 구역 전체";
            } else if ("MEMBER".equals(filter.mode())) {
                // Match the stage query's legacy name key only for findings without a roster ID.
                String identity = id.isBlank() ? "" : "id:"+id;
                if (finding && identity.isEmpty() && !text(row,"itemName").isEmpty()) identity="name:"+text(row,"itemName");
                selection = ReportFilterOptions.memberKey(region,district,identity);
                if (member!=null && !member.equals(selection)) continue;
                label = id.isBlank() || text(row,"itemName").isBlank() ? "명부 미연결" : PhoneMasker.maskForDisplay(text(row,"itemName"));
            }
            if (finding) {
                String place = text(row,"place").replaceAll("\\s+", " ");
                place = place.equals("-") || place.isEmpty() ? null : PhoneMasker.maskForDisplay(place);
                int weekday;
                try {
                    weekday = LocalDate.parse(date,DateTimeFormatter.BASIC_ISO_DATE).getDayOfWeek().getValue();
                } catch (java.time.DateTimeException invalidDate) {
                    continue;
                }
                Integer hour = row.get("hourOfDay") instanceof Number n && n.intValue()>=0 && n.intValue()<24 ? n.intValue() : null;
                slots.computeIfAbsent(new Slot(selection,place,weekday,hour), k -> new Findings()).add(id);
                slots.computeIfAbsent(new Slot(null,place,weekday,hour), k -> new Findings()).add(id);
                continue;
            }
            if (!rows.containsKey(selection)) rows.put(selection,new Line(name,label,selection,new LinkedHashMap<>()));
            groups.computeIfAbsent(selection,ignored -> new Measures()).add(row,date,id);
            total.add(row,date,id);
        }
        groups.forEach((key,values)->rows.get(key).values().putAll(values.finish()));
        stages.total().putAll(total.finish());
        var patterns = slots.entrySet().stream().map(e -> e.getValue().finish(e.getKey())).toList();
        var byDay = new ArrayList<DayWork>();
        var changes = new ArrayList<ParticipationChange>();
        boolean first = anchor.isEmpty();
        groups.put(null,total);
        groups.forEach((selection,measures) -> {
            measures.days.forEach((day,work) -> byDay.add(new DayWork(selection,day,work.logged.size(),
                    work.active.size(),work.minutes,work.reports)));
            var state = new Participation(measures.logged,measures.active.keySet());
            if (first) anchor.put(selection,state);
            else if (anchor.containsKey(selection)) {
                var change = anchor.get(selection).compare(selection,state);
                if (change!=null) changes.add(change);
            }
        });
        return new Window(stages.from(),stages.to(),List.copyOf(rows.values()),stages.total(),patterns,byDay,changes);
    }

    private record Participation(Set<String> logged, Set<String> active) {
        ParticipationChange compare(String selection, Participation past) {
            int continued=0,started=0,paused=0,inactive=0;
            for (String id : logged) {
                if (!past.logged.contains(id)) continue;
                if (active.contains(id)) {
                    if (past.active.contains(id)) continued++;
                    else started++;
                } else if (past.active.contains(id)) paused++;
                else inactive++;
            }
            if (continued+started+paused+inactive==0) return null;
            return new ParticipationChange(selection,continued,started,paused,inactive);
        }
    }

    private static final class Daily {
        final Set<String> logged = new HashSet<>(), active = new HashSet<>();
        long minutes;
        int reports;
    }

    private static String text(Map<String,Object> row,String key) { return Objects.toString(row.get(key),"").strip(); }
    private static int number(Map<String,Object> row,String key) {
        return row.get(key) instanceof Number n ? n.intValue() : 0;
    }

    private record Slot(String selection, String place, int weekday, Integer hour) {}
    private static final class Findings {
        long count;
        final Set<String> contributors = new HashSet<>();
        void add(String id) {
            count++;
            if (!id.isBlank()) contributors.add(id);
        }
        FindingSlot finish(Slot slot) {
            return new FindingSlot(slot.selection(),slot.place(),slot.weekday(),slot.hour(),count,contributors.size());
        }
    }

    private record Span(long start,long end,int weekday) {}
    private static final class Measures {
        final Map<Integer,Daily> days = new TreeMap<>();
        final Map<String,Long> metrics = new LinkedHashMap<>();
        final Map<String,Set<String>> active = new HashMap<>();
        final Map<String,List<Span>> times = new HashMap<>();
        final Set<String> logged = new HashSet<>(), proactive = new HashSet<>(), reporters = new HashSet<>(),
                leaders = new HashSet<>(), logDays = new HashSet<>(), timeDays = new HashSet<>();
        void count(String metric) { metrics.merge(metric,1L,Long::sum); }
        void add(Map<String,Object> row,String day,String id) {
            LocalDate date;
            try { date = LocalDate.parse(day,DateTimeFormatter.BASIC_ISO_DATE); }
            catch (java.time.DateTimeException invalidDate) { return; }
            int weekday = date.getDayOfWeek().getValue();
            String outcome = text(row,"outcome");
            switch (text(row,"kind")) {
                case "LOG" -> {
                    outcome=switch (outcome.toUpperCase(Locale.ROOT)) {
                        case "AT1","1","적극적 활동자" -> "1";
                        case "AT2","2","전도비 후원자" -> "2";
                        case "AT3","3","소극적 활동자" -> "3";
                        case "AT4","4","비활동자" -> "4";
                        default -> "";
                    };
                    if (id.isBlank() || outcome.isEmpty()) return;
                    var daily = days.computeIfAbsent(weekday,k -> new Daily());
                    daily.logged.add(id);
                    logged.add(id);
                    logDays.add(day);
                    count("logs");
                    if ("4".equals(outcome)) return;
                    daily.active.add(id);
                    active.computeIfAbsent(id,k -> new HashSet<>()).add(day);
                    if ("1".equals(outcome)) { proactive.add(id); count("proactiveDays"); }
                    if ("2".equals(outcome)) count("supportDays");
                    if ("3".equals(outcome)) count("partialDays");
                }
                case "TIME" -> {
                    count("activities");
                    int duration = number(row,"duration");
                    String time = text(row,"startTime");
                    if (id.isBlank() || duration<=0 || !time.matches("[0-9]{4}")) { count("unknownTimes"); return; }
                    long start = date.toEpochDay()*1440
                            + Integer.parseInt(time.substring(0,2))*60L + Integer.parseInt(time.substring(2));
                    times.computeIfAbsent(id,k -> new ArrayList<>()).add(new Span(start,start+duration,weekday));
                    timeDays.add(id+"/"+day);
                }
                case "LEAD", "JOIN" -> {
                    days.computeIfAbsent(weekday,k -> new Daily()).reports++;
                    count("reports");
                    if (!id.isBlank()) reporters.add(id);
                    if ("LEAD".equals(row.get("kind"))) {
                        count("led");
                        if (!id.isBlank()) leaders.add(id);
                    }
                    if (row.get("found")!=null) {
                        count("reportsWithFindings");
                        metrics.merge("reportedFindings",(long)number(row,"found"),Long::sum);
                    }
                }
                default -> { }
            }
        }
        Map<String,Long> finish() {
            metrics.put("logged",(long)logged.size());
            metrics.put("logDays",(long)logDays.size());
            metrics.put("active",(long)active.size());
            metrics.put("activeDays",active.values().stream().mapToLong(Set::size).sum());
            metrics.put("repeat",active.values().stream().filter(days->days.size()>=2).count());
            metrics.put("proactive",(long)proactive.size());
            metrics.put("reporters",(long)reporters.size());
            metrics.put("leaders",(long)leaders.size());
            metrics.put("timeDays",(long)timeDays.size());
            long minutes=0, largest=0;
            for (var spans : times.values()) {
                spans.sort(Comparator.comparingLong(Span::start));
                long until=Long.MIN_VALUE, sum=0;
                for (var span : spans) {
                    long extra = Math.max(0,span.end()-Math.max(until,span.start()));
                    days.computeIfAbsent(span.weekday(),k -> new Daily()).minutes+=extra;
                    sum+=extra;
                    until=Math.max(until,span.end());
                }
                minutes+=sum;
                largest=Math.max(largest,sum);
            }
            if (!times.isEmpty()) {
                metrics.put("workMinutes",minutes);
                metrics.put("largestMinutes",largest);
                metrics.put("timedPeople",(long)times.size());
            }
            return metrics;
        }
    }
}
