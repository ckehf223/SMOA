package com.smoa.calling;

import java.math.BigInteger;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.account.UnitOfWork;
import com.smoa.audit.AuditStamp;
import com.smoa.calling.CallingRecord.Round;
import com.smoa.calling.CallingRecord.Subject;
import com.smoa.callingsheet.*;
import com.smoa.common.ApiException;
import com.smoa.permission.DataScope;
import com.smoa.scope.ScopeEnforcer;
import com.smoa.program.ProgramAction;

/** A round submission creates one canonical CALLING row and an idempotent sheet link in one transaction. */
@Service
@Profile({"local", "prod", "local-memory & calling-round-preview"})
public class CallingSheetAttemptsService implements CallingSheetResultProjection {
    public record Input(Long rowVersion, String requestId, String roundCode, String date, String time,
            String caller, String result, String notes) {}
    private static final Comparator<CallingRecord> NEWEST = CallingAttempts.NEWEST
            .thenComparing(r -> new BigInteger(r.id()), Comparator.reverseOrder());
    private static final ObjectMapper JSON = new ObjectMapper();
    private final CallingSheetService sheets;
    private final CallingSheetRepository sheetRepository;
    private final CallingRepository calling;
    private final ScopeEnforcer enforcer;
    private final UnitOfWork work;

    public CallingSheetAttemptsService(CallingSheetService sheets, CallingSheetRepository sheetRepository,
            CallingRepository calling, ScopeEnforcer enforcer, UnitOfWork work) {
        this.sheets = sheets;
        this.sheetRepository = sheetRepository;
        this.calling = calling;
        this.enforcer = enforcer;
        this.work = work;
    }

    public boolean canWrite(AccessGrant grant) {
        return grant.canAll("callingSheet", ProgramAction.ACCESS, ProgramAction.READ, ProgramAction.WRITE)
                && grant.canAll("callingManage", ProgramAction.ACCESS, ProgramAction.READ, ProgramAction.WRITE);
    }

    public List<Map<String, Object>> history(AccessGrant grant, long id) {
        var sheet = sheets.get(grant, id, false);
        return rows(enforcer.effectiveScope(grant), sheet).stream().map(CallingSheetAttemptsService::view).toList();
    }

    public Map<String, Object> save(AccessGrant grant, long id, Input input) {
        if (!canWrite(grant)) throw ApiException.forbidden("ACCESS_DENIED", "콜링시트와 콜링 관리의 쓰기 권한이 필요합니다.");
        return calling.serialized(() -> work.execute(() -> sheetRepository.executeBatch(() -> {
            calling.lock();
            SheetRow sheet = sheets.get(grant, id, false);
            if (input == null || input.requestId() == null || !input.requestId().matches("[A-Za-z0-9-]{16,80}"))
                throw CallingRules.invalid("입력 요청을 다시 열어 주세요.");
            String hash = hash(input);
            var receipt = calling.requestReceipt(input.requestId()).orElse(null);
            if (receipt != null) {
                if (receipt.sheetId() != id || !receipt.actorId().equals(grant.accountId()) || !receipt.requestHash().equals(hash))
                    throw ApiException.conflict("ATTEMPT_REQUEST_REUSED", "이미 사용한 입력 요청입니다. 폼을 다시 열어 주세요.");
                if (calling.find(enforcer.effectiveScope(grant), receipt.callingId()).isEmpty())
                    throw ApiException.conflict("ATTEMPT_DELETED", "이미 삭제된 콜링 기록입니다. 다시 조회해 주세요.");
                return Map.of("callingId", receipt.callingId(), "item", CallingSheetService.view(sheet), "duplicate", true);
            }
            if (input.rowVersion() == null || input.rowVersion() != sheet.rowVersion())
                throw ApiException.conflict("STALE_CALLING_VERSION", "행이 변경되었습니다. 다시 조회한 뒤 입력해 주세요.");
            if (input.roundCode() == null || !input.roundCode().matches("[0-5]"))
                throw CallingRules.invalid("신규~5차 중에서 차수를 선택해 주세요.");
            LocalDate date = CallingRules.date(input.date(), true);
            if (date.getYear() < 1900 || date.getYear() > 2100) throw CallingRules.invalid("콜링 날짜를 확인해 주세요.");
            LocalTime time = CallingRules.time(input.time());
            String caller = CallingRules.mask(CallingRules.text(input.caller(), 100, "콜링자", true));
            String result = CallingRules.text(input.result(), 100, "콜링 결과", true);
            String notes = CallingRules.mask(CallingRules.text(input.notes(), 2000, "콜링 특이사항", false));
            var subject = new Subject(sheet.targetId() == null ? null : sheet.targetId().toString(), sheet.targetName(),
                    null, sheet.introducerName(), sheet.districtKey(), null,
                    sheet.foundDate() == null ? null : LocalDate.parse(sheet.foundDate()), false,
                    sheet.introducerId(), null, sheet.ageText());
            int number = Integer.parseInt(input.roundCode());
            Round round = number == 5 ? new Round(5, "5차") : new Round(number, null);
            var record = new CallingRecord(null, 0, subject, date, time, caller, round,
                    CallingRules.parseOutcome(result, false), notes.isBlank() ? null : notes);
            String callingId = calling.insert(record);
            var scope = enforcer.effectiveScope(grant);
            CallingRecord saved = calling.find(scope, callingId).orElseThrow();
            try {
                calling.linkSheetCall(new CallingRepository.SheetLink(id, callingId, input.requestId(), grant.accountId(), hash));
                // Touch the version without replacing the preserved legacy status/result. Reads derive current results from CALLING.
                var update = new CallingSheetRepository.Update(Map.of(), List.of(), List.of(), false, null, false, null);
                var sheetScope = new ScopeSpec(scope.type() == com.smoa.permission.ScopeType.ALL, scope.districts());
                var changed = sheetRepository.update(id, update, sheet.rowVersion(), sheetScope, AuditStamp.current());
                if (changed.outcome() != CallingSheetRepository.Outcome.OK)
                    throw ApiException.conflict("STALE_CALLING_VERSION", "행이 변경되었습니다. 다시 조회한 뒤 입력해 주세요.");
                return Map.of("callingId", callingId, "item", CallingSheetService.view(changed.row()), "duplicate", false);
            } catch (RuntimeException failure) {
                if (!calling.usesCanonicalSchema()) {
                    calling.undoSheetLink(callingId);
                    calling.delete(scope, saved);
                }
                throw failure;
            }
        })));
    }

    public Map<String, Object> enrich(AccessGrant grant, Map<String, Object> page) {
        if (!(page.get("items") instanceof List<?> list) || list.isEmpty()) return page;
        var scope = enforcer.effectiveScope(grant);
        var ids = list.stream().map(raw -> Long.parseLong(((Map<?, ?>)raw).get("id").toString())).toList();
        var grouped = calling.sheetCalls(scope, ids).stream().collect(java.util.stream.Collectors.groupingBy(CallingRepository.SheetCall::sheetId));
        for (Object raw : list) {
            @SuppressWarnings("unchecked") var item = (Map<String, Object>)raw;
            long id = Long.parseLong(item.get("id").toString());
            var history = grouped.getOrDefault(id, List.of()).stream().map(CallingRepository.SheetCall::record).sorted(NEWEST).toList();
            Map<String, Object> perRound = new LinkedHashMap<>();
            history.forEach(row -> perRound.putIfAbsent(code(row), view(row)));
            item.put("roundResults", perRound);
            item.put("attemptCount", history.size());
            if (!history.isEmpty()) item.put("latestAttempt", view(history.getFirst()));
        }
        return page;
    }

    @Override public SheetRow project(SheetRow row, ScopeSpec scope) {
        var dataScope = scope.unassigned() ? DataScope.allListed(scope.districts()) : DataScope.org(scope.districts());
        var history = rows(dataScope, row);
        if (history.isEmpty()) return row;
        var latest = history.getFirst();
        return row.with(Map.of(SheetField.CALL_STATUS, status(latest), SheetField.CALL_RESULT, latest.outcome().display()),
                null, false, null, false, null, row.rowVersion(), row.updatedAt());
    }

    private List<CallingRecord> rows(DataScope scope, SheetRow sheet) {
        return calling.sheetCalls(scope, List.of(sheet.id())).stream().map(CallingRepository.SheetCall::record)
                .filter(row -> Objects.equals(row.subject().district(), sheet.districtKey())).sorted(NEWEST).toList();
    }
    private static String status(CallingRecord row) { return row.round().number() == 0 ? "NEW" : row.round().label(); }
    private static String code(CallingRecord row) { return row.round().name() == null && row.round().number() == 5 ? "EXTRA" : row.round().name() != null && !"5차".equals(row.round().label()) ? row.round().label() : Integer.toString(row.round().number()); }
    private static String hash(Input input) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(JSON.writeValueAsBytes(input))); }
        catch (Exception error) { throw new IllegalStateException("콜링 요청을 확인하지 못했습니다."); }
    }
    private static Map<String, Object> view(CallingRecord row) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", row.id()); result.put("roundCode", code(row)); result.put("roundLabel", row.round().label());
        result.put("date", row.date().toString()); result.put("time", row.time() == null ? "" : row.time().toString());
        result.put("caller", CallingRules.mask(row.caller())); result.put("result", CallingRules.mask(row.outcome().display()));
        result.put("notes", Objects.toString(CallingRules.mask(row.notes()), ""));
        return result;
    }
}
