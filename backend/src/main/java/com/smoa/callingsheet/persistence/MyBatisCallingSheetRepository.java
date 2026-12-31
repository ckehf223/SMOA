package com.smoa.callingsheet.persistence;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.LongFunction;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.audit.AuditStamp;
import com.smoa.callingsheet.CallingSheetRepository;
import com.smoa.callingsheet.PhoneMasker;
import com.smoa.callingsheet.RoundEntry;
import com.smoa.callingsheet.ScopeSpec;
import com.smoa.callingsheet.SheetField;
import com.smoa.callingsheet.SheetQuery;
import com.smoa.callingsheet.SheetRow;
import com.smoa.common.ApiException;

@Repository
@Profile({"local", "prod"})
public class MyBatisCallingSheetRepository implements CallingSheetRepository {
    @Override
    public Optional<Lookup> selfMember(String accountId, String name, ScopeSpec scope) {
        String id = mapper.selectAccountEmployeeId(accountId);
        if (id != null && !id.isBlank()) return member(id, scope);
        return CallingSheetRepository.super.selfMember(accountId, name, scope);
    }
    private static final int ROUND_PAGE_SIZE = 500;
    private static final ZoneId KOREA = ZoneId.of("Asia/Seoul");
    private final CallingSheetMapper mapper;

    public MyBatisCallingSheetRepository(CallingSheetMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public Set<Long> assignmentDuplicates(List<Long> ids) {
        return ids.isEmpty() ? Set.of() : Set.copyOf(mapper.selectAssignmentDuplicates(ids));
    }

    @Override
    public List<RoundEntry> mergedAssignments(long id, String code) {
        return mapper.selectMergedAssignments(id, code).stream().map(r -> new RoundEntry(code,
                RoundEntry.defaultLabel(code), null, PhoneMasker.maskForDisplay(str(r, "callerName")),
                null, str(r, "assignedAt"))).toList();
    }

    @Override
    public Map<Long, WorksheetSecret> worksheetSecrets(List<Long> ids, ScopeSpec scope) {
        Map<Long, WorksheetSecret> result = new HashMap<>();
        if (ids.isEmpty()) return result;
        for (var row : mapper.selectWorksheetSecrets(ids, scope.unassigned(), scope.districtPairs())) {
            result.put(num(row.get("id")), new WorksheetSecret(str(row, "phoneEnc"), str(row, "applicationId"),
                    str(row, "detailEnc"), str(row, "notionSourceEnc")));
        }
        return result;
    }

    @Override
    public String libraryId() {
        return "SYSTEM";
    }

    @Override
    public boolean assignmentOnly() {
        return true;
    }

    @Override
    @Transactional(readOnly = true)
    public Page search(SheetQuery query, ScopeSpec scope) {
        Map<String, Object> filters = filters(query);
        var districts = scope.districtPairs();
        var rows = mapper.selectSheets(filters, scope.unassigned(), districts, query.offset(), query.size());
        // A page past the end has no row to carry the window count.
        if (rows.isEmpty()) return new Page(List.of(),
                query.offset() == 0 ? 0 : mapper.countSheets(filters, scope.unassigned(), districts));
        long count = num(rows.getFirst().get("pageTotal"));
        return new Page(withRounds(rows, scope).stream().map(row -> row.withProgressStatus(query.notion())).toList(), count);
    }

    @Override
    @Transactional(readOnly = true)
    public long count(SheetQuery query, ScopeSpec scope) {
        return mapper.countSheets(filters(query), scope.unassigned(), scope.districtPairs());
    }

    @Override
    @Transactional(readOnly = true)
    public List<PendingCaller> pendingCallers(SheetQuery pending, ScopeSpec scope) {
        return mapper.selectPendingCallers(Map.of("notion", pending.notion()), scope.unassigned(), scope.districtPairs())
                .stream().map(row -> new PendingCaller(str(row,"callerKey"), str(row,"callerName"), num(row.get("cnt"))))
                .toList();
    }

    @Override
    @Transactional(readOnly = true)
    public List<SheetRow> findAll(SheetQuery query, ScopeSpec scope, int max) {
        if (max <= 0) return List.of();
        var rows = mapper.selectSheets(filters(query), scope.unassigned(), scope.districtPairs(), 0, max);
        return withRounds(rows, scope).stream().map(row -> row.withProgressStatus(query.notion())).toList();
    }

    @Override
    @Transactional(readOnly = true)
    public Stats stats(SheetQuery query, ScopeSpec scope) {
        Map<String, Object> filters = filters(query);
        var districts = scope.districtPairs();
        var summary = mapper.selectStatsSummary(filters, scope.unassigned(), districts);
        var byStatus = mapper.selectStatsByStatus(filters, scope.unassigned(), districts).stream()
                .map(row -> new Count(str(row, "labelValue"), num(row.get("cnt")))).toList();
        var byDistrict = mapper.selectStatsByDistrict(filters, scope.unassigned(), districts).stream()
                .map(row -> new DistrictCount(str(row, "regionCode"), str(row, "districtCode"), num(row.get("cnt")))).toList();
        var byResult = mapper.selectStatsByResult(filters, scope.unassigned(), districts).stream()
                .map(row -> new Count(str(row, "labelValue"), num(row.get("cnt")))).toList();
        return new Stats(num(summary.get("total")), num(summary.get("unassigned")), num(summary.get("manpik")),
                byStatus, byDistrict, byResult);
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<SheetRow> find(long id, ScopeSpec scope, boolean includeDeleted) {
        var row = mapper.selectSheetById(id, scope.unassigned(), scope.districtPairs(), includeDeleted);
        return row == null || row.isEmpty() ? Optional.empty() : Optional.of(withRounds(List.of(row), scope).getFirst());
    }

    @Override
    @Transactional(readOnly = true)
    public List<Count> columnValues(SheetQuery query, ScopeSpec scope, com.smoa.callingsheet.SheetColumnFilter column, String search, int limit) {
        return mapper.selectColumnValues(filters(query),scope.unassigned(),scope.districtPairs(),column.sql(),like(search),limit)
                .stream().map(r -> new Count(str(r,"value"),num(r.get("cnt")))).toList();
    }

    @Override
    public Result update(long id, Update update, long expectedVersion, ScopeSpec scope, AuditStamp stamp) {
        if (update.phoneChange() || update.changes().keySet().stream()
                .anyMatch(field -> field != SheetField.ASSIGNED_USER_ID && field != SheetField.NOTES
                        && field != SheetField.MANPIK_INFO && field != SheetField.MANPIK_CONFIRMED_AT
                        && field != SheetField.CALL_STATUS && field != SheetField.CALL_RESULT)) {
            throw unsupported();
        }
        Map<String, Object> values = writeParams(stamp);
        values.put("id", id);
        values.put("expectedVersion", expectedVersion);
        values.put("scopeUnassigned", scope.unassigned());
        values.put("districts", scope.districtPairs());
        update.changes().forEach((field, value) -> values.put(field.key(), value));
        values.put("changed", update.changes().keySet().stream().map(SheetField::key).toList());
        values.put("sourceChange", update.sourceChange());
        values.put("sourceEnc", update.sourceEnc());
        if (mapper.updateSheet(values) != 1) {
            return find(id, scope, false).isPresent() ? Result.of(Outcome.CONFLICT) : Result.of(Outcome.NOT_FOUND);
        }
        update.roundRemovals().forEach(code -> mapper.deleteRound(id, code));
        update.roundUpserts().forEach(round -> saveRound(id, round, stamp));
        return Result.ok(find(id, scope, false)
                .orElseThrow(() -> new IllegalStateException("저장한 콜링시트 행을 확인하지 못했습니다.")));
    }

    @Override
    @Transactional
    public boolean changeAssignmentDates(long id, Map<String, java.time.LocalDateTime> byRoundUtc,
            long expectedVersion, ScopeSpec scope, AuditStamp stamp) {
        var values = writeParams(stamp);
        values.put("id", id);
        values.put("scopeUnassigned", scope.unassigned());
        values.put("districts", scope.districtPairs());
        values.put("expectedVersion", expectedVersion);
        values.put("changed", List.of());
        if (mapper.updateSheet(values) != 1) return false;
        for (var change : byRoundUtc.entrySet()) {
            values.put("code", change.getKey());
            values.put("assignedUtc", change.getValue());
            if (mapper.changeAssignmentDate(values) != 1)
                throw ApiException.conflict("ASSIGNMENT_CHANGED", "배분이 바뀌었습니다. 배분 내역을 다시 확인하세요.");
        }
        return true;
    }

    @Override
    public List<String> distinctValues(String field, ScopeSpec scope, int limit) {
        return switch (field) {
            case "callStatus" -> mapper.selectDistinctStatuses(scope.unassigned(), scope.districtPairs(), limit);
            case "callResult" -> mapper.selectDistinctResults(scope.unassigned(), scope.districtPairs(), limit);
            default -> throw new IllegalArgumentException("지원하지 않는 콜링시트 필드입니다.");
        };
    }

    @Override
    public SheetRow insert(NewSheet sheet, LongFunction<Secrets> sealer, AuditStamp stamp) {
        var values = writeParams(stamp);
        sheet.values().forEach((field, value) -> values.put(field.key(), value));
        if (mapper.insertManualSheet(values) != 1 || !(values.get("id") instanceof Number key))
            throw new IllegalStateException("콜링시트 행을 등록하지 못했습니다.");
        long id = key.longValue();
        var secret = sealer.apply(id);
        if (secret.phone() != null || secret.sourceEnc() != null) {
            values.put("phoneEnc", secret.phone() == null ? null : secret.phone().envelope());
            values.put("phoneLast4", secret.phone() == null ? null : secret.phone().last4());
            values.put("sourceEnc", secret.sourceEnc());
            if (mapper.attachManualSecrets(values) != 1) throw new IllegalStateException("콜링시트 연락처를 저장하지 못했습니다.");
        }
        sheet.rounds().forEach(round -> saveRound(id, round, stamp));
        String region = (String)values.get("regionCode"), district = (String)values.get("districtCode");
        ScopeSpec scope = region == null ? new ScopeSpec(true, java.util.Set.of()) :
                new ScopeSpec(false, java.util.Set.of(new com.smoa.permission.DistrictKey(region, district)));
        return find(id, scope, false).orElseThrow();
    }

    @Override
    public Result setDeleted(long id, boolean deleted, long expectedVersion, ScopeSpec scope, AuditStamp stamp) {
        var row = mapper.selectSheetById(id, scope.unassigned(), scope.districtPairs(), true);
        if (row == null || row.isEmpty() || flag(row.get("deleted")) == deleted) return Result.of(Outcome.NOT_FOUND);
        if (num(row.get("rowVersion")) != expectedVersion) return Result.of(Outcome.CONFLICT);
        var values = writeParams(stamp);
        values.put("id", id); values.put("expectedVersion", expectedVersion);
        values.put("scopeUnassigned", scope.unassigned()); values.put("districts", scope.districtPairs());
        values.put("includeDeleted", true); values.put("wasDeleted", !deleted);
        values.put("sourceEnc", CallingSheetTrash.mark(str(row,"sourceEnc"),deleted,stamp));
        if (mapper.setDeleted(values) != 1)
            return find(id,scope,true).isPresent() ? Result.of(Outcome.CONFLICT) : Result.of(Outcome.NOT_FOUND);
        return Result.ok(find(id,scope,true).orElseThrow(() -> new IllegalStateException("처리한 콜링시트를 확인하지 못했습니다.")));
    }

    @Override
    public boolean targetVisible(long targetId, ScopeSpec scope) {
        throw unsupported();
    }

    @Override
    public List<Lookup> targets(String q, ScopeSpec scope, int limit) {
        throw unsupported();
    }

    @Override
    public List<Lookup> members(String q, ScopeSpec scope, int limit) {
        return mapper.selectMembers(like(q), null, rosterDate(), scope.unassigned(), scope.districtPairs(), limit)
                .stream().map(MyBatisCallingSheetRepository::toLookup).toList();
    }

    @Override
    public Optional<Lookup> member(String employeeId, ScopeSpec scope) {
        long id;
        try {
            id = Long.parseLong(employeeId);
        } catch (NumberFormatException invalidId) {
            return Optional.empty();
        }
        if (id < 1) return Optional.empty();
        return mapper.selectMembers(null, id, rosterDate(), scope.unassigned(), scope.districtPairs(), 1)
                .stream().findFirst().map(MyBatisCallingSheetRepository::toLookup);
    }

    private static String rosterDate() {
        return LocalDate.now(KOREA).format(DateTimeFormatter.BASIC_ISO_DATE);
    }

    private static Lookup toLookup(Map<String, Object> row) {
        return new Lookup(str(row, "id"), str(row, "name"), str(row, "code"),
                str(row, "regionCode"), str(row, "districtCode"));
    }

    @Override
    public void appendAudit(AuditEntry entry, AuditStamp stamp) {
        throw unsupported();
    }

    private static ApiException unsupported() {
        return ApiException.notConnected("DB 콜링시트에서는 신규 등록, 담당·회차 배정, 만픽 정보·날짜와 특이사항 편집을 지원합니다.");
    }

    private static Map<String, Object> writeParams(AuditStamp stamp) {
        Map<String, Object> values = new HashMap<>();
        values.put("sysUserId", stamp.userId());
        values.put("sysIp", stamp.ip());
        values.put("sysAt", stamp.utcNow());
        return values;
    }

    private void saveRound(long id, RoundEntry round, AuditStamp stamp) {
        Map<String, Object> values = writeParams(stamp);
        values.put("sheetId", id);
        values.put("code", round.code());
        values.put("callerUserId", round.callerUserId());
        values.put("callerEmployeeId", round.callerEmployeeId() == null ? null : Long.valueOf(round.callerEmployeeId()));
        values.put("callerName", round.callerName() == null ? "" : round.callerName());
        mapper.upsertRound(values);
    }

    private List<SheetRow> withRounds(List<Map<String, Object>> rows, ScopeSpec scope) {
        List<Long> ids = rows.stream().map(row -> num(row.get("id"))).toList();
        Map<Long, List<RoundEntry>> rounds = new HashMap<>();
        for (int from = 0; from < ids.size(); from += ROUND_PAGE_SIZE) {
            List<Long> slice = ids.subList(from, Math.min(from + ROUND_PAGE_SIZE, ids.size()));
            // IDs came from an already-authorized parent read, including writable trash/detail views.
            for (Map<String, Object> round : mapper.selectRounds(slice, scope.unassigned(), scope.districtPairs(), true)) {
                long id = num(round.get("sheetId"));
                String code = str(round, "code");
                String label = str(round, "label");
                rounds.computeIfAbsent(id, ignored -> new ArrayList<>()).add(new RoundEntry(code,
                        label == null ? RoundEntry.defaultLabel(code) : label, str(round, "callerUserId"),
                        str(round, "callerName"), str(round, "callerEmployeeId"), str(round,"assignedAt")));
            }
        }
        return rows.stream().map(row -> toSheet(row, rounds.get(num(row.get("id"))))).toList();
    }

    private static SheetRow toSheet(Map<String, Object> r, List<RoundEntry> rounds) {
        Long targetId = r.get("targetId") == null ? null : num(r.get("targetId"));
        var region = str(r, "securityRegionCode");
        var district = str(r, "securityDistrictCode");
        var stored = r.containsKey("securityRegionCode") ? new SheetRow.StoredScope(
                com.smoa.permission.DistrictKey.valid(region, district)
                        ? new com.smoa.permission.DistrictKey(region, district) : null) : null;
        var row = new SheetRow(num(r.get("id")), targetId, str(r, "callStatus"), str(r, "foundDate"), str(r, "callResult"),
                str(r, "targetName"), str(r, "introducerId"), str(r, "introducerName"),
                str(r, "regionCode"), str(r, "districtCode"), str(r, "sexCode"), str(r, "ageText"), str(r, "residence"),
                str(r, "preferredPlace"), str(r, "notes"), str(r, "consultTopic"), str(r, "manpikConfirmedAt"),
                str(r, "manpikInfo"), str(r, "assignedUserId"), PhoneMasker.mask(str(r, "assignedUserName")).text(),
                str(r, "phoneLast4"),
                rounds, num(r.get("rowVersion")), flag(r.get("deleted")), str(r, "createdAt"), str(r, "updatedAt"), str(r, "sourceEnc"),
                PhoneMasker.maskForDisplay(str(r, "applicationRemarks")), str(r, "linkedRound"), stored);
        if (r.containsKey("securityRegionCode")) row = com.smoa.callingsheet.SheetLocalEdits.securitySnapshot(row,
                str(r, "securityRegionCode"), str(r, "securityDistrictCode"));
        return com.smoa.callingsheet.SheetLocalEdits.apply(row);
    }

    private static Map<String, Object> filters(SheetQuery q) {
        Map<String, Object> filters = new HashMap<>();
        filters.put("notion", q.notion());
        filters.put("qLike", like(q.q()));
        filters.put("targetNameLike",like(q.targetName()));
        filters.put("introducerNameLike",like(q.introducerName()));
        filters.put("qLast4", q.q() != null && q.q().matches("[0-9]{4}") ? q.q() : null);
        filters.put("regionCode", q.regionCode());
        filters.put("districtCode", q.districtCode());
        filters.put("callStatus", q.callStatus());
        filters.put("callResultLike", like(q.callResult()));
        filters.put("foundFrom", q.foundFrom());
        filters.put("foundTo", q.foundTo());
        filters.put("createdFrom", q.createdFromUtc());
        filters.put("assignedUserId", q.assignedUserId());
        filters.put("assigned", q.assigned());
        filters.put("manpik", q.manpik());
        filters.put("roundCode", q.roundCode());
        filters.put("roundState", q.roundState());
        filters.put("phoneLast4", q.phoneLast4());
        filters.put("sort", q.sort());
        filters.put("desc", q.desc());
        filters.put("trash", q.trash());
        var assignment = q.assignment();
        filters.put("assignmentActive", assignment.active());
        filters.put("assignmentHistory", assignment.history());
        filters.put("pending", assignment.pending());
        filters.put("pendingCaller", assignment.pendingCaller());
        if (assignment.history()) {
            filters.put("historyFrom", assignment.fromIso());
            filters.put("historyUntil", assignment.untilIso());
        }
        filters.put("callerEmployeeId", assignment.employeeId());
        filters.put("mineUserId", assignment.userId());
        filters.put("assignedFrom", assignment.fromUtc());
        filters.put("assignedUntil", assignment.untilUtc());
        filters.put("columns", q.columns().stream().map(com.smoa.callingsheet.SheetColumnFilter::sql).toList());
        filters.put("rules", q.rules().sql());
        filters.put("sortBy", q.sortBy().stream().map(com.smoa.callingsheet.SheetSort::sql).toList());
        return filters;
    }

    private static String like(String q) {
        return q == null ? null : "%" + q.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%";
    }

    private static String str(Map<String, Object> row, String key) {
        Object value = row.get(key);
        return value == null ? null : value.toString();
    }

    private static long num(Object value) {
        return ((Number) value).longValue();
    }
    private static boolean flag(Object value) {
        return Boolean.TRUE.equals(value) || value instanceof Number number && number.intValue() != 0;
    }
}
