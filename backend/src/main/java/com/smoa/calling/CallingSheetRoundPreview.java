package com.smoa.calling;

import java.math.BigInteger;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;

import com.smoa.access.AccessGrant;
import com.smoa.calling.CallingRecord.Round;
import com.smoa.calling.CallingRecord.Subject;
import com.smoa.callingsheet.CallingSheetRepository;
import com.smoa.callingsheet.CallingSheetService;
import com.smoa.callingsheet.SheetRow;
import com.smoa.common.ApiException;
import com.smoa.permission.DistrictKey;
import com.smoa.scope.ScopeEnforcer;
import com.smoa.program.ProgramAction;

/** Development preview only. Links and records live in memory; no DB mapping or production route is enabled. */
@Service
@Profile("local-memory & calling-round-preview")
public class CallingSheetRoundPreview {
    public record Input(Long rowVersion, String requestId, String roundCode, String date, String time,
            String caller, String result, String notes) {}
    private record Receipt(long sheetId, String actorId, Input input, String callingId) {}
    private static final Comparator<CallingRecord> NEWEST = CallingAttempts.NEWEST
            .thenComparing(r -> new BigInteger(r.id()), Comparator.reverseOrder());
    private final CallingSheetService sheets;
    private final CallingSheetRepository sheetRepository;
    private final CallingRepository calling;
    private final ScopeEnforcer enforcer;
    private final Map<Long, List<String>> links = new LinkedHashMap<>();
    private final Map<String, Receipt> receipts = new LinkedHashMap<>();

    public CallingSheetRoundPreview(CallingSheetService sheets, CallingSheetRepository sheetRepository,
            CallingRepository calling, ScopeEnforcer enforcer) {
        this.sheets = sheets;
        this.sheetRepository = sheetRepository;
        this.calling = calling;
        this.enforcer = enforcer;
    }

    public boolean canWrite(AccessGrant grant) {
        return grant.canAll("callingSheet", ProgramAction.ACCESS, ProgramAction.READ, ProgramAction.WRITE)
                && grant.canAll("callingManage", ProgramAction.ACCESS, ProgramAction.READ, ProgramAction.WRITE);
    }

    public synchronized List<Map<String, Object>> history(AccessGrant grant, long id) {
        sheets.get(grant, id, false); // Scope and read permission are checked even when there are no links.
        return rows(grant, id).stream().map(CallingSheetRoundPreview::view).toList();
    }

    public synchronized Map<String, Object> save(AccessGrant grant, long id, Input input) {
        if (!canWrite(grant)) throw ApiException.forbidden("ACCESS_DENIED", "콜링시트와 콜링 관리의 쓰기 권한이 필요합니다.");
        return sheetRepository.executeBatch(() -> calling.serialized(() -> {
            SheetRow sheet = sheets.get(grant, id, false);
            if (input == null || input.requestId() == null || !input.requestId().matches("[A-Za-z0-9-]{16,80}"))
                throw CallingRules.invalid("입력 요청을 다시 열어 주세요.");
            Receipt receipt = receipts.get(input.requestId());
            if (receipt != null) {
                if (receipt.sheetId() != id || !receipt.actorId().equals(grant.accountId()) || !receipt.input().equals(input))
                    throw ApiException.conflict("ATTEMPT_REQUEST_REUSED", "이미 사용한 입력 요청입니다. 폼을 다시 열어 주세요.");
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
            var key = DistrictKey.valid(sheet.regionCode(), sheet.districtCode())
                    ? new DistrictKey(sheet.regionCode(), sheet.districtCode()) : null;
            var subject = new Subject(sheet.targetId() == null ? null : sheet.targetId().toString(), sheet.targetName(),
                    null, sheet.introducerName(), key, null,
                    sheet.foundDate() == null ? null : LocalDate.parse(sheet.foundDate()), false);
            int number = Integer.parseInt(input.roundCode());
            Round round = number == 5 ? new Round(5, "5차") : new Round(number, null);
            var record = new CallingRecord(null, 0, subject, date, time, caller, round,
                    CallingRules.parseOutcome(result, false), notes.isBlank() ? null : notes);
            String callingId = calling.insert(record);
            CallingRecord saved = calling.find(enforcer.effectiveScope(grant), callingId).orElseThrow();
            var candidates = new ArrayList<>(rows(grant, id));
            candidates.add(saved);
            CallingRecord latest = candidates.stream().min(NEWEST).orElseThrow();
            Map<String, Object> patch = new LinkedHashMap<>();
            patch.put("rowVersion", sheet.rowVersion());
            patch.put("callResult", latest.outcome().display());
            patch.put("callStatus", latest.round().number() == 0 ? "NEW" : latest.round().label());
            try {
                sheet = sheets.update(grant, id, patch);
            } catch (RuntimeException failure) {
                calling.delete(enforcer.effectiveScope(grant), saved); // Memory writes have no database rollback.
                throw failure;
            }
            links.computeIfAbsent(id, ignored -> new ArrayList<>()).add(callingId);
            receipts.put(input.requestId(), new Receipt(id, grant.accountId(), input, callingId));
            return Map.of("callingId", callingId, "item", CallingSheetService.view(sheet), "duplicate", false);
        }));
    }

    public synchronized Map<String, Object> enrich(AccessGrant grant, Map<String, Object> page) {
        Object items = page.get("items");
        if (items instanceof List<?> list) for (Object raw : list) {
            @SuppressWarnings("unchecked") var item = (Map<String, Object>) raw;
            long id = Long.parseLong(item.get("id").toString());
            var history = rows(grant, id);
            Map<String, Object> perRound = new LinkedHashMap<>();
            history.forEach(row -> perRound.putIfAbsent(code(row), view(row)));
            item.put("roundResults", perRound);
            item.put("attemptCount", history.size());
            if (!history.isEmpty()) {
                var latest = history.getFirst();
                item.put("latestAttempt", view(latest));
                item.put("callResult", latest.outcome().display());
                item.put("callStatus", latest.round().number() == 0 ? "NEW" : latest.round().label());
            }
        }
        return page;
    }

    private List<CallingRecord> rows(AccessGrant grant, long id) {
        var scope = enforcer.effectiveScope(grant);
        return links.getOrDefault(id, List.of()).stream().map(key -> calling.find(scope, key))
                .flatMap(java.util.Optional::stream).sorted(NEWEST).toList();
    }

    private static String code(CallingRecord row) { return Integer.toString(row.round().number()); }

    private static Map<String, Object> view(CallingRecord row) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", row.id());
        result.put("roundCode", code(row));
        result.put("roundLabel", row.round().label());
        result.put("date", row.date().toString());
        result.put("time", row.time() == null ? "" : row.time().toString());
        result.put("caller", CallingRules.mask(row.caller()));
        result.put("result", CallingRules.mask(row.outcome().display()));
        result.put("notes", Objects.toString(CallingRules.mask(row.notes()), ""));
        return result;
    }
}
