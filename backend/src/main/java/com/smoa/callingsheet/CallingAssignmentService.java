package com.smoa.callingsheet;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import com.smoa.access.AccessGrant;
import com.smoa.audit.AuditStamp;
import com.smoa.calling.CallingSheetAttemptsService;
import com.smoa.common.ApiException;
import com.smoa.program.ProgramAction;

@Service
public class CallingAssignmentService {
    public record Change(Long id, Long rowVersion, String code, String callerEmployeeId, boolean remove,
            Map<String,String> roundRevisions) {}

    private final CallingSheetService sheets;
    private final ObjectProvider<CallingSheetAttemptsService> attempts;

    private final NotionPreferenceRepository preferences;

    public CallingAssignmentService(CallingSheetService sheets, ObjectProvider<CallingSheetAttemptsService> attempts,
            NotionPreferenceRepository preferences) {
        this.preferences = preferences;
        this.sheets = sheets;
        this.attempts = attempts;
    }

    private static String teamKey(AccessGrant grant) {
        return "CALLING_TEAM_" + UUID.nameUUIDFromBytes(grant.accountId().getBytes(StandardCharsets.UTF_8));
    }

    public Map<String,Object> defaults(AccessGrant grant) {
        String value = preferences.read(teamKey(grant));
        var ids = value == null || value.isEmpty() ? List.<String>of() : List.of(value.split(","));
        var members = sheets.teamMembers(grant, ids);
        return Map.of("configured", value != null, "members", members, "unavailable", ids.size() - members.size());
    }

    public Map<String,Object> saveDefaults(AccessGrant grant, List<String> ids) {
        if (!grant.canAll(CallingSheetAccess.ASSIGN_PROGRAM, ProgramAction.ACCESS, ProgramAction.READ, ProgramAction.WRITE))
            throw ApiException.forbidden("ACCESS_DENIED", "콜링 배분하기 쓰기 권한이 필요합니다.");
        if (ids == null || ids.size() > 500 || ids.stream().anyMatch(id -> id == null || !id.matches("[a-zA-Z0-9_.-]{1,60}"))
                || ids.stream().distinct().count() != ids.size())
            throw ApiException.badRequest("INVALID_TEAM", "기본 콜링자 명단을 확인하세요.");
        return preferences.serialized(() -> {
            var members = sheets.teamMembers(grant, ids);
            if (!members.stream().map(CallingSheetRepository.Lookup::id).toList().equals(ids))
                throw ApiException.badRequest("INVALID_TEAM", "현재 선택할 수 없는 콜링자가 있습니다. 명단을 다시 확인하세요.");
            preferences.save(teamKey(grant), String.join(",", ids), AuditStamp.current());
            return Map.of("configured", true, "members", members, "unavailable", 0);
        });
    }

    private CallingSheetAttemptsService calls() {
        var service = attempts.getIfAvailable();
        if (service == null) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "RESULTS_UNAVAILABLE",
                "배분 전 차수별 결과를 확인할 수 없습니다.");
        return service;
    }

    public Map<String,Object> history(AccessGrant grant, String from, String to, int page) {
        var calls = calls();
        return calls.worksheetRead(() -> {
            var rows = sheets.assignmentPage(grant, Map.of("assignedFrom", from, "assignedTo", to,
                    "sort", "id", "page", Integer.toString(page), "size", "200"));
            var items = rows.rows().stream().map(row -> {
                var item = CallingSheetService.view(row);
                item.keySet().retainAll(Set.of("id", "rowVersion", "foundDate", "targetName", "introducerName", "regionCode",
                        "districtCode", "rounds", "roundMigrated"));
                if (CallingSheetService.isManpik(row.callResult())) item.put("manpik", true);
                item.put("archived", AssignmentHistory.entries(row.sourceEnc()));
                return item;
            }).toList();
            calls.assignmentResults(grant, items);
            return Map.of("items", items, "total", rows.total());
        });
    }

    /** The sheet version and all outcome versions must still match the displayed selection. */
    public int save(AccessGrant grant, List<Change> items) {
        if (!grant.canAll(CallingSheetAccess.ASSIGN_PROGRAM, ProgramAction.ACCESS, ProgramAction.READ, ProgramAction.WRITE))
            throw ApiException.forbidden("ACCESS_DENIED", "콜링 배분하기 쓰기 권한이 필요합니다.");
        if (items == null || items.isEmpty() || items.size() > CallingSheetService.MAX_BATCH)
            throw ApiException.badRequest("INVALID_BATCH", "한 번에 1~100건까지 배분할 수 있습니다.");
        var calls = calls();
        return calls.atomicWorksheetWrite(false, () -> {
            var patches = new ArrayList<Map<String,Object>>();
            for (var item : items) {
                if (item == null || item.id() == null || item.id() < 1 || item.rowVersion() == null ||
                        item.code() == null || !item.code().matches("[1-5]") || item.roundRevisions() == null ||
                        item.remove() != (item.callerEmployeeId() == null))
                    throw ApiException.badRequest("INVALID_ASSIGNMENT", "대상과 회차, 콜링자를 확인하세요.");
                var row = sheets.get(grant, item.id(), false);
                if (row.rowVersion() != item.rowVersion()) throw CallingSheetService.versionConflict();
                calls.checkRevisions(grant, item.id(), item.roundRevisions());
                String code = item.code();
                if (item.roundRevisions().containsKey(code) || MigratedRoundResults.read(row.sourceEnc()).containsKey(code)
                        || row.rounds().stream().anyMatch(r -> r.code().matches("[1-5]") && r.code().compareTo(code) > 0)
                        || item.remove() && row.rounds().stream().noneMatch(r -> r.code().equals(code)))
                    throw ApiException.conflict("ROUND_CLOSED", "완료했거나 이미 회수한 차수입니다. 배분 내역을 다시 확인하세요.");
                var change = item.remove() ? Map.of("code", code, "remove", true)
                        : Map.of("code", code, "callerEmployeeId", item.callerEmployeeId());
                patches.add(Map.of("id", item.id(), "rowVersion", item.rowVersion(), "rounds", List.of(change)));
            }
            return sheets.batch(grant, patches).size();
        });
    }
}
