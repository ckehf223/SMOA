package com.smoa.callingsheet;

import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

import com.fasterxml.jackson.databind.node.ArrayNode;
import com.smoa.audit.AuditStamp;
import com.smoa.callingsheet.CallingSheetRepository.Update;
import com.smoa.common.ApiException;

/** Only a change of caller creates history. Removing a pending assignment just clears its round. */
final class AssignmentHistory {
    private static final String KEY = "_assignmentHistory";
    record Entry(String code, String callerEmployeeId, String callerName, String assignedAt, String endedAt,
            String nextCaller) {}

    private AssignmentHistory() {}

    static Update archive(SheetRow current, Update update, AuditStamp stamp) {
        if (update.roundUpserts().isEmpty()) return update;
        var prior = current.rounds().stream().filter(r -> r.code().matches("[1-5]") &&
                update.roundUpserts().stream()
                        .anyMatch(next -> next.code().equals(r.code()) &&
                                (!Objects.equals(next.callerEmployeeId(), r.callerEmployeeId())
                                || !Objects.equals(next.callerName(), r.callerName())))).toList();
        if (prior.isEmpty()) return update;
        var root = SheetLocalEdits.root(update.sourceChange() ? update.sourceEnc() : current.sourceEnc());
        var fields = SheetLocalEdits.fields(root);
        if (fields.has(KEY) && !fields.get(KEY).isArray())
            throw ApiException.conflict("ASSIGNMENT_HISTORY_INVALID", "기존 배분 내역을 확인할 수 없습니다.");
        var history = fields.has(KEY) ? (ArrayNode) fields.get(KEY) : fields.putArray(KEY);
        for (var old : prior) {
            var entry = history.addObject().put("code", old.code()).put("callerEmployeeId", old.callerEmployeeId())
                    .put("callerName", PhoneMasker.maskForDisplay(old.callerName())).put("assignedAt", old.assignedAt())
                    .put("endedAt", stamp.utcNow().toInstant(ZoneOffset.UTC).toString());
            update.roundUpserts().stream().filter(next -> next.code().equals(old.code())).findFirst()
                    .ifPresent(next -> entry.put("nextCaller", PhoneMasker.maskForDisplay(next.callerName())));
        }
        return new Update(update.changes(), update.roundUpserts(), update.roundRemovals(), update.phoneChange(),
                update.phone(), true, root.toString());
    }

    static List<Entry> entries(String source) {
        return entries(source, null);
    }

    // 목록과 집계에서는 취소를 제외한다. 상세 팝업만 선택한 차수의 기존 취소 기록을 함께 읽는다.
    static List<Entry> entries(String source, String detailCode) {
        var entries = new ArrayList<Entry>();
        if (source == null || !source.contains(KEY)) return entries;
        for (var node : SheetLocalEdits.root(source).path("f").path(KEY)) {
            String nextCaller = node.path("nextCaller").asText("");
            String code = node.path("code").asText("");
            if (detailCode != null && !detailCode.equals(code)) continue;
            if (nextCaller.isBlank() && (detailCode == null || node.path("endedAt").asText("").isBlank())) continue;
            if (code.matches("[1-5]")) entries.add(new Entry(code, node.path("callerEmployeeId").asText(null),
                    PhoneMasker.maskForDisplay(node.path("callerName").asText("")), node.path("assignedAt").asText(null),
                    node.path("endedAt").asText(null), PhoneMasker.maskForDisplay(nextCaller)));
        }
        return entries;
    }
}
