package com.smoa.callingsheet.persistence;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;

/** The existing visibility marker distinguishes reversible TRASHED sheets from APPROVED daily cleanup.
 * Original source fields, ciphertext, application/consent and linked business records stay intact. */
final class CallingSheetTrash {
    private static final ObjectMapper JSON = new ObjectMapper();
    private CallingSheetTrash() {}

    static String mark(String source, boolean deleted, AuditStamp stamp) {
        try {
            ObjectNode root;
            if (source == null || source.isBlank()) root = JSON.createObjectNode().put("v", 1);
            else if (JSON.readTree(source) instanceof ObjectNode node) root = node;
            else throw unavailable();
            ObjectNode fields;
            if (!root.hasNonNull("f")) fields = root.putObject("f");
            else if (root.get("f") instanceof ObjectNode node) fields = node;
            else throw unavailable();
            ObjectNode marker;
            if (!fields.hasNonNull("_dailyDeletion")) marker = fields.putObject("_dailyDeletion");
            else if (fields.get("_dailyDeletion") instanceof ObjectNode node) marker = node;
            else throw unavailable();
            if ("APPROVED".equals(marker.path("status").asText()))
                throw ApiException.notFound("전도일보에서 삭제된 원본 콜링시트는 복구할 수 없습니다.");
            ArrayNode history;
            if (!marker.hasNonNull("history")) history = marker.putArray("history");
            else if (marker.get("history") instanceof ArrayNode node) history = node;
            else throw unavailable();
            history.addObject().put("action", deleted ? "DELETE" : "RESTORE")
                    .put("at", stamp.utcNow().toString()+"Z").put("userId", stamp.userId());
            marker.put("status", deleted ? "TRASHED" : "RESTORED").put("source", "CALLING_SHEET");
            return JSON.writeValueAsString(root);
        } catch (JsonProcessingException invalid) {
            throw unavailable();
        }
    }

    private static ApiException unavailable() {
        return ApiException.conflict("SHEET_SOURCE_UNAVAILABLE", "콜링시트 원본을 안전하게 확인할 수 없어 처리하지 않았습니다.");
    }
}
