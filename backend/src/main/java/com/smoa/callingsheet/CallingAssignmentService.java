package com.smoa.callingsheet;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import com.smoa.access.AccessGrant;
import com.smoa.calling.CallingSheetAttemptsService;
import com.smoa.common.ApiException;
import com.smoa.program.ProgramAction;

@Service
public class CallingAssignmentService {
    public record Change(Long id, Long rowVersion, String code, String callerEmployeeId, boolean remove,
            Map<String,String> roundRevisions) {}

    private final CallingSheetService sheets;
    private final ObjectProvider<CallingSheetAttemptsService> attempts;

    public CallingAssignmentService(CallingSheetService sheets, ObjectProvider<CallingSheetAttemptsService> attempts) {
        this.sheets = sheets;
        this.attempts = attempts;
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
                item.keySet().retainAll(Set.of("id", "rowVersion", "targetName", "introducerName", "regionCode",
                        "districtCode", "rounds", "roundMigrated"));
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
