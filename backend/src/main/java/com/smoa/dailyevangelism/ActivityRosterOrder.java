package com.smoa.dailyevangelism;

import java.text.Collator;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

import com.smoa.dailyevangelism.DailyEvangelismData.Employee;
import com.smoa.dailyevangelism.DailyEvangelismData.RecordedActivity;

/** One attendance order for the mobile roster, frozen reports and cumulative workbook. */
final class ActivityRosterOrder {
    private static final ThreadLocal<Collator> KOREAN = ThreadLocal.withInitial(() -> Collator.getInstance(Locale.KOREAN));
    private static final Pattern NUMBER = Pattern.compile("[0-9]+");
    private ActivityRosterOrder() {}

    static int roleRank(String title) {
        String name = java.util.Objects.toString(title, "").replaceAll("\\s+", "");
        return switch (name) {
            case "지역장" -> -1;
            case "구역장" -> 0;
            case "서기", "지역서기", "심방교관", "교관" -> 1;
            case "부구역장" -> 2;
            default -> 3;
        };
    }

    static int names(String left, String right) {
        return KOREAN.get().compare(java.util.Objects.toString(left, ""), java.util.Objects.toString(right, ""));
    }

    static Comparator<Employee> employees() {
        return Comparator.comparingInt((Employee row) -> roleRank(row.titleName()))
                .thenComparing(Employee::name, ActivityRosterOrder::names).thenComparingLong(Employee::id);
    }

    static Comparator<RecordedActivity> activities() {
        return Comparator.comparingInt((RecordedActivity row) -> roleRank(row.titleName()))
                .thenComparing(RecordedActivity::name, ActivityRosterOrder::names)
                .thenComparingLong(RecordedActivity::employeeId).thenComparing(RecordedActivity::date);
    }

    static int number(String label) {
        var match = NUMBER.matcher(java.util.Objects.toString(label, ""));
        if (!match.find()) return Integer.MAX_VALUE;
        try { return Integer.parseInt(match.group()); } catch (NumberFormatException ignored) { return Integer.MAX_VALUE; }
    }

    static List<DailyEvangelismWorkbook.Input> sortedGroups(List<DailyEvangelismWorkbook.Input> groups) {
        return groups.stream().sorted(Comparator
                .comparing((DailyEvangelismWorkbook.Input group) -> group.district().regionCode())
                .thenComparingInt(group -> number(group.district().name()))
                .thenComparing(group -> group.district().name(), ActivityRosterOrder::names)
                .thenComparing(group -> group.district().districtCode())).toList();
    }

    record ExportLeader(String region, String district, String className, String name, int status) {}

    static ExportLeader regionalLeader(List<DailyEvangelismWorkbook.Input> groups) {
        return groups.stream().anyMatch(group -> "L3".equals(group.district().regionCode()))
                ? new ExportLeader("3지역", "지역장가편", "1", "김신영", 1) : null;
    }
}
