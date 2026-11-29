package com.smoa.analytics;

import java.util.Map;
import java.util.Set;

import com.smoa.common.ApiException;

record StageFlowFilter(String search, String member, String className, String employment, String classification,
        String stage, String status, String findingPlace, String fromStage, String toStage, String basis, boolean allPeriod) {
    static StageFlowFilter from(Map<String, String> params) {
        String basis = value(params, "basis", 24);
        if (basis != null && !Set.of("stage", "registered", "transition").contains(basis)) throw invalid();
        String status = value(params, "status", 10);
        if (status != null && !Set.of("active", "dropped").contains(status)) throw invalid();
        String all = value(params, "allPeriod", 5);
        if (all != null && !Set.of("true", "false").contains(all)) throw invalid();
        boolean allPeriod = "true".equals(all);
        return new StageFlowFilter(value(params, "search", 120), value(params, "member", 36),
                value(params, "className", 80), value(params, "employment", 80), value(params, "classification", 80),
                value(params, "stage", 30), status, value(params, "findingPlace", 120), value(params, "fromStage", 30),
                value(params, "toStage", 30), basis == null ? "stage" : basis, allPeriod);
    }

    boolean personal() {
        return search != null || member != null || className != null || employment != null || classification != null
                || stage != null || status != null || findingPlace != null || fromStage != null || toStage != null
                || !"stage".equals(basis);
    }

    public boolean needsTransition() {
        return fromStage != null || toStage != null || "transition".equals(basis);
    }

    private static String value(Map<String, String> params, String name, int max) {
        String value = params.get(name);
        if (value == null || value.isBlank()) return null;
        if (value.length() > max) throw invalid();
        return value.strip();
    }
    private static ApiException invalid() {
        return ApiException.badRequest("INVALID_STAGE_FILTER", "단계 이동 조회 조건을 확인해 주세요.");
    }
}
