package com.smoa.callingsheet;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.common.ApiException;

/** Validated exact-value filters. Values within a column are OR; columns are AND. */
public record SheetColumnFilter(String key, String roundCode, List<String> values, boolean exclude) {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final Set<String> KEYS = Set.of("targetName", "phone", "callStatus", "callResult", "district",
            "introducerName", "foundDate", "manpikConfirmedAt", "assignedUserName", "sexCode", "ageText",
            "residence", "preferredPlace", "consultTopic");

    public static SheetColumnFilter column(String key) {
        if (key != null && key.startsWith("round-")) {
            String code = RoundEntry.canonicalCode(key.substring(6));
            if (code.length() <= 20 && RoundEntry.CODE.matcher(code).matches())
                return new SheetColumnFilter(key, code, List.of(), true);
        }
        if (!KEYS.contains(key == null ? "" : key)) throw invalid();
        return new SheetColumnFilter(key, null, List.of(), true);
    }

    public static List<SheetColumnFilter> parse(String raw) {
        if (raw == null || raw.isBlank()) return List.of();
        if (raw.length() > 12000) throw invalid();
        try {
            var tree = JSON.readTree(raw);
            if (!tree.isObject() || tree.size() > 24) throw invalid();
            List<SheetColumnFilter> result = new ArrayList<>();
            var fields = tree.fields();
            while (fields.hasNext()) {
                var field = fields.next();
                var descriptor = column(field.getKey());
                var item = field.getValue();
                if (!item.isObject() || item.size() != 2 || !item.path("exclude").isBoolean()
                        || !item.path("values").isArray() || item.path("values").size() > 200) throw invalid();
                Set<String> values = new LinkedHashSet<>();
                for (var value : item.path("values")) {
                    if (!value.isTextual() || value.textValue().length() > 200) throw invalid();
                    values.add(normalize(descriptor.key(), value.textValue()));
                }
                result.add(new SheetColumnFilter(descriptor.key(), descriptor.roundCode(), List.copyOf(values), item.path("exclude").booleanValue()));
            }
            return List.copyOf(result);
        } catch (com.fasterxml.jackson.core.JsonProcessingException error) { throw invalid(); }
    }

    public static String normalize(String key, String value) {
        String result = value == null ? "" : value;
        if ("callStatus".equals(key) && Set.of("0차", "신규").contains(result)) return "NEW";
        if ("sexCode".equals(key)) return "MM".equals(result) ? "남" : "FM".equals(result) ? "여" : result;
        return "ageText".equals(key) ? result.trim() : result;
    }

    public String value(SheetRow row) {
        if (roundCode != null) return row.rounds().stream().filter(r -> roundCode.equals(r.code()))
                .map(r -> r.callerName() == null ? "" : r.callerName()).findFirst().orElse("");
        return normalize(key, switch (key) {
            case "targetName" -> row.targetName(); case "phone" -> row.phoneLast4();
            case "callStatus" -> row.callStatus(); case "callResult" -> row.callResult();
            case "district" -> row.regionCode() == null || row.districtCode() == null ? "" : row.regionCode()+"\u001f"+row.districtCode();
            case "introducerName" -> row.introducerName(); case "foundDate" -> row.foundDate();
            case "manpikConfirmedAt" -> row.manpikConfirmedAt() == null ? "" : row.manpikConfirmedAt().substring(0,10);
            case "assignedUserName" -> row.assignedUserName(); case "sexCode" -> row.sexCode();
            case "consultTopic" -> row.consultTopic();
            case "ageText" -> row.ageText(); case "residence" -> row.residence(); case "preferredPlace" -> row.preferredPlace();
            default -> throw invalid();
        });
    }

    public boolean matches(SheetRow row) { return values.contains(value(row)) != exclude; }
    public Map<String,Object> sql() { var map = new java.util.HashMap<String,Object>(); map.put("key",key); map.put("roundCode",roundCode); map.put("choices",values); map.put("exclude",exclude); return map; }
    private static ApiException invalid() { return ApiException.badRequest("INVALID_COLUMN_FILTER", "열 필터 조건을 확인해 주세요."); }
    @Override public String toString() { return "SheetColumnFilter[key="+key+"]"; }
}
