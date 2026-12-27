package com.smoa.callingsheet;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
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
    public record Change(Long id, Long rowVersion, String code, String callerEmployeeId, boolean remove, boolean clearResults,
            Map<String,String> roundRevisions, boolean reassign) {}

    private final CallingSheetService sheets;
    private final ObjectProvider<CallingSheetAttemptsService> attempts;

    private final NotionPreferenceRepository preferences;

    public CallingAssignmentService(CallingSheetService sheets, ObjectProvider<CallingSheetAttemptsService> attempts,
            NotionPreferenceRepository preferences) {
        this.preferences = preferences;
        this.sheets = sheets;
        this.attempts = attempts;
    }

    List<Map<String,Object>> manpik(AccessGrant grant, Map<String,String> params, Map<String,String> selection) {
        var calls = attempts.getIfAvailable();
        return calls == null ? sheets.manpik(grant, params, selection)
                : calls.worksheetRead(() -> sheets.manpik(grant, params, selection));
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
            throw ApiException.forbidden("ACCESS_DENIED", "콜링 배분 관리 쓰기 권한이 필요합니다.");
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

    public record HistoryEvent(String callerName, String assignedAt, String endedAt, String nextCaller) {}

    List<HistoryEvent> roundHistory(AccessGrant grant, long id, String code, long rowVersion) {
        if (!code.matches("[1-5]")) throw ApiException.badRequest("INVALID_ASSIGNMENT", "배분 차수를 확인하세요.");
        var row = sheets.get(grant, id, false);
        if (row.rowVersion() != rowVersion || row.rounds().stream().noneMatch(round -> code.equals(round.code())))
            throw CallingSheetService.versionConflict();
        return AssignmentHistory.entries(row.sourceEnc(), code).stream()
                .map(e -> new HistoryEvent(e.callerName(), e.assignedAt(), e.endedAt(), e.nextCaller())).toList();
    }

    public record DateTarget(Long id, Long rowVersion, String code) {}

    Map<Long,Map<String,String>> changeDates(AccessGrant grant, String assignedDate, List<DateTarget> items) {
        if (!grant.canAll(CallingSheetAccess.ASSIGN_PROGRAM, ProgramAction.ACCESS, ProgramAction.READ, ProgramAction.WRITE))
            throw ApiException.forbidden("ACCESS_DENIED", "콜링 배분 관리 쓰기 권한이 필요합니다.");
        if (items == null || items.isEmpty() || items.size() > CallingSheetService.MAX_BATCH)
            throw ApiException.badRequest("INVALID_BATCH", "한 번에 1~100건까지 배분일을 수정할 수 있습니다.");
        if (assignedDate == null) throw ApiException.badRequest("INVALID_ASSIGNMENT_DATE", "배분일을 확인하세요.");
        var grouped = new LinkedHashMap<Long,List<DateTarget>>();
        for (var item : items) {
            if (item == null || item.id() == null || item.id() < 1 || item.rowVersion() == null || item.rowVersion() < 1
                    || item.code() == null || !item.code().matches("[1-5]"))
                throw ApiException.badRequest("INVALID_ASSIGNMENT", "대상과 차수, 배분일을 확인하세요.");
            var group = grouped.computeIfAbsent(item.id(), ignored -> new ArrayList<>());
            if (group.stream().anyMatch(t -> t.code().equals(item.code())))
                throw ApiException.badRequest("INVALID_BATCH", "같은 대상과 차수가 중복되었습니다.");
            if (!group.isEmpty() && !group.getFirst().rowVersion().equals(item.rowVersion()))
                throw CallingSheetService.versionConflict();
            group.add(item);
        }
        LocalDate date;
        try {
            date = LocalDate.parse(assignedDate);
        } catch (DateTimeParseException ex) {
            throw ApiException.badRequest("INVALID_ASSIGNMENT_DATE", "배분일을 확인하세요.");
        }
        if (date.getYear() < 1900 || date.getYear() > 2100)
            throw ApiException.badRequest("INVALID_ASSIGNMENT_DATE", "배분일을 확인하세요.");
        return calls().atomicWorksheetWrite(false, () -> {
            var saved = new LinkedHashMap<Long,Map<String,String>>();
            grouped.forEach((id, group) -> saved.put(id, sheets.correctAssignedDates(grant, id,
                    group.getFirst().rowVersion(), group.stream().map(DateTarget::code).toList(), date)));
            return saved;
        });
    }

    /** The sheet version and all outcome versions must still match the displayed selection. */
    public int save(AccessGrant grant, List<Change> items) {
        if (!grant.canAll(CallingSheetAccess.ASSIGN_PROGRAM, ProgramAction.ACCESS, ProgramAction.READ, ProgramAction.WRITE))
            throw ApiException.forbidden("ACCESS_DENIED", "콜링 배분 관리 쓰기 권한이 필요합니다.");
        if (items == null || items.isEmpty() || items.size() > CallingSheetService.MAX_BATCH)
            throw ApiException.badRequest("INVALID_BATCH", "한 번에 1~100건까지 배분할 수 있습니다.");
        var calls = calls();
        return calls.atomicWorksheetWrite(true, () -> {
            var grouped = new LinkedHashMap<Long,List<Change>>();
            for (var item : items) {
                if (item == null || item.id() == null || item.id() < 1 || item.rowVersion() == null ||
                        item.code() == null || !item.code().matches("[1-5]") || item.roundRevisions() == null ||
                        item.remove() != (item.callerEmployeeId() == null) || item.clearResults() && !item.remove()
                        || item.reassign() && item.remove())
                    throw ApiException.badRequest("INVALID_ASSIGNMENT", "대상과 회차, 콜링자를 확인하세요.");
                grouped.computeIfAbsent(item.id(), ignored -> new ArrayList<>()).add(item);
            }
            var patches = new ArrayList<Map<String,Object>>();
            for (var changes : grouped.values()) {
                var first = changes.getFirst();
                if (changes.size() > 1 && (changes.stream().anyMatch(c -> !c.remove())
                        || changes.stream().map(Change::code).distinct().count() != changes.size()))
                    throw ApiException.badRequest("INVALID_BATCH", "같은 대상자는 서로 다른 차수의 배분 취소만 함께 처리할 수 있습니다.");
                var row = sheets.get(grant, first.id(), false);
                if (changes.stream().anyMatch(c -> row.rowVersion() != c.rowVersion()
                        || !first.roundRevisions().equals(c.roundRevisions()))) throw CallingSheetService.versionConflict();
                calls.checkRevisions(grant, first.id(), first.roundRevisions());
                var migrated = MigratedRoundResults.read(row.sourceEnc());
                var latest = RoundEntry.latestAssigned(row.rounds());
                boolean pending = latest != null && !first.roundRevisions().containsKey(latest) && !migrated.containsKey(latest);
                var rounds = new ArrayList<Map<String,Object>>();
                for (var item : changes) {
                    String code = item.code();
                    boolean hasResult = item.roundRevisions().containsKey(code) || migrated.containsKey(code);
                    if (hasResult || row.rounds().stream().anyMatch(r -> r.code().matches("[1-5]") && r.code().compareTo(code) > 0))
                        throw ApiException.conflict("ROUND_CLOSED", "완료한 차수는 배분을 취소하거나 콜링자를 변경할 수 없습니다.");
                    if (item.remove()) {
                        if (row.rounds().stream().noneMatch(r -> r.code().equals(code)))
                            throw ApiException.conflict("ROUND_CLOSED", "이미 취소한 배분입니다. 배분 내역을 다시 확인하세요.");
                        rounds.add(Map.of("code", code, "remove", true));
                    } else {
                        if (item.reassign()) {
                            if (!pending || !code.equals(latest)) throw CallingSheetService.versionConflict();
                        } else if (pending) {
                            throw CallingSheetService.pendingAssignment();
                        }
                        rounds.add(Map.of("code", code, "callerEmployeeId", item.callerEmployeeId()));
                    }
                }
                patches.add(Map.of("id", first.id(), "rowVersion", first.rowVersion(), "rounds", rounds));
            }
            sheets.batch(grant, patches);
            return items.size();
        });
    }
}
