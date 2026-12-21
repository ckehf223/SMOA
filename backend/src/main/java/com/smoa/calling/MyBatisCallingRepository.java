package com.smoa.calling;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Repository;

import com.smoa.audit.AuditStamp;
import com.smoa.calling.CallingRecord.Outcome;
import com.smoa.calling.CallingRecord.Round;
import com.smoa.calling.CallingRecord.Subject;
import com.smoa.config.LibraryContext;
import com.smoa.module.mapper.CallingMapper;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.ScopeType;

@Repository
@Profile({"local", "prod"})
class MyBatisCallingRepository implements CallingRepository {
    private static final DateTimeFormatter COMPACT_DATE = DateTimeFormatter.BASIC_ISO_DATE;
    private static final DateTimeFormatter MINUTE_CLOCK = DateTimeFormatter.ofPattern("HHmm");
    private static final DateTimeFormatter SECOND_CLOCK = DateTimeFormatter.ofPattern("HHmmss");

    private final CallingMapper mapper;
    private final RecordsMapper records;
    private final LibraryContext library;

    MyBatisCallingRepository(CallingMapper mapper, RecordsMapper records, LibraryContext library) {
        this.mapper = mapper;
        this.records = records;
        this.library = library;
    }

    @Override
    public List<SheetCall> sheetCalls(DataScope dataScope, List<Long> ids) {
        if (ids.isEmpty()) return List.of();
        var params = scope(dataScope);
        params.put("sheetIds", ids);
        return mapper.selectSheetCalls(params).stream().map(r -> new SheetCall(((Number)r.get("sheetId")).longValue(),
                row(r), value(r, "actorId"), value(r, "callerEmployeeId"))).toList();
    }

    @Override public Optional<SheetLink> requestReceipt(String requestId) {
        var row = mapper.selectSheetRequest(requestId);
        return row == null ? Optional.empty() : Optional.of(new SheetLink(((Number)row.get("sheetId")).longValue(),
                value(row, "callingId"), requestId, value(row, "actorId"), value(row, "requestHash")));
    }
    @Override public Optional<Long> linkedSheet(String callingId) { return Optional.ofNullable(mapper.selectLinkedSheet(callingId)); }
    @Override public void linkSheetCall(SheetLink link) {
        if (mapper.insertSheetLink(Map.of("callingId",link.callingId(),"sheetId",link.sheetId(),"requestId",link.requestId(),
                "actorId",link.actorId(),"requestHash",link.requestHash(),"sysAt",AuditStamp.current().utcNow())) != 1)
            throw new IllegalStateException("콜링시트 기록 연결을 저장하지 못했습니다.");
    }

    @Override
    public List<CallingRecord> select(DataScope scope, Range range, int limit) {
        var params = scope(scope);
        params.put("from", compact(range.from()));
        params.put("to", compact(range.to()));
        params.put("region", range.regionCode());
        params.put("district", range.districtCode());
        params.put("limit", limit);
        return mapper.selectCallingRecords(params).stream().map(MyBatisCallingRepository::row).toList();
    }

    @Override
    public List<Option> options(DataScope scope) {
        return mapper.selectCallingOptions(scope(scope)).stream()
                .map(r -> new Option(value(r, "caller"), round(r), outcome(r).display())).toList();
    }

    @Override
    public Optional<CallingRecord> find(DataScope scope, String id) {
        var params = scope(scope);
        params.put("id", id);
        return Optional.ofNullable(mapper.selectCallingRecord(params)).map(MyBatisCallingRepository::row);
    }

    @Override
    public boolean usesCanonicalSchema() {
        return true;
    }

    @Override
    public List<Subject> subjects(DataScope scope, String id, String query, LocalDate day, int limit) {
        var params = scope(scope);
        var columns = mapper.subjectColumns();
        params.put("scopeCodes", enabled(columns, "scopeCodes"));
        params.put("introName", enabled(columns, "introName"));
        params.put("districtName", enabled(columns, "districtName"));
        params.put("id", id);
        params.put("query", query == null ? null : "%" + query.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%");
        params.put("day", compact(day));
        params.put("limit", limit);
        return mapper.selectCallingSubjects(params).stream().map(MyBatisCallingRepository::subject).toList();
    }

    @Override
    public int weekStart() {
        String value = mapper.selectCallingWeekStart(library.id());
        if (value == null) return 0;
        var weekday = java.util.regex.Pattern.compile("^\\s*\\\"?([0-6])\\\"?\\s*$").matcher(value);
        return weekday.matches() ? Integer.parseInt(weekday.group(1)) : 0;
    }

    @Override
    public void lock() {
        records.lockBusinessWrites(library.id(), AuditStamp.current());
    }

    @Override
    public String insert(CallingRecord record) {
        var params = fields(record);
        if (mapper.insertCallingRecord(params) != 1 || params.get("id") == null) {
            throw new IllegalStateException("콜링 기록을 저장하지 못했습니다.");
        }
        return params.get("id").toString();
    }

    @Override
    public boolean update(DataScope scope, CallingRecord record, boolean replaceSubject) {
        var params = scope(scope);
        params.putAll(fields(record));
        params.put("id", record.id());
        params.put("expectedVersion", record.rowVersion());
        params.put("replaceSubject", replaceSubject);
        return mapper.updateCallingRecord(params) == 1;
    }

    @Override
    public boolean delete(DataScope scope, CallingRecord record) {
        var params = scope(scope);
        params.put("id", record.id());
        params.put("expectedVersion", record.rowVersion());
        return mapper.deleteCallingRecord(params) == 1;
    }

    private static Map<String, Object> scope(DataScope dataScope) {
        Map<String, Object> params = new HashMap<>();
        params.put("all", dataScope.unrestricted());
        params.put("unassigned", dataScope.type() == ScopeType.ALL);
        params.put("districts", dataScope.districts().stream().sorted()
                .map(key -> Map.of("regionCode", key.regionCode(), "districtCode", key.districtCode())).toList());
        return params;
    }

    private Map<String, Object> fields(CallingRecord record) {
        Map<String, Object> params = new HashMap<>();
        Subject subject = record.subject();
        DistrictKey key = subject.district();
        String date = compact(record.date());
        var callerIds = mapper.selectCallerEmployees(Map.of("caller", record.caller(), "date", date));
        params.put("personId", subject.id());
        params.put("personName", subject.name());
        params.put("introducer", subject.introducer());
        params.put("introducerId", subject.introducerId());
        params.put("regionCode", key == null ? null : key.regionCode());
        params.put("districtCode", key == null ? null : key.districtCode());
        params.put("reportedDistrict", subject.reportedDistrict());
        params.put("foundDate", compact(subject.foundDate()));
        params.put("date", date);
        LocalTime time = record.time();
        params.put("time", time == null ? null : time.format(time.getSecond() == 0 ? MINUTE_CLOCK : SECOND_CLOCK));
        params.put("caller", record.caller());
        params.put("callerId", callerIds.size() == 1 ? callerIds.getFirst() : null);
        params.put("roundCode", roundCode(record.round()));
        params.put("roundName", record.round().label());
        params.put("result", record.outcome().result());
        params.put("resultRaw", record.outcome().display());
        params.put("notes", record.notes());
        AuditStamp stamp = AuditStamp.current();
        params.put("sysUserId", stamp.userId());
        params.put("sysIp", stamp.ip());
        params.put("sysAt", stamp.utcNow());
        return params;
    }

    private static Subject subject(Map<String, Object> row) {
        String region = value(row, "regionCode");
        String district = value(row, "districtCode");
        var key = DistrictKey.valid(region, district) ? new DistrictKey(region, district) : null;
        String id = value(row, "personId");
        return new Subject(id, value(row, "personName"), id, value(row, "introducer"), key, value(row, "className"),
                date(row, "foundDate"), false, value(row, "introducerId"), value(row, "reportedDistrict"), value(row, "targetAge"));
    }

    private static Outcome outcome(Map<String,Object> row) {
        String result = value(row, "result");
        String raw = value(row, "resultRaw");
        if ((result==null || result.isBlank()) && (raw==null || raw.isBlank())) return new Outcome("기타","",null);
        if (raw!=null && raw.isBlank()) raw=null;
        boolean known = result != null && CallingRules.RESULTS.contains(result);
        String canonical = known ? result : "기타";
        if (raw == null && !known) raw = result;
        boolean hasSourceResult = raw != null && !raw.equals(canonical);
        return new Outcome(canonical, hasSourceResult && canonical.equals("기타") ? raw : null,
                hasSourceResult && !canonical.equals("기타") ? raw : null);
    }

    static CallingRecord row(Map<String, Object> row) {
        String clock = value(row, "callTime");
        LocalTime time = clock == null || clock.isBlank() ? null
                : LocalTime.parse(clock, clock.length() == 4 ? MINUTE_CLOCK : SECOND_CLOCK);
        return new CallingRecord(value(row, "id"), ((Number) row.get("rowVersion")).longValue(), subject(row),
                date(row, "callDate"), time, value(row, "caller"), round(row), outcome(row), value(row, "notes"));
    }

    private static Round round(Map<String, Object> row) {
        String code = value(row, "roundCode");
        if (com.smoa.callingsheet.RoundEntry.sameDay(code))
            return new Round(5, com.smoa.callingsheet.RoundEntry.SAME_DAY_LABEL);
        if ("EXTRA".equals(code)) return new Round(5, null);
        if ("5".equals(code)) return new Round(5, "5차");
        if (code != null && code.matches("[0-4]")) return new Round(Integer.parseInt(code), null);
        String raw = value(row, "roundName");
        return raw != null && !raw.isBlank() ? CallingRules.parseRound(raw, false)
                : new Round(5, CallingRules.mask(code));
    }

    private static String roundCode(Round round) {
        if (com.smoa.callingsheet.RoundEntry.sameDay(round.name()))
            return com.smoa.callingsheet.RoundEntry.SAME_DAY_CODE;
        if (round.name() == null) return round.number() == 5 ? "EXTRA" : Integer.toString(round.number());
        if ("5차".equals(round.name())) return "5";
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(CallingRules.searchKey(round.name()).getBytes(StandardCharsets.UTF_8));
            return "U" + HexFormat.of().formatHex(digest).substring(0, 19);
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException("SHA-256 unavailable", impossible);
        }
    }

    private static boolean enabled(Map<String, Object> row, String key) {
        Object value = row.get(key);
        return Boolean.TRUE.equals(value) || value instanceof Number number && number.intValue() == 1;
    }

    private static String compact(LocalDate date) {
        return date == null ? null : date.format(COMPACT_DATE);
    }

    private static LocalDate date(Map<String, Object> row, String key) {
        String value = value(row, key);
        return value == null || value.isBlank() ? null : LocalDate.parse(value, COMPACT_DATE);
    }

    private static String value(Map<String, Object> row, String key) {
        var value = row.get(key);
        return value == null ? null : value.toString();
    }
}
