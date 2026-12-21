package com.smoa.callingsheet;

import java.util.Comparator;
import java.util.Locale;
import java.time.Instant;
import java.time.ZoneOffset;
import java.math.BigInteger;

/**
 * 필터·정렬의 메모리 구현. Mapper XML 의 WHERE/ORDER BY 와 같은 의미를 갖도록 유지한다(양쪽을 함께 고칠 것).
 * 범위(ScopeSpec)·삭제 여부·필터를 모두 적용한 뒤에야 행이 목록·집계·내보내기에 들어간다.
 */
public final class SheetMatcher {

    private SheetMatcher() {
    }

    public static boolean matches(SheetRow r, SheetQuery f, ScopeSpec scope) {
        if (r.deleted() != f.trash()) {
            return false;
        }
        var securityDistrict = SheetLocalEdits.securityDistrict(r);
        if (!scope.covers(securityDistrict == null ? null : securityDistrict.regionCode(), securityDistrict == null ? null : securityDistrict.districtCode())) {
            return false;
        }
        if (f.regionCode() != null && !f.regionCode().equals(r.regionCode())) {
            return false;
        }
        if (f.districtCode() != null && !f.districtCode().equals(r.districtCode())) {
            return false;
        }
        if (f.callStatus() != null && !matchesStatus(r.callStatus(), f.callStatus())) {
            return false;
        }
        if (f.callResult() != null && (r.callResult() == null
                || !r.callResult().toLowerCase(Locale.ROOT).contains(f.callResult().toLowerCase(Locale.ROOT)))) {
            return false;
        }
        if (f.foundFrom() != null && (r.foundDate() == null || r.foundDate().compareTo(f.foundFrom().toString()) < 0)) {
            return false;
        }
        if (f.foundTo() != null && (r.foundDate() == null || r.foundDate().compareTo(f.foundTo().toString()) > 0)) {
            return false;
        }
        if (f.createdFrom() != null
                && (r.createdAt() == null || Instant.parse(r.createdAt()).isBefore(f.createdFromUtc().toInstant(ZoneOffset.UTC)))) {
            return false;
        }
        if (f.assignedUserId() != null && !f.assignedUserId().equals(r.assignedUserId())) {
            return false;
        }
        boolean unassigned = r.assignedUserId() == null && r.assignedUserName().isEmpty();
        if ("none".equals(f.assigned()) && !unassigned || "any".equals(f.assigned()) && unassigned) {
            return false;
        }
        if ("any".equals(f.manpik()) && r.manpikConfirmedAt() == null
                || "none".equals(f.manpik()) && r.manpikConfirmedAt() != null) {
            return false;
        }
        if (f.roundCode() != null) {
            boolean has = r.rounds().stream().anyMatch(x -> x.code().equals(f.roundCode()));
            if ("none".equals(f.roundState()) ? has : !has) {
                return false;
            }
        }
        if (f.phoneLast4() != null && !f.phoneLast4().equals(r.phoneLast4())) {
            return false;
        }
        var assignment = f.assignment();
        boolean archived = assignment.history() && AssignmentHistory.entries(r.sourceEnc()).stream()
                .anyMatch(e -> assignment.contains(e.assignedAt()) || assignment.contains(e.endedAt()));
        if (assignment.active() && !archived && r.rounds().stream().noneMatch(round -> {
            if (f.roundCode() != null && !f.roundCode().equals(round.code())) return false;
            if ((assignment.employeeId() != null || assignment.userId() != null)
                    && !(assignment.employeeId() != null && assignment.employeeId().equals(round.callerEmployeeId()))
                    && !(assignment.userId() != null && assignment.userId().equals(round.callerUserId()))) return false;
            if (assignment.from() == null && assignment.to() == null) return true;
            if (round.assignedAt() == null || round.assignedAt().isBlank()) return false;
            Instant at = Instant.parse(round.assignedAt());
            return (assignment.fromUtc() == null || !at.isBefore(assignment.fromUtc().toInstant(ZoneOffset.UTC)))
                    && (assignment.untilUtc() == null || at.isBefore(assignment.untilUtc().toInstant(ZoneOffset.UTC)));
        })) return false;
        if (f.targetName() != null && !contains(r.targetName(),f.targetName())) return false;
        if (f.introducerName() != null && !contains(r.introducerName(),f.introducerName())) return false;
        if (f.q() != null && !matchesText(r, f.q(), f.notion())) {
            return false;
        }
        return f.columns().stream().allMatch(column -> column.matches(r)) && f.rules().matches(r);
    }

    private static boolean contains(String actual,String requested) {
        return actual != null && actual.toLowerCase(Locale.ROOT).contains(requested.toLowerCase(Locale.ROOT));
    }

    private static boolean matchesStatus(String actual, String requested) {
        return requested.equals(actual) || "NEW".equals(requested) && ("0차".equals(actual) || "신규".equals(actual));
    }

    private static boolean matchesText(SheetRow r, String q, boolean notion) {
        String needle = q.toLowerCase(Locale.ROOT);
        if (q.matches("\\d{4}") && q.equals(r.phoneLast4())) {
            return true;
        }
        if (notion && (contains(r.foundDate(), needle) || contains(r.manpikConfirmedAt(), needle)
                || contains(r.ageText(), needle) || contains(SheetColumnFilter.normalize("sexCode", r.sexCode()), needle))) {
            return true;
        }
        for (String s : new String[] {r.visibleNotes(), r.targetName(), r.introducerName(), r.residence(), r.preferredPlace(),
                r.consultTopic(), r.callStatus(), r.callResult(), r.assignedUserName(), r.manpikInfo()}) {
            if (s != null && s.toLowerCase(Locale.ROOT).contains(needle)) {
                return true;
            }
        }
        return r.rounds().stream().anyMatch(x -> x.callerName() != null && x.callerName().toLowerCase(Locale.ROOT).contains(needle));
    }

    public static Comparator<SheetRow> comparator(String sort, boolean desc) {
        return primaryComparator(sort, desc).thenComparing(Comparator.comparingLong(SheetRow::id).reversed());
    }

    public static Comparator<SheetRow> comparator(SheetQuery query) {
        Comparator<SheetRow> result = (a,b) -> 0;
        for (SheetSort sort : query.effectiveSorts()) result = result.thenComparing(primaryComparator(sort.key(),sort.desc()));
        return result.thenComparing(Comparator.comparingLong(SheetRow::id).reversed());
    }

    private static Comparator<SheetRow> primaryComparator(String sort, boolean desc) {
        Comparator<SheetRow> primary = switch (sort == null ? "foundDate" : sort) {
            case "id" -> Comparator.comparingLong(SheetRow::id);
            case "callStatus" -> text(SheetRow::callStatus);
            case "callResult" -> text(SheetRow::callResult);
            case "targetName" -> text(SheetRow::targetName);
            case "introducerName" -> text(SheetRow::introducerName);
            case "assignedUserName" -> text(SheetRow::assignedUserName);
            case "district" -> text(SheetRow::regionCode).thenComparing(SheetRow::districtCode, districtOrder());
            case "manpikConfirmedAt" -> text(SheetRow::manpikConfirmedAt);
            case "createdAt" -> text(SheetRow::createdAt);
            case "updatedAt" -> text(SheetRow::updatedAt);
            default -> text(SheetRow::foundDate);
        };
        return desc ? primary.reversed() : primary;
    }

    /** NULL 은 가장 작은 값(MariaDB 와 같음: ASC 에서 앞, DESC 에서 뒤). */
    private static Comparator<SheetRow> text(java.util.function.Function<SheetRow, String> getter) {
        return Comparator.comparing(getter, Comparator.nullsFirst(String.CASE_INSENSITIVE_ORDER));
    }

    private static Comparator<String> districtOrder() {
        return Comparator.nullsFirst(Comparator
                .comparing((String code) -> code.replaceFirst("[0-9]+$", ""), String.CASE_INSENSITIVE_ORDER)
                .thenComparing(code -> {
                    var digits = code.substring(code.replaceFirst("[0-9]+$", "").length());
                    return digits.isEmpty() ? null : new BigInteger(digits);
                }, Comparator.nullsFirst(Comparator.naturalOrder()))
                .thenComparing(String.CASE_INSENSITIVE_ORDER));
    }
}
