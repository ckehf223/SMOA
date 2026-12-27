package com.smoa.callingsheet;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;

/** Current round assignment filters. Dates are Korean calendar days, bounded as UTC instants. */
public record SheetAssignmentQuery(String employeeId, String userId, LocalDate from, LocalDate to, boolean history,
        Boolean pending, String pendingCaller) {
    public SheetAssignmentQuery(String employeeId, String userId, LocalDate from, LocalDate to, boolean history) {
        this(employeeId, userId, from, to, history, null, null);
    }
    public SheetAssignmentQuery(String employeeId, String userId, LocalDate from, LocalDate to) {
        this(employeeId, userId, from, to, false);
    }
    public static final SheetAssignmentQuery NONE = new SheetAssignmentQuery(null, null, null, null);
    public boolean active() { return employeeId != null || userId != null || from != null || to != null; }
    public LocalDateTime fromUtc() { return utc(from); }
    public LocalDateTime untilUtc() { return utc(to == null ? null : to.plusDays(1)); }
    public String fromIso() { return fromUtc().toInstant(java.time.ZoneOffset.UTC).toString(); }
    public String untilIso() { return untilUtc().toInstant(java.time.ZoneOffset.UTC).toString(); }
    public boolean contains(String time) {
        return time != null && time.compareTo(fromIso()) >= 0 && time.compareTo(untilIso()) < 0;
    }
    private static LocalDateTime utc(LocalDate day) {
        return day == null ? null : day.atStartOfDay(ZoneId.of("Asia/Seoul")).withZoneSameInstant(ZoneId.of("UTC")).toLocalDateTime();
    }
}
