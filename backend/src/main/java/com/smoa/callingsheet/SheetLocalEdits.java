package com.smoa.callingsheet;

import java.util.EnumMap;
import java.util.Map;
import java.util.Set;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.smoa.common.ApiException;
import com.smoa.permission.DistrictKey;

/** Sheet-only display edits. Original application/person columns and links remain intact. */
public final class SheetLocalEdits {
    private static final ObjectMapper JSON = new ObjectMapper();
    public static final Set<SheetField> FIELDS = Set.of(SheetField.TARGET_NAME, SheetField.INTRO_NAME,
            SheetField.REGION_CODE, SheetField.DISTRICT_CODE, SheetField.SEX_CODE, SheetField.AGE_TEXT,
            SheetField.RESIDENCE, SheetField.PREFERRED_PLACE, SheetField.CONSULT_TOPIC, SheetField.CALL_STATUS,
            SheetField.ASSIGNED_USER_ID, SheetField.ASSIGNED_USER_NAME, SheetField.MANPIK_INFO, SheetField.MANPIK_CONFIRMED_AT,
            SheetField.NOTES);

    private SheetLocalEdits() {}

    public static ObjectNode root(String source) {
        if (source == null || source.isBlank()) return JSON.createObjectNode().put("v", 1);
        try {
            if (JSON.readTree(source) instanceof ObjectNode node) return node;
        } catch (java.io.IOException invalid) { /* fail closed before changing preserved source */ }
        throw ApiException.conflict("SHEET_SOURCE_UNAVAILABLE", "콜링시트 원본을 안전하게 확인할 수 없습니다.");
    }

    public static ObjectNode fields(ObjectNode root) {
        if (!root.has("f")) return root.putObject("f");
        if (root.get("f") instanceof ObjectNode fields) return fields;
        throw ApiException.conflict("SHEET_SOURCE_UNAVAILABLE", "콜링시트 원본을 안전하게 확인할 수 없습니다.");
    }

    private static JsonNode marker(String source) {
        if (source == null || source.isBlank()) return JSON.nullNode();
        try {
            var node = JSON.readTree(source).path("f").path("_notionEdits");
            return node.path("v").asInt() == 1 ? node : JSON.nullNode();
        } catch (java.io.IOException invalid) { return JSON.nullNode(); }
    }

    public static boolean has(String source, String key) { return marker(source).path("values").has(key); }
    public static boolean phoneEdited(String source) { return marker(source).path("phone").path("present").asBoolean(); }
    public static String phoneEnvelope(String source) { return marker(source).path("phone").path("enc").asText(null); }

    public static DistrictKey securityDistrict(SheetRow row) {
        if (row.storedScope() != null) return row.storedScope().district();
        var original = marker(row.sourceEnc()).path("originalDistrict");
        if (!original.isObject()) return row.districtKey();
        String region = original.path("regionCode").asText(null), district = original.path("districtCode").asText(null);
        return region == null || district == null ? null : new DistrictKey(region, district);
    }

    /** Refresh only the transient snapshot after upstream assignment changed the physical district. */
    public static SheetRow securitySnapshot(SheetRow row, String region, String district) {
        if (!marker(row.sourceEnc()).path("originalDistrict").isObject()) return row;
        region = region == null || region.isBlank() ? null : region;
        district = district == null || district.isBlank() ? null : district;
        var root = root(row.sourceEnc());
        var original = ((ObjectNode) fields(root).get("_notionEdits")).putObject("originalDistrict");
        if (region == null) original.putNull("regionCode"); else original.put("regionCode", region);
        if (district == null) original.putNull("districtCode"); else original.put("districtCode", district);
        return row.with(Map.of(), null, false, null, true, root.toString(), row.rowVersion(), row.updatedAt());
    }

    public static SheetRow apply(SheetRow row) {
        var marker = marker(row.sourceEnc());
        var values = marker.path("values");
        var changes = new EnumMap<SheetField, Object>(SheetField.class);
        for (var field : FIELDS) if (values.has(field.key())) {
            if (field == SheetField.ASSIGNED_USER_NAME && !values.path("assignedUserId").isNull()
                    && values.path("assignedUserId").asText().equals(row.assignedUserId())
                    && row.assignedUserName() != null && !row.assignedUserName().isBlank()) continue;
            var value = values.get(field.key());
            changes.put(field, value.isNull() ? field.nullable() ? null : "" : value.asText());
        }
        boolean phone = marker.path("phone").path("present").asBoolean();
        if (changes.isEmpty() && !phone) return row;
        return row.with(changes, null, phone, marker.path("phone").path("last4").asText(null),
                false, null, row.rowVersion(), row.updatedAt());
    }

    public static String mark(String source, SheetRow current, Map<SheetField,Object> values,
            boolean autoStatus, boolean phoneChange, String phoneEnvelope, String last4) {
        var root = root(source); var fields = fields(root);
        ObjectNode marker;
        if (!fields.has("_notionEdits")) marker = fields.putObject("_notionEdits");
        else if (fields.get("_notionEdits") instanceof ObjectNode object) marker = object;
        else throw ApiException.conflict("SHEET_SOURCE_UNAVAILABLE", "콜링시트 원본을 안전하게 확인할 수 없습니다.");
        marker.put("v", 1);
        ObjectNode edited;
        if (!marker.has("values")) edited = marker.putObject("values");
        else if (marker.get("values") instanceof ObjectNode object) edited = object;
        else throw ApiException.conflict("SHEET_SOURCE_UNAVAILABLE", "콜링시트 원본을 안전하게 확인할 수 없습니다.");
        for (var entry : values.entrySet()) if (FIELDS.contains(entry.getKey())) edited.set(entry.getKey().key(), JSON.valueToTree(entry.getValue()));
        if (autoStatus) edited.remove("callStatus");
        if (current != null && (values.containsKey(SheetField.REGION_CODE) || values.containsKey(SheetField.DISTRICT_CODE)) && !marker.has("originalDistrict")) {
            var original = marker.putObject("originalDistrict");
            var key = securityDistrict(current);
            if (key == null) { original.putNull("regionCode"); original.putNull("districtCode"); }
            else { original.put("regionCode", key.regionCode()); original.put("districtCode", key.districtCode()); }
        }
        if (phoneChange) {
            var phone = marker.putObject("phone"); phone.put("present", true);
            if (phoneEnvelope == null) phone.putNull("enc"); else phone.put("enc", phoneEnvelope);
            if (last4 == null) phone.putNull("last4"); else phone.put("last4", last4);
        }
        return root.toString();
    }
}
