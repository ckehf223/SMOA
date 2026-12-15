package com.smoa.callingsheet;

import java.util.Map;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.smoa.common.ApiException;

/** Keeps a manual sheet result newer than the calls that existed when it was entered.
 * Only canonical identifiers and versions are stored; result text stays in its normal masked field. */
public final class ManualCallingResult {
    private static final ObjectMapper JSON = new ObjectMapper();
    private ManualCallingResult() {}

    public static String mark(String source, Map<String, Long> versions) {
        try {
            ObjectNode root;
            if (source == null || source.isBlank()) root = JSON.createObjectNode().put("v", 1);
            else if (JSON.readTree(source) instanceof ObjectNode object) root = object;
            else throw unavailable();
            ObjectNode fields;
            if (!root.hasNonNull("f")) fields = root.putObject("f");
            else if (root.get("f") instanceof ObjectNode object) fields = object;
            else throw unavailable();
            var marker = fields.putObject("_manualCallResult");
            marker.put("v", 1);
            var calls = marker.putObject("calls");
            versions.forEach(calls::put);
            return root.toString();
        } catch (JsonProcessingException invalid) {
            throw unavailable();
        }
    }

    public static boolean applies(String source, String id, long version) {
        if (source == null || source.isBlank()) return false;
        try {
            var marker = JSON.readTree(source).path("f").path("_manualCallResult");
            var recorded = marker.path("calls").get(id);
            return marker.path("v").asInt() == 1 && recorded != null && recorded.isIntegralNumber()
                    && recorded.longValue() == version;
        } catch (JsonProcessingException invalid) {
            return false;
        }
    }

    public static boolean present(String source) {
        if (source == null || source.isBlank()) return false;
        try {
            var marker = JSON.readTree(source).path("f").path("_manualCallResult");
            return marker.path("v").asInt() == 1 && marker.path("calls").isObject();
        } catch (JsonProcessingException invalid) {
            return false;
        }
    }

    private static ApiException unavailable() {
        return ApiException.conflict("SHEET_SOURCE_UNAVAILABLE", "콜링시트 원본을 안전하게 확인할 수 없어 처리하지 않았습니다.");
    }
}
