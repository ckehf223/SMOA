package com.smoa.organization;

import static com.smoa.organization.BusinessService.text;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Predicate;

import com.smoa.permission.DistrictKey;

/** Read models for the desktop monthly comparison, daily history and period reports. */
final class RegionalActivityReport {
    private static final LocalDate MIN = LocalDate.of(1000, 1, 1);
    private static final LocalDate MAX = LocalDate.of(9999, 12, 31);

    private RegionalActivityReport() {}

    record Tally(int rosterMembers, int recorded, int active, int inactive, int unrecorded, int rosterRecorded,
            int rosterActive, int outsideRoster, Map<Integer, Integer> counts, Double activeRate,
            Double activeRosterRate, Double coverageRate) {}

    record PeriodText(LocalDate from, LocalDate to, LocalDate previousFrom, LocalDate previousTo, String text) {}

    record Window(LocalDate from, LocalDate to) {
        static Window month(YearMonth month) {
            return new Window(month.atDay(1), month.atEndOfMonth());
        }

        static Window week(LocalDate date, int firstDay) {
            var start = date.minusDays(Math.floorMod(date.getDayOfWeek().getValue() % 7 - firstDay, 7));
            return new Window(start, start.plusDays(6));
        }

        Window previousWeek() {
            return new Window(from.minusDays(7), to.minusDays(7));
        }

        Window bounded() {
            return new Window(from.isBefore(MIN) ? MIN : from, to.isAfter(MAX) ? MAX : to);
        }

        boolean includes(Map<String, Object> record) {
            String date = text(record, "date");
            if (!date.isEmpty()) return date.compareTo(from.toString()) >= 0 && date.compareTo(to.toString()) <= 0;
            String value = text(record, "month");
            if (value.isEmpty()) return false;
            var month = YearMonth.parse(value);
            return !month.atDay(1).isBefore(from) && !month.atEndOfMonth().isAfter(to);
        }
    }

    /**
     * Month/district attribution follows the saved day. Current active roster determines coverage and missing counts.
     * A dated record always outranks an older or legacy month-only record for the same member in that month.
     */
    static void monthly(Map<String, Object> output, YearMonth month, LocalDate date, DistrictKey selected,
            List<Map<String, Object>> records, List<Map<String, Object>> rosters, List<Map<String, Object>> districts) {
        var before = month.minusMonths(1);
        var currentMonth = records.stream().filter(row -> month.toString().equals(text(row, "month"))).toList();
        var previousMonth = records.stream().filter(row -> before.toString().equals(text(row, "month"))).toList();
        var current = latest(currentMonth);
        var previous = latest(previousMonth);
        var chosenDay = date == null ? List.<Map<String, Object>>of() : currentMonth.stream()
                .filter(row -> date.toString().equals(text(row, "date"))).toList();
        var active = roster(rosters, selected);
        var selectedCurrent = visible(current.values(), selected);
        var selectedPrevious = visible(previous.values(), selected);
        output.put("month", month.toString());
        output.put("previousMonth", before.toString());
        output.put("current", tally(selectedCurrent, active));
        output.put("previous", tally(selectedPrevious, active));
        output.put("day", date == null ? null : tally(visible(chosenDay, selected), active));
        output.put("dailyRecords", visible(currentMonth, selected).stream()
                .filter(row -> !text(row, "date").isEmpty()).toList());
        output.put("undatedRecords", visible(currentMonth, selected).stream()
                .filter(row -> text(row, "date").isEmpty()).toList());

        var districtSummaries = new ArrayList<Map<String, Object>>();
        for (var district : districts) {
            DistrictKey key = district(district);
            var members = roster(rosters, key);
            var summary = new LinkedHashMap<>(district);
            summary.put("current", tally(visible(current.values(), key), members));
            summary.put("previous", tally(visible(previous.values(), key), members));
            if (date != null) summary.put("day", tally(visible(chosenDay, key), members));
            districtSummaries.add(summary);
        }
        output.put("districtSummaries", districtSummaries);

        var currentMembers = new LinkedHashMap<String, Map<String, Object>>();
        rosters.forEach(row -> currentMembers.put(text(row, "id"), row));
        var memberIds = new LinkedHashSet<>(currentMembers.keySet());
        memberIds.addAll(current.keySet());
        memberIds.addAll(previous.keySet());
        var changes = new ArrayList<Map<String, Object>>();
        var transfers = new ArrayList<Map<String, Object>>();
        var entered = new ArrayList<Map<String, Object>>();
        var missing = new ArrayList<Map<String, Object>>();
        var monthlyMembers = new ArrayList<Map<String, Object>>();
        for (String id : memberIds) {
            var roster = currentMembers.get(id);
            var from = previous.get(id);
            var to = current.get(id);
            boolean selectionRoster = inDistrict(roster, selected);
            boolean selectionFrom = from != null && inDistrict(from, selected);
            boolean selectionTo = to != null && inDistrict(to, selected);
            if (!selectionRoster && !selectionFrom && !selectionTo) continue;
            String name = roster == null ? text(to == null ? from : to, "memberName") : text(roster, "name");
            var displayed = to != null ? to : roster != null ? roster : from;
            var member = new LinkedHashMap<String, Object>();
            member.put("memberId", id);
            member.put("name", name.isBlank() ? "명부에 없는 구성원" : name);
            for (String key : List.of("regionCode", "districtCode", "regionName", "districtName")) {
                member.put(key, displayed.get(key));
            }
            member.put("inRoster", active.containsKey(id));
            member.put("editable", to == null ? selectionRoster && active.containsKey(id)
                    : selectionTo && Boolean.TRUE.equals(to.get("editable")));
            member.put("currentRecord", to);
            member.put("previousRecord", from);
            monthlyMembers.add(member);

            Integer previousStatus = status(from);
            Integer currentStatus = status(to);
            if (previousStatus == null && currentStatus == null) continue;
            String direction = previousStatus == null ? "entered" : currentStatus == null ? "missing"
                    : Objects.equals(previousStatus, currentStatus) ? "unchanged"
                    : previousStatus == 4 ? "activated" : currentStatus == 4 ? "deactivated" : "changed";
            var transition = new LinkedHashMap<String, Object>();
            transition.put("memberId", id);
            transition.put("name", member.get("name"));
            transition.put("from", previousStatus);
            transition.put("to", currentStatus);
            transition.put("fromDate", from == null ? null : from.get("date"));
            transition.put("toDate", to == null ? null : to.get("date"));
            boolean movedRegion = from != null && to != null && !text(from, "regionCode").equals(text(to, "regionCode"));
            transition.put("fromRegion", from == null ? "" : transitionDistrict(from, movedRegion));
            transition.put("toRegion", to == null ? "" : transitionDistrict(to, movedRegion));
            transition.put("direction", direction);
            switch (direction) {
                case "entered" -> { if (selectionTo) entered.add(transition); }
                case "missing" -> { if (selectionFrom) missing.add(transition); }
                case "activated", "deactivated", "changed" -> { if (selectionTo) changes.add(transition); }
                default -> { }
            }
            if (previousStatus != null && currentStatus != null && (selectionFrom || selectionTo)
                    && !Objects.equals(district(from), district(to))) {
                transfers.add(transition);
            }
        }
        output.put("monthlyMembers", monthlyMembers);
        output.put("changes", changes);
        output.put("transfers", transfers);
        output.put("entered", entered);
        output.put("missing", missing);
    }

    static LinkedHashMap<String, Map<String, Object>> latest(List<Map<String, Object>> records) {
        var byMember = new LinkedHashMap<String, Map<String, Object>>();
        for (var record : records) {
            String id = text(record, "memberId");
            if (!id.isEmpty()) byMember.merge(id, record,
                    (old, next) -> text(next, "date").compareTo(text(old, "date")) > 0 ? next : old);
        }
        return byMember;
    }

    static LinkedHashMap<String, Map<String, Object>> strongest(List<Map<String, Object>> records, Window window,
            Map<String, Map<String, Object>> roster) {
        return reduce(records, record -> roster.containsKey(text(record, "memberId")) && window.includes(record),
                (next, old) -> status(next) < status(old) || Objects.equals(status(next), status(old))
                        && text(next, "date").compareTo(text(old, "date")) > 0);
    }

    private static LinkedHashMap<String, Map<String, Object>> reduce(List<Map<String, Object>> records,
            Predicate<Map<String, Object>> included, java.util.function.BiPredicate<Map<String, Object>, Map<String, Object>> preferred) {
        var latest = new LinkedHashMap<String, Map<String, Object>>();
        for (var record : records) {
            String id = text(record, "memberId");
            if (!id.isEmpty() && status(record) != null && included.test(record)) {
                latest.merge(id, record, (old, next) -> preferred.test(next, old) ? next : old);
            }
        }
        return latest;
    }

    static Integer status(Map<String, Object> row) {
        if (row == null || !(row.get("status") instanceof Number value)) return null;
        int code = value.intValue();
        return code >= 1 && code <= 4 ? code : null;
    }

    static LinkedHashMap<String, Map<String, Object>> roster(List<Map<String, Object>> members, DistrictKey selected) {
        var roster = new LinkedHashMap<String, Map<String, Object>>();
        members.stream().filter(BusinessService::activeMember).filter(row -> inDistrict(row, selected))
                .forEach(row -> roster.put(text(row, "id"), row));
        return roster;
    }

    static Tally tally(List<Map<String, Object>> records, Map<String, Map<String, Object>> roster) {
        var counts = new LinkedHashMap<Integer, Integer>();
        for (int i = 1; i <= 4; i++) counts.put(i, 0);
        int rosterRecorded = 0;
        int rosterActive = 0;
        for (var row : records) {
            Integer status = status(row);
            if (status == null) continue;
            counts.merge(status, 1, Integer::sum);
            if (roster.containsKey(text(row, "memberId"))) {
                rosterRecorded++;
                if (status != 4) rosterActive++;
            }
        }
        int recorded = counts.values().stream().mapToInt(Integer::intValue).sum();
        int inactive = counts.get(4);
        int active = recorded - inactive;
        return new Tally(roster.size(), recorded, active, inactive, roster.size() - rosterRecorded,
                rosterRecorded, rosterActive, recorded - rosterRecorded, Collections.unmodifiableMap(counts),
                percent(active, recorded), percent(rosterActive, roster.size()), percent(rosterRecorded, roster.size()));
    }

    private static Double percent(int value, int total) {
        return total == 0 ? null : 100.0 * value / total;
    }

    static List<Map<String, Object>> visible(Iterable<Map<String, Object>> rows, DistrictKey selected) {
        var result = new ArrayList<Map<String, Object>>();
        rows.forEach(row -> { if (inDistrict(row, selected)) result.add(row); });
        return result;
    }

    private static boolean inDistrict(Map<String, Object> row, DistrictKey selected) {
        return row != null && (selected == null || selected.equals(district(row)));
    }

    static DistrictKey district(Map<String, Object> row) {
        if (row == null) return null;
        String region = text(row, "regionCode");
        String district = text(row, "districtCode");
        return DistrictKey.valid(region, district) ? new DistrictKey(region, district) : null;
    }

    private static String districtName(Map<String, Object> row) {
        return text(row, "districtName").isEmpty() ? "구역 미입력" : text(row, "districtName");
    }

    private static String transitionDistrict(Map<String, Object> row, boolean includeRegion) {
        String region = text(row, "regionName");
        return includeRegion && !region.isEmpty() ? region + " / " + districtName(row) : districtName(row);
    }

    static PeriodText periodText(Window current, Window previous, List<Map<String, Object>> records,
            Map<String, Map<String, Object>> roster, Map<Integer, String> labels, boolean month) {
        var now = strongest(records, current, roster);
        var before = strongest(records, previous, roster);
        var nowTally = tally(List.copyOf(now.values()), roster);
        var priorTally = tally(List.copyOf(before.values()), roster);
        String currentLabel = month ? "이번 달" : "이번 주";
        String previousLabel = month ? "전월" : "전주";
        String title = month ? current.from().getYear() + "년 " + current.from().getMonthValue() + "월"
                : current.from().getYear() == current.to().getYear()
                        ? shortDate(current.from()) + "-" + shortDate(current.to()) : current.from() + " ~ " + current.to();
        var sections = new ArrayList<String>();
        sections.add("[" + title + " 활동자]");
        for (int code = 1; code <= 4; code++) {
            int value = code;
            sections.add(namedSection("(" + code + ") " + labels.get(code) + ": ",
                    matching(roster, now, row -> status(row) == value)));
        }
        if (now.isEmpty() || before.isEmpty()) {
            sections.add((now.isEmpty() ? currentLabel : previousLabel) + " 기록이 없어 " + previousLabel
                    + " 대비 전환을 집계할 수 없습니다.");
        } else {
            var active = matching(roster, now, row -> Objects.equals(status(before.get(text(row, "memberId"))), 4) && status(row) < 4);
            var inactive = matching(roster, now, row -> {
                var prior = status(before.get(text(row, "memberId")));
                return prior != null && prior < 4 && status(row) == 4;
            });
            sections.add(namedSection("●활동자 → 비활동자 ", inactive, true));
            sections.add(namedSection("●비활동자 → 활동자 ", active, true));
            int delta = nowTally.active() - priorTally.active();
            String change = delta == 0 ? "변동이 없습니다."
                    : Math.abs(delta) + "명 " + (delta > 0 ? "증가" : "감소") + "하였습니다.";
            String result = previousLabel + " 대비 활동자는 " + change + " (" + priorTally.active() + "명 → " + nowTally.active() + "명)";
            if (delta != active.size() - inactive.size()) {
                result += "\n전환은 두 기간에 모두 기록이 있는 사람을 기준으로 집계했습니다.";
            }
            sections.add(result);
        }
        if (nowTally.unrecorded() != 0) {
            sections.add(currentLabel + " 미기록 " + nowTally.unrecorded() + "명은 활동 상태 집계에서 제외했습니다.");
        }
        return new PeriodText(current.from(), current.to(), previous.from(), previous.to(), String.join("\n\n", sections));
    }

    private static List<Map<String, Object>> matching(Map<String, Map<String, Object>> roster,
            Map<String, Map<String, Object>> now, Predicate<Map<String, Object>> status) {
        return roster.entrySet().stream().filter(entry -> now.containsKey(entry.getKey()) && status.test(now.get(entry.getKey())))
                .map(Map.Entry::getValue).toList();
    }

    private static String namedSection(String title, List<Map<String, Object>> members) {
        return namedSection(title, members, false);
    }

    private static String namedSection(String title, List<Map<String, Object>> members, boolean parentheses) {
        var names = new LinkedHashMap<DistrictKey, List<String>>();
        var districts = new LinkedHashMap<DistrictKey, String>();
        members.forEach(row -> {
            var key = district(row);
            names.computeIfAbsent(key, ignored -> new ArrayList<>()).add(text(row, "name"));
            districts.putIfAbsent(key, districtName(row));
        });
        var lines = new ArrayList<String>();
        lines.add(title + (parentheses ? "(" + members.size() + "명)" : members.size() + "명"));
        names.forEach((key, value) -> lines.add("-" + districts.get(key) + ": " + String.join(" ", value)));
        return String.join("\n", lines);
    }

    private static String shortDate(LocalDate date) {
        return date.getMonthValue() + "/" + date.getDayOfMonth();
    }
}
