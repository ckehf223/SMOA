package com.smoa.callingsheet;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.common.ApiException;

/** One bounded AND/OR group. The whole group is always ANDed with the server's scope and base filters. */
public record SheetAdvancedFilter(String mode, List<Condition> conditions) {
    private static final ObjectMapper JSON = new ObjectMapper();
    public static final SheetAdvancedFilter NONE = new SheetAdvancedFilter("and", List.of());
    private static final Set<String> TEXT_OPERATORS = Set.of("is", "isNot", "contains", "notContains", "startsWith", "endsWith", "empty", "notEmpty");
    private static final Set<String> DATE_OPERATORS = Set.of("is", "isNot", "empty", "notEmpty", "before", "after", "onOrBefore", "onOrAfter", "between");
    private static final Set<String> DATE_KEYS = Set.of("foundDate", "manpikConfirmedAt");

    public record Condition(String key, String roundCode, String operator, String value, String valueTo) {
        String actual(SheetRow row) {
            if (key.equals("notes")) return visibleNotes(row);
            if (key.equals("manpikInfo")) return row.manpikInfo() == null ? "" : row.manpikInfo();
            return SheetColumnFilter.column(key).value(row);
        }

        public boolean matches(SheetRow row) {
            String actual = actual(row);
            return switch (operator) {
                case "is" -> actual.equals(value);
                case "isNot" -> !actual.equals(value);
                case "contains" -> lower(actual).contains(lower(value));
                case "notContains" -> !lower(actual).contains(lower(value));
                case "startsWith" -> lower(actual).startsWith(lower(value));
                case "endsWith" -> lower(actual).endsWith(lower(value));
                case "empty" -> actual.isEmpty();
                case "notEmpty" -> !actual.isEmpty();
                case "before" -> !actual.isEmpty() && actual.compareTo(value) < 0;
                case "after" -> !actual.isEmpty() && actual.compareTo(value) > 0;
                case "onOrBefore" -> !actual.isEmpty() && actual.compareTo(value) <= 0;
                case "onOrAfter" -> !actual.isEmpty() && actual.compareTo(value) >= 0;
                case "between" -> !actual.isEmpty() && actual.compareTo(value) >= 0 && actual.compareTo(valueTo) <= 0;
                default -> throw invalid();
            };
        }

        public Map<String, Object> sql() {
            var result = new java.util.HashMap<String, Object>();
            result.put("key", key); result.put("roundCode", roundCode); result.put("operator", operator);
            result.put("value", value); result.put("valueTo", valueTo);
            String escaped = value.replace("!", "!!").replace("%", "!%").replace("_", "!_");
            result.put("pattern", switch (operator) { case "startsWith" -> escaped+"%"; case "endsWith" -> "%"+escaped; default -> "%"+escaped+"%"; });
            return result;
        }

        @Override public String toString() { return "Condition[key="+key+",operator="+operator+"]"; }
    }

    public static SheetAdvancedFilter parse(String raw) {
        if (raw == null || raw.isBlank()) return NONE;
        if (raw.length() > 16000) throw invalid();
        try {
            var node = JSON.readTree(raw);
            if (!node.isObject() || node.size() != 2 || !node.path("mode").isTextual()
                    || !Set.of("and", "or").contains(node.path("mode").textValue())
                    || !node.path("conditions").isArray() || node.path("conditions").size() > 20) throw invalid();
            List<Condition> conditions = new ArrayList<>();
            for (var item : node.path("conditions")) {
                if (!item.isObject() || !item.path("key").isTextual() || !item.path("operator").isTextual()) throw invalid();
                var keys = item.fieldNames();
                while (keys.hasNext()) if (!Set.of("key", "operator", "value", "valueTo").contains(keys.next())) throw invalid();
                String key = item.path("key").textValue(), operator = item.path("operator").textValue();
                SheetColumnFilter descriptor;
                try { descriptor = Set.of("notes", "manpikInfo").contains(key)
                    ? new SheetColumnFilter(key, null, List.of(), true) : SheetColumnFilter.column(key); }
                catch (ApiException error) { throw invalid(); }
                boolean date = DATE_KEYS.contains(key), empty = Set.of("empty", "notEmpty").contains(operator);
                if (!(date ? DATE_OPERATORS : TEXT_OPERATORS).contains(operator)) throw invalid();
                if (item.has("value") && !item.path("value").isTextual() || item.has("valueTo") && !item.path("valueTo").isTextual()) throw invalid();
                String value = item.path("value").asText("");
                String to = item.path("valueTo").asText("");
                if (value.length() > 200 || to.length() > 200 || !empty && value.isEmpty()) throw invalid();
                if (date && !empty) { value = date(value); if (operator.equals("between")) { to = date(to); if (value.compareTo(to)>0) throw invalid(); } }
                if (!operator.equals("between") && !to.isEmpty()) throw invalid();
                if (key.equals("phone") && !empty && (!value.matches("[0-9]{1,4}") || Set.of("is", "isNot").contains(operator) && value.length()!=4)) throw invalid();
                value = SheetColumnFilter.normalize(key, value);
                conditions.add(new Condition(key, descriptor.roundCode(), operator, empty ? "" : value, to));
            }
            return new SheetAdvancedFilter(node.path("mode").textValue(), List.copyOf(conditions));
        } catch (com.fasterxml.jackson.core.JsonProcessingException error) { throw invalid(); }
    }

    public boolean matches(SheetRow row) {
        return conditions.isEmpty() || (mode.equals("or") ? conditions.stream().anyMatch(c->c.matches(row)) : conditions.stream().allMatch(c->c.matches(row)));
    }
    public Map<String,Object> sql() { return Map.of("mode", mode, "conditions", conditions.stream().map(Condition::sql).toList()); }
    private static String lower(String value) { return value.toLowerCase(Locale.ROOT); }
    private static String visibleNotes(SheetRow row) {
        String source = row.applicationRemarks() == null ? "" : row.applicationRemarks().trim();
        String notes = row.notes() == null ? "" : row.notes();
        return source.isEmpty() || source.equals(notes.trim()) ? notes : source + (notes.isEmpty() ? "" : "\n"+notes);
    }
    private static String date(String value) {
        try { LocalDate parsed = LocalDate.parse(value); if (parsed.getYear()<1900 || parsed.getYear()>2100) throw invalid(); return parsed.toString(); }
        catch (DateTimeParseException error) { throw invalid(); }
    }
    private static ApiException invalid() { return ApiException.badRequest("INVALID_ADVANCED_FILTER", "상세 필터 조건을 확인해 주세요."); }
    @Override public String toString() { return "SheetAdvancedFilter[mode="+mode+",count="+conditions.size()+"]"; }
}
