package com.smoa.analytics;

import com.smoa.common.ApiException;

/** Age conditions apply to targets, while roster and activity time retain their own populations. */
public record TargetAgeFilter(Integer from, Integer to, boolean unknown) {
    public TargetAgeFilter {
        if ((from != null && (from < 0 || from > 120)) || (to != null && (to < 0 || to > 120))
                || (from != null && to != null && from > to) || (unknown && (from != null || to != null))) {
            throw ApiException.badRequest("INVALID_TARGET_AGE", "나이는 0~120 사이의 범위로 선택하거나 나이 미상만 선택해 주세요.");
        }
    }

    public boolean includes(Integer age) {
        boolean known = age != null && age >= 0 && age <= 120;
        if (unknown) return !known;
        if (from == null && to == null) return true;
        return known && (from == null || age >= from) && (to == null || age <= to);
    }
}
