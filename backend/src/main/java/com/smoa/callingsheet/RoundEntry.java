package com.smoa.callingsheet;

import java.util.List;
import java.util.regex.Pattern;

/**
 * 콜링시트의 회차별 현재 담당자. 이름은 배정 당시의 조직 명부 표시명이다.
 * 이전 계정 연결은 보존하고 새 운영 배정은 직원 ID를 사용한다.
 */
public record RoundEntry(String code, String label, String callerUserId, String callerName, String callerEmployeeId,
        String assignedAt) {
    public RoundEntry(String code, String label, String callerUserId, String callerName, String callerEmployeeId) {
        this(code,label,callerUserId,callerName,callerEmployeeId,null);
    }
    public RoundEntry withAssignedAt(String time) { return new RoundEntry(code,label,callerUserId,callerName,callerEmployeeId,time); }

    public static final Pattern CODE = Pattern.compile("[0-9A-Za-z_\\-\\p{IsHangul}]{1,30}");
    public static final int MAX_ROUNDS = 20;
    public static final String CODE_GROUP = "CA01";
    public static final String SAME_DAY_CODE = "001";
    public static final String SAME_DAY_LABEL = "당일콜링";
    public static final List<String> DEFAULT_CODES = List.of("0", "1", "2", "3", "4", "5", SAME_DAY_CODE);
    public static final List<String> LOCAL_CODES = DEFAULT_CODES;

    public static String canonicalCode(String code) {
        return "6".equals(code) ? SAME_DAY_CODE : code;
    }

    /** Only the most recent assigned numbered round can be outstanding. */
    public static String latestAssigned(List<RoundEntry> rounds) {
        var last = latestRound(rounds);
        return last == null ? null : last.code();
    }

    public static RoundEntry latestRound(List<RoundEntry> rounds) {
        return rounds.stream().filter(r -> r.code().matches("[1-5]"))
                .filter(r -> present(r.callerEmployeeId()) || present(r.callerUserId()) || present(r.callerName()))
                .max(java.util.Comparator.comparing(RoundEntry::code)).orElse(null);
    }

    /** Keep distinct employees separate, even when their display names match. */
    public String callerKey() {
        if (present(callerEmployeeId)) return "E:" + callerEmployeeId.trim();
        if (present(callerUserId)) return "U:" + callerUserId.trim();
        return "N:" + callerName.trim();
    }

    private static boolean present(String value) { return value != null && !value.isBlank(); }

    public static boolean pending(SheetRow row) {
        return pending(latestAssigned(row.rounds()), row.latestCompletedRound());
    }

    static boolean pending(String assigned, String completed) {
        return assigned != null && (completed == null || assigned.compareTo(completed) > 0);
    }

    /** 완료한 차수와 그 이전, 더 높은 배분 아래의 차수는 담당 지정·변경·취소 대상에서 제외한다. */
    static boolean closed(String code, String assigned, String completed) {
        return (assigned != null && code.compareTo(assigned) < 0) || (completed != null && code.compareTo(completed) <= 0);
    }

    public static boolean sameDay(String value) {
        return value != null && List.of(SAME_DAY_CODE, "6", "당일", SAME_DAY_LABEL)
                .contains(value.replaceAll("(?U)\\s+", ""));
    }

    public RoundEntry(String code, String label, String callerUserId, String callerName) {
        this(code, label, callerUserId, callerName, null);
    }

    public static String defaultLabel(String code) {
        return SAME_DAY_CODE.equals(code) ? SAME_DAY_LABEL : "0".equals(code) ? "신규" : LOCAL_CODES.contains(code) ? code + "차" : code;
    }

    /** 숫자 코드는 숫자 순, 그 밖은 코드 문자열 순(숫자 먼저). */
    public static int compareCodes(String a, String b) {
        boolean an = a.chars().allMatch(Character::isDigit);
        boolean bn = b.chars().allMatch(Character::isDigit);
        if (an && bn) {
            int c = Integer.compare(a.length(), b.length());
            return c != 0 ? c : a.compareTo(b);
        }
        if (an != bn) {
            return an ? -1 : 1;
        }
        return a.compareTo(b);
    }
}
