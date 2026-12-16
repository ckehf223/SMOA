package com.smoa.analytics;

import java.time.LocalDate;

import com.smoa.common.ApiException;

/** Align elapsed days in each calendar period, including February and the library's week boundary. */
record GrowthPeriod(LocalDate from, LocalDate to, LocalDate previousFrom, LocalDate previousTo) {
    static GrowthPeriod of(String period, LocalDate anchor, int weekStart) {
        if ("week".equals(period)) {
            LocalDate start = anchor.minusDays(Math.floorMod(anchor.getDayOfWeek().getValue() - weekStart, 7));
            return new GrowthPeriod(start, anchor, start.minusWeeks(1), anchor.minusWeeks(1));
        }
        if ("month".equals(period)) {
            LocalDate start = anchor.withDayOfMonth(1);
            LocalDate previous = start.minusMonths(1);
            int commonDay = Math.min(anchor.getDayOfMonth(), previous.lengthOfMonth());
            return new GrowthPeriod(start, start.withDayOfMonth(commonDay), previous, previous.withDayOfMonth(commonDay));
        }
        throw ApiException.badRequest("INVALID_PERIOD", "전주 또는 전월 비교를 선택하세요.");
    }
}
