package com.smoa.callingsheet;

import java.io.IOException;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.common.ApiException;

/** A verified snapshot of the source's property definitions, independent of row contents. */
final class NotionPropertyOptions {
    record Option(String value, String color) {}
    private record Catalog(String source, String verifiedAt, Map<String,List<Option>> properties) {}
    private static final Map<String,String> LABELS = Map.of(
            "sexCode", "성별", "preferredPlace", "선호 장소", "consultTopic", "컨설팅 주제");
    private static final Map<String,List<Option>> OPTIONS = load();

    private NotionPropertyOptions() {}

    static Map<String,List<Option>> options() { return OPTIONS; }

    static void validate(Map<String,Object> body, SheetRow current) {
        for (var entry : OPTIONS.entrySet()) {
            String key = entry.getKey();
            if (!body.containsKey(key)) continue;
            Object raw = body.get(key);
            if (raw == null) continue;
            if (!(raw instanceof String text)) throw invalid(key);
            String value = normalize(key, text);
            if (value.isEmpty() || entry.getValue().stream().anyMatch(option -> option.value().equals(value))) continue;
            String previous = current == null ? "" : normalize(key, switch (key) {
                case "sexCode" -> current.sexCode();
                case "preferredPlace" -> current.preferredPlace();
                case "consultTopic" -> current.consultTopic();
                default -> "";
            });
            // Existing source values stay visible. An unrelated edit cannot erase them.
            if (!value.equals(previous)) throw invalid(key);
        }
    }

    private static String normalize(String key, String value) {
        if (value == null) return "";
        return "sexCode".equals(key) ? SheetColumnFilter.normalize(key,value).trim() : value.trim();
    }

    private static ApiException invalid(String key) {
        return ApiException.badRequest("INVALID_OPTION", LABELS.get(key) + "은(는) 목록에서 선택해 주세요.");
    }

    private static Map<String,List<Option>> load() {
        try (var input = NotionPropertyOptions.class.getResourceAsStream("/notion/calling-property-options.json")) {
            if (input == null) throw new IllegalStateException("Missing calling property options");
            var catalog = new ObjectMapper().readValue(input, Catalog.class);
            if (!catalog.properties().keySet().equals(LABELS.keySet())
                    || catalog.properties().values().stream().anyMatch(List::isEmpty))
                throw new IllegalStateException("Invalid calling property options");
            return java.util.Collections.unmodifiableMap(catalog.properties());
        } catch (IOException invalid) {
            throw new IllegalStateException("Cannot load calling property options", invalid);
        }
    }
}
