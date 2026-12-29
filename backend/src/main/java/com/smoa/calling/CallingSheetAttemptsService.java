package com.smoa.calling;

import java.math.BigInteger;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Supplier;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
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
            String caller, String result, String notes) {
        public Input { roundCode = RoundEntry.canonicalCode(roundCode); }
    }
    public record EditInput(Long rowVersion, String roundCode, String callingId, Long callingVersion,
            String date, String time, String caller, String result, String notes) {
        public EditInput { roundCode = RoundEntry.canonicalCode(roundCode); }
    }
    public record ResetInput(Long rowVersion, String roundCode, String revision) {
        public ResetInput { roundCode = RoundEntry.canonicalCode(roundCode); }
    }
    public record Pending(String action, String roundCode, String requestId, String callingId, Long callingVersion,
            String revision, String date, String time, String caller, String result, String notes,
            @JsonInclude(JsonInclude.Include.NON_NULL) Details details) {
        public Pending(String action, String roundCode, String requestId, String callingId, Long callingVersion,
                String revision, String date, String time, String caller, String result, String notes) {
            this(action,roundCode,requestId,callingId,callingVersion,revision,date,time,caller,result,notes,null);
        }
        public Pending { roundCode = RoundEntry.canonicalCode(roundCode); }
    }
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Details(String preferredPlace, String schoolWork, String mbti, String meetingDate, String meetingTime) {
        public Details {
            preferredPlace = CallingRules.mask(CallingRules.text(preferredPlace, 200, "선호 장소", false));
            schoolWork = CallingRules.mask(CallingRules.text(schoolWork, 200, "학교/직장정보", false));
            mbti = CallingRules.mask(CallingRules.text(mbti, 30, "MBTI", false));
            if (meetingDate != null && !meetingDate.isEmpty()) {
                var date = CallingRules.date(meetingDate, true);
                if (date.getYear() < 1900 || date.getYear() > 2100) throw CallingRules.invalid("만남 일자를 확인하세요.");
                meetingDate = date.toString();
            }
            if (meetingTime != null && !meetingTime.isEmpty() && !meetingTime.matches("([01][0-9]|2[0-3]):[0-5][0-9]"))
                throw CallingRules.invalid("만남 시간을 확인하세요.");
        }
        boolean empty() {
            return preferredPlace.isEmpty() && schoolWork.isEmpty() && mbti.isEmpty()
                    && (meetingDate == null || meetingDate.isEmpty()) && (meetingTime == null || meetingTime.isEmpty());
        }

        static Details read(JsonNode value) {
            return new Details(value.path("preferredPlace").asText(""), value.path("schoolWork").asText(""),
                    value.path("mbti").asText(""), value.path("meetingDate").asText(null), value.path("meetingTime").asText(null));
        }

        Details preserveSchedule(JsonNode previous) {
            // Older clients omit both keys. Empty strings explicitly clear a field.
            return new Details(preferredPlace, schoolWork, mbti,
                    meetingDate == null ? previous.path("meetingDate").asText(null) : meetingDate,
                    meetingTime == null ? previous.path("meetingTime").asText(null) : meetingTime);
        }
        @Override public String toString() { return "Details[private]"; }
    }
    private static final String DETAIL_KEY = "_callDetails";
    public record CallerCorrection(String action, Long id, Long rowVersion, String roundCode, String callerEmployeeId,
            String callingId, Long callingVersion, String time, String result, String notes, Details details) {}
    public record BundleRow(Long id, Long rowVersion, Map<String,Object> fields,
            List<Map<String,Object>> rounds, List<Pending> attempts) {}
    private static final Comparator<CallingRecord> NEWEST = CallingAttempts.NEWEST
            .thenComparing(r -> new BigInteger(r.id()), Comparator.reverseOrder());
    private static final ObjectMapper JSON = new ObjectMapper();
    private final CallingSheetService sheets;
    private final CallingSheetRepository sheetRepository;
    private final CallingRepository calling;
    private final ScopeEnforcer enforcer;
    private final UnitOfWork work;
    private final CallingService management;

    public CallingSheetAttemptsService(CallingSheetService sheets, CallingSheetRepository sheetRepository,
            CallingRepository calling, ScopeEnforcer enforcer, UnitOfWork work, CallingService management) {
        this.sheets = sheets;
        this.sheetRepository = sheetRepository;
        this.calling = calling;
        this.enforcer = enforcer;
        this.work = work;
        this.management = management;
    }

    public boolean canWrite(AccessGrant grant) {
        return grant.canAll("callingSheet", ProgramAction.ACCESS, ProgramAction.READ, ProgramAction.WRITE)
                && grant.canAll("callingManage", ProgramAction.ACCESS, ProgramAction.READ, ProgramAction.WRITE);
    }

    public List<Map<String, Object>> history(AccessGrant grant, long id) {
        var sheet = sheets.get(grant, id, false);
        var details = details(sheet);
        return rows(enforcer.effectiveScope(grant), sheet).stream().map(row -> view(row, details)).toList();
    }

    public record MessageEntry(String roundCode, String regionCode, String districtCode,
            String introducer, String target, String date, String time, String result, String notes) {}

    /** 내 콜링과 같은 담당 차수만 조회한다. 배분일이나 최근 결과로 거르기 전에 통화별 콜링일을 비교한다. */
    public List<MessageEntry> resultMessage(AccessGrant grant, String callerEmployeeId, String from, String to) {
        String caller = CallingRules.text(callerEmployeeId, 64, "콜링자", true);
        var range = new CallingRepository.Range(CallingRules.date(from, true), CallingRules.date(to, true), null, null);
        if (range.from().isAfter(range.to())) throw CallingRules.invalid("콜링 시작일과 종료일을 확인하세요.");
        return worksheetRead(() -> {
            var scope = enforcer.effectiveScope(grant);
            var entries = new ArrayList<MessageEntry>();
            for (int page = 1; ; page++) {
                // list 검증으로 명부와 구역, 보류·삭제 제외를 적용한다. 연락처와 신청 상세는 열지 않는다.
                var batch = sheets.list(grant, Map.of("callerEmployeeId", caller, "sort", "foundDate", "dir", "asc",
                        "size", Integer.toString(SheetQuery.MAX_SIZE), "page", Integer.toString(page)));
                if (batch.items().isEmpty()) break;
                var ids = batch.items().stream().map(SheetRow::id).toList();
                var calls = calling.sheetCalls(scope, ids).stream()
                        .filter(link -> CallingAttempts.inRange(link.record(), range))
                        .collect(java.util.stream.Collectors.groupingBy(CallingRepository.SheetCall::sheetId));
                for (var sheet : batch.items()) {
                    var assigned = sheet.rounds().stream().filter(r -> caller.equals(r.callerEmployeeId()))
                            .map(RoundEntry::code).filter(c -> c.matches("[1-5]")).toList();
                    var district = SheetLocalEdits.securityDistrict(sheet);
                    calls.getOrDefault(sheet.id(), List.of()).stream().map(CallingRepository.SheetCall::record)
                            .filter(r -> assigned.contains(code(r)) && Objects.equals(district, r.subject().district()))
                            .sorted(NEWEST.reversed()).forEach(r -> entries.add(new MessageEntry(code(r),
                                    sheet.regionCode(), sheet.districtCode(), CallingRules.mask(sheet.introducerName()),
                                    CallingRules.mask(sheet.targetName()), r.date().toString(), Objects.toString(r.time(), ""),
                                    CallingRules.mask(r.outcome().display()), CallingRules.mask(r.notes()))));
                }
                if ((long) page * batch.size() >= batch.total()) break;
            }
            return entries;
        });
    }

    /** Keep the displayed row and its round revisions on the same database snapshot. */
    public <T> T worksheetRead(Supplier<T> read) {
        return calling.serialized(() -> work.execute(read));
    }

    /** Lock in the same order as Calling Management, before the first snapshot read. */
    public <T> T atomicWorksheetWrite(boolean writesAttempts, Supplier<T> write) {
        return calling.serialized(() -> work.execute(() -> sheetRepository.executeBatch(() -> {
            calling.lock();
            return writesAttempts ? calling.atomic(write) : write.get();
        })));
    }

    public void checkRevisions(AccessGrant grant, long id, Map<String,String> expected) {
        var actual = calling.sheetCalls(enforcer.effectiveScope(grant), List.of(id)).stream()
                .map(CallingRepository.SheetCall::record)
                .collect(java.util.stream.Collectors.groupingBy(CallingSheetAttemptsService::code,
                        java.util.stream.Collectors.collectingAndThen(java.util.stream.Collectors.toList(),
                                CallingSheetAttemptsService::revision)));
        if (!actual.equals(expected)) throw stale();
    }

    /** Assignments, row edits and round outcomes are committed together, including a multi-row save. */
    public Map<String,Object> bundle(AccessGrant requestGrant, List<BundleRow> items) {
        AccessGrant grant = requestGrant.restrictedTo("callingManage", ProgramAction.WRITE);
        if (!canWrite(grant)) throw ApiException.forbidden("ACCESS_DENIED","콜링시트와 콜링 관리의 쓰기 권한이 필요합니다.");
        if (items==null || items.isEmpty() || items.size()>CallingSheetService.MAX_BATCH) throw CallingRules.invalid("한 번에 1~100개 행을 저장하세요.");
        return atomicWorksheetWrite(true, () -> {
            var patches = new java.util.ArrayList<Map<String,Object>>();
            for (var item : items) {
                if(item==null || item.id()==null || item.id()<1 || item.rowVersion()==null) throw CallingRules.invalid("저장할 행을 다시 조회하세요.");
                var patch = new LinkedHashMap<String,Object>(item.fields()==null?Map.of():item.fields());
                if(patch.keySet().stream().anyMatch(java.util.Set.of("id","rowVersion","rounds","attempts")::contains)) throw CallingRules.invalid("저장 항목을 확인하세요.");
                patch.put("id",item.id());patch.put("rowVersion",item.rowVersion());
                if(item.rounds()!=null) patch.put("rounds",item.rounds());
                patches.add(patch);
                if(item.attempts()!=null && (item.attempts().size()>RoundEntry.MAX_ROUNDS || item.attempts().stream().anyMatch(Objects::isNull)))
                    throw CallingRules.invalid("차수별 결과를 확인하세요.");
            }
            // The enclosing DB transaction / memory snapshots roll this back if any outcome fails validation.
            sheets.batch(grant,patches);
            int count=0;
            for(var item:items) {
                var seen = new java.util.HashSet<String>();
                for(var pending:item.attempts()==null?List.<Pending>of():item.attempts()) {
                    if(!seen.add(pending.roundCode())) throw CallingRules.invalid("같은 차수 결과가 중복되었습니다.");
                    var sheet=sheets.get(grant,item.id(),false);
                    if(!"reset".equals(pending.action()) && sheet.rounds().stream().noneMatch(round -> Objects.equals(round.code(),pending.roundCode())
                            && round.callerName()!=null && !round.callerName().isBlank()))
                        throw ApiException.badRequest("CALLER_REQUIRED","이 차수의 담당자를 먼저 선택하세요.");
                    switch(Objects.toString(pending.action(),"")) {
                        case "create" -> {
                            if(rows(enforcer.effectiveScope(grant),sheet).stream().anyMatch(row -> Objects.equals(code(row),pending.roundCode()))) throw stale();
                            save(grant,item.id(),new Input(sheet.rowVersion(),pending.requestId(),pending.roundCode(),pending.date(),pending.time(),pending.caller(),pending.result(),pending.notes()), pending.details());
                        }
                        case "edit" -> edit(grant,item.id(),new EditInput(sheet.rowVersion(),pending.roundCode(),pending.callingId(),pending.callingVersion(),pending.date(),pending.time(),pending.caller(),pending.result(),pending.notes()), pending.details());
                        case "reset" -> reset(grant,item.id(),new ResetInput(sheet.rowVersion(),pending.roundCode(),pending.revision()));
                        default -> throw CallingRules.invalid("결과 저장 작업을 확인하세요.");
                    }
                    count++;
                }
            }
            return Map.of("saved",items.size(),"resultsSaved",count);
        });
    }

    public Map<String, Object> save(AccessGrant requestGrant, long id, Input input) {
        return save(requestGrant, id, input, null);
    }

    private Map<String, Object> save(AccessGrant requestGrant, long id, Input input, Details details) {
        AccessGrant grant = requestGrant.restrictedTo("callingManage", ProgramAction.WRITE);
        if (!canWrite(grant)) throw ApiException.forbidden("ACCESS_DENIED", "콜링시트와 콜링 관리의 쓰기 권한이 필요합니다.");
        return calling.serialized(() -> work.execute(() -> sheetRepository.executeBatch(() -> {
            calling.lock();
            SheetRow sheet = sheets.get(grant, id, false);
            if (input == null || input.requestId() == null || !input.requestId().matches("[A-Za-z0-9-]{16,80}"))
                throw CallingRules.invalid("입력 요청을 다시 열어 주세요.");
            String hash = hash(details == null ? input : List.of(input, details));
            var receipt = calling.requestReceipt(input.requestId()).orElse(null);
            if (receipt != null) {
                if (receipt.sheetId() != id || !receipt.actorId().equals(grant.accountId()) || !receipt.requestHash().equals(hash))
                    throw ApiException.conflict("ATTEMPT_REQUEST_REUSED", "이미 사용한 입력 요청입니다. 폼을 다시 열어 주세요.");
                if (calling.find(enforcer.effectiveScope(grant), receipt.callingId()).isEmpty())
                    throw ApiException.conflict("ATTEMPT_DELETED", "이미 삭제된 콜링 기록입니다. 다시 조회해 주세요.");
                return Map.of("callingId", receipt.callingId(), "item", sheets.assignmentView(sheet), "duplicate", true);
            }
            if (input.rowVersion() == null || input.rowVersion() != sheet.rowVersion())
                throw ApiException.conflict("STALE_CALLING_VERSION", "행이 변경되었습니다. 다시 조회한 뒤 입력해 주세요.");
            if (!RoundEntry.DEFAULT_CODES.contains(input.roundCode() == null ? "" : input.roundCode()))
                throw CallingRules.invalid("신규~5차 또는 당일콜링 중에서 차수를 선택해 주세요.");
            LocalDate date = CallingRules.date(input.date(), true);
            if (date.getYear() < 1900 || date.getYear() > 2100) throw CallingRules.invalid("콜링 날짜를 확인해 주세요.");
            LocalTime time = CallingRules.time(input.time());
            String caller = CallingRules.mask(CallingRules.text(input.caller(), 100, "콜링자", true));
            String result = CallingRules.text(input.result(), 100, "콜링 결과", true);
            sheets.checkResultCode(result, null);
            String notes = CallingRules.mask(CallingRules.text(input.notes(), 2000, "콜링 특이사항", false));
            var subject = new Subject(sheet.targetId() == null ? null : sheet.targetId().toString(), sheet.targetName(),
                    null, sheet.introducerName(), SheetLocalEdits.securityDistrict(sheet), null,
                    sheet.foundDate() == null ? null : LocalDate.parse(sheet.foundDate()), false,
                    sheet.introducerId(), null, sheet.ageText());
            int number = Integer.parseInt(input.roundCode());
            Round round = RoundEntry.SAME_DAY_CODE.equals(input.roundCode()) ? new Round(5, RoundEntry.SAME_DAY_LABEL)
                    : number == 5 ? new Round(5, "5차") : new Round(number, null);
            var record = new CallingRecord(null, 0, subject, date, time, caller, round,
                    CallingRules.parseOutcome(result, false), notes.isBlank() ? null : notes);
            String callingId = calling.insert(record);
            var scope = enforcer.effectiveScope(grant);
            CallingRecord saved = calling.find(scope, callingId).orElseThrow();
            try {
                calling.linkSheetCall(new CallingRepository.SheetLink(id, callingId, input.requestId(), grant.accountId(), hash));
                // Touch the version without replacing the preserved legacy status/result. Reads derive current results from CALLING.
                var update = update(sheet, Map.of(), List.of(callingId),
                        CallingResultCodes.MEETING.equals(result) ? details : null, false);
                var sheetScope = new ScopeSpec(scope.type() == com.smoa.permission.ScopeType.ALL, scope.districts());
                var changed = sheetRepository.update(id, update, sheet.rowVersion(), sheetScope, AuditStamp.current());
                if (changed.outcome() != CallingSheetRepository.Outcome.OK)
                    throw ApiException.conflict("STALE_CALLING_VERSION", "행이 변경되었습니다. 다시 조회한 뒤 입력해 주세요.");
                return Map.of("callingId", callingId, "item", sheets.assignmentView(changed.row()), "duplicate", false);
            } catch (RuntimeException failure) {
                if (!calling.usesCanonicalSchema()) {
                    calling.undoSheetLink(callingId);
                    calling.delete(scope, saved);
                }
                throw failure;
            }
        })));
    }

    @Override public void enrich(AccessGrant grant, List<Map<String,Object>> items, List<SheetRow> sheets) {
        enrich(grant, items, sheets, false);
    }

    public void assignmentResults(AccessGrant grant, List<Map<String,Object>> items) {
        enrich(grant, items, List.of(), true);
    }

    private void enrich(AccessGrant grant, List<Map<String,Object>> list, List<SheetRow> sheets, boolean summary) {
        if (list.isEmpty()) return;
        var sources = sheets.stream().collect(java.util.stream.Collectors.toMap(SheetRow::id, sheet -> sheet));
        var scope = enforcer.effectiveScope(grant);
        var ids = list.stream().map(raw -> Long.parseLong(raw.get("id").toString())).toList();
        var grouped = calling.sheetCalls(scope, ids).stream().collect(java.util.stream.Collectors.groupingBy(CallingRepository.SheetCall::sheetId));
        for (var item : list) {
            long id = Long.parseLong(item.get("id").toString());
            var details = details(sources.get(id));
            var links = grouped.getOrDefault(id, List.of());
            var history = links.stream().map(CallingRepository.SheetCall::record).sorted(NEWEST).toList();
            Map<String, Object> perRound = new LinkedHashMap<>();
            history.forEach(row -> perRound.computeIfAbsent(code(row), key -> summary
                    ? Map.of("result", CallingRules.mask(row.outcome().display())) : view(row, details)));
            item.put("roundResults", perRound);
            var program = grant.programs().get(CallingSheetService.PROGRAM_ID);
            if (!summary && program != null && CallingSheetAccess.DISTRIBUTE_PROGRAM.equals(program.programId()) && canWrite(grant)) {
                item.put("correctableRounds", sources.get(id).rounds().stream()
                        .filter(CallingSheetAttemptsService::assigned)
                        .map(RoundEntry::code).filter(perRound::containsKey).toList());
            }
            if (!summary && program != null && CallingSheetAccess.ASSIGN_PROGRAM.equals(program.programId())) {
                item.put("roundNotes", history.stream().filter(r -> r.notes() != null && !r.notes().isBlank())
                        .map(r -> Map.of("code", code(r), "label", r.round().label(), "notes", CallingRules.mask(r.notes()))).toList());
            }
            Map<String,Object> revisions = new LinkedHashMap<>(), counts = new LinkedHashMap<>();
            perRound.keySet().forEach(code -> {
                var records = history.stream().filter(row -> code.equals(code(row))).toList();
                revisions.put(code, revision(records)); counts.put(code, records.size());
            });
            item.put("roundRevisions", revisions);
            item.put("roundAttemptCounts", counts);
            if (summary) {
                if (item.containsKey("manpik") && !history.isEmpty() && CallingSheetService.isManpik(history.getFirst().outcome().display()))
                    item.put("manpikRound", code(history.getFirst()));
                continue;
            }
            item.put("attemptCount", history.size());
            if (!history.isEmpty()) item.put("latestAttempt", view(history.getFirst(), details));
        }
    }

    private static boolean assigned(RoundEntry round) {
        return round.callerEmployeeId() != null || (round.callerName() != null && !round.callerName().isBlank());
    }

    /** Any writer in scope can correct the latest linked call. Reset leaves the assignment and earlier calls intact. */
    public Map<String,Object> correctCallerResult(AccessGrant requestGrant, CallerCorrection input) {
        var grant = requestGrant.restrictedTo(CallingSheetAccess.DISTRIBUTE_PROGRAM, ProgramAction.READ);
        if (!canWrite(grant) || !grant.canAll(CallingSheetAccess.DISTRIBUTE_PROGRAM, ProgramAction.ACCESS, ProgramAction.READ, ProgramAction.WRITE))
            throw ApiException.forbidden("ACCESS_DENIED", "내 콜링 쓰기 권한이 필요합니다.");
        if (input == null || input.id() == null || input.id() < 1 || input.roundCode() == null || !input.roundCode().matches("[1-5]")
                || input.callingId() == null || input.callingVersion() == null
                || !("edit".equals(input.action()) || "reset".equals(input.action())))
            throw CallingRules.invalid("수정할 콜링 결과를 다시 확인하세요.");
        return atomicWorksheetWrite(true, () -> {
            var sheet = checkedSheet(grant, input.id(), input.rowVersion(), input.roundCode());
            var scope = enforcer.effectiveScope(grant);
            // The selected assignment identifies the row shown in the popup, not the logged-in user.
            if (sheet.rounds().stream().noneMatch(r -> input.roundCode().equals(r.code()) && assigned(r)
                    && Objects.equals(input.callerEmployeeId(), r.callerEmployeeId()))) throw stale();
            var record = rows(scope, sheet).stream().filter(r -> input.roundCode().equals(code(r)))
                    .findFirst().orElseThrow(CallingSheetAttemptsService::stale);
            if (!record.id().equals(input.callingId()) || record.rowVersion() != input.callingVersion()) throw stale();
            if ("reset".equals(input.action())) {
                management.delete(grant, record.id(), record.rowVersion());
                touch(sheet, scope, update(sheet, Map.of(), List.of(record.id()), null, true));
                return Map.of("resetCount", 1);
            }
            return edit(grant, sheet.id(), new EditInput(sheet.rowVersion(), input.roundCode(), record.id(), record.rowVersion(),
                    record.date().toString(), input.time(), record.caller(), input.result(), input.notes()), input.details());
        });
    }

    public Map<String,Object> edit(AccessGrant requestGrant, long id, EditInput input) {
        return edit(requestGrant, id, input, null);
    }

    private Map<String,Object> edit(AccessGrant requestGrant, long id, EditInput input, Details details) {
        AccessGrant grant = requestGrant.restrictedTo("callingManage", ProgramAction.WRITE);
        if (!canWrite(grant)) throw ApiException.forbidden("ACCESS_DENIED", "콜링시트와 콜링 관리의 쓰기 권한이 필요합니다.");
        if (input == null) throw CallingRules.invalid("수정할 결과를 다시 열어 주세요.");
        return calling.serialized(() -> work.execute(() -> sheetRepository.executeBatch(() -> {
            calling.lock();
            var sheet = checkedSheet(grant,id,input.rowVersion(),input.roundCode());
            var scope = enforcer.effectiveScope(grant);
            var latest = rows(scope,sheet).stream().filter(row -> input.roundCode().equals(code(row))).findFirst().orElseThrow(CallingSheetAttemptsService::stale);
            if (!Objects.equals(latest.id(),input.callingId()) || !Objects.equals(latest.rowVersion(),input.callingVersion())) throw stale();
            var date = CallingRules.date(input.date(),true);
            if(date.getYear()<1900||date.getYear()>2100) throw CallingRules.invalid("콜링 날짜를 확인해 주세요.");
            CallingRules.text(input.notes(),2000,"콜링 특이사항",false);
            String result = CallingRules.text(input.result(), 100, "콜링 결과", true);
            String previous = latest.outcome().display();
            sheets.checkResultCode(result, previous);
            management.save(grant,latest.id(),new CallingService.Input(null,input.date(),input.time(),input.caller(),
                    latest.round().label(),result,input.notes(),input.callingVersion()));
            // 과거 표기를 유지한 메모 수정은 기존 세부정보를 보존한다. 다른 결과로 바꾸면 일정까지 지운다.
            boolean meeting = CallingResultCodes.MEETING.equals(result);
            touch(sheet, scope, update(sheet, Map.of(), List.of(latest.id()), meeting ? details : null,
                    !meeting && !result.equals(previous)));
            return Map.of("callingId",latest.id(),"updated",true);
        })));
    }

    public Map<String,Object> reset(AccessGrant requestGrant, long id, ResetInput input) {
        AccessGrant grant = requestGrant.restrictedTo("callingManage", ProgramAction.WRITE);
        if (!canWrite(grant)) throw ApiException.forbidden("ACCESS_DENIED", "콜링시트와 콜링 관리의 쓰기 권한이 필요합니다.");
        if (input == null) throw CallingRules.invalid("초기화할 차수를 다시 열어 주세요.");
        return calling.serialized(() -> work.execute(() -> sheetRepository.executeBatch(() -> {
            calling.lock();
            var sheet = checkedSheet(grant,id,input.rowVersion(),input.roundCode());
            var scope = enforcer.effectiveScope(grant);
            var records = rows(scope,sheet).stream().filter(row -> input.roundCode().equals(code(row))).toList();
            if (records.isEmpty() || !revision(records).equals(input.revision())) throw stale();
            records.forEach(row -> management.delete(grant,row.id(),row.rowVersion()));
            // If an old sheet-only result belongs to this same round, do not
            // bring it back when its canonical records have all been cleared.
            // 배분으로 계산된 화면 차수가 기존 시트 결과의 원래 차수를 가릴 수 있다.
            var remaining = sheetRepository.find(id, new ScopeSpec(scope.type()==com.smoa.permission.ScopeType.ALL,
                    scope.districts()), false).orElseThrow(CallingSheetAttemptsService::stale);
            String label = RoundEntry.defaultLabel(input.roundCode());
            boolean sameLegacy = !ManualCallingResult.present(remaining.sourceEnc()) && rows(scope,remaining).isEmpty() && (label.equals(remaining.callStatus())
                    || "0".equals(input.roundCode()) && ("NEW".equals(remaining.callStatus()) || "0차".equals(remaining.callStatus()) || "신규".equals(remaining.callStatus())));
            touch(sheet, scope, update(sheet, sameLegacy ? Map.of(SheetField.CALL_STATUS,"NEW",SheetField.CALL_RESULT,"") : Map.of(),
                    records.stream().map(CallingRecord::id).toList(), null, true));
            return Map.of("resetCount",records.size(),"roundCode",input.roundCode());
        })));
    }

    private SheetRow checkedSheet(AccessGrant grant,long id,Long version,String code) {
        var sheet = sheets.get(grant,id,false);
        if (version==null || version!=sheet.rowVersion()) throw stale();
        if (!RoundEntry.DEFAULT_CODES.contains(code==null?"":code)) throw CallingRules.invalid("초기화 또는 수정할 차수를 확인해 주세요.");
        return sheet;
    }

    private static JsonNode details(SheetRow row) {
        if (row == null || row.sourceEnc() == null || !row.sourceEnc().contains(DETAIL_KEY)) return null;
        return SheetLocalEdits.root(row.sourceEnc()).path("f").path(DETAIL_KEY);
    }

    // Key by immutable CALLING id. Older clients that omit details leave existing values intact.
    private static CallingSheetRepository.Update update(SheetRow sheet, Map<SheetField,Object> changes,
            List<String> ids, Details details, boolean reset) {
        var unchanged = new CallingSheetRepository.Update(changes, List.of(), List.of(), false, null, false, null);
        if (details == null && !reset) return unchanged;
        var root = SheetLocalEdits.root(sheet.sourceEnc());
        var fields = SheetLocalEdits.fields(root);
        if (fields.has(DETAIL_KEY) && !fields.get(DETAIL_KEY).isObject()) throw stale();
        if (!reset) details = details.preserveSchedule(fields.path(DETAIL_KEY).path(ids.getFirst()));
        boolean clear = reset || details.empty();
        if (clear && !fields.has(DETAIL_KEY)) return unchanged;
        var calls = fields.withObjectProperty(DETAIL_KEY);
        if (clear) calls.remove(ids);
        else calls.set(ids.getFirst(), JSON.valueToTree(details));
        if (calls.isEmpty()) fields.remove(DETAIL_KEY);
        return new CallingSheetRepository.Update(changes, List.of(), List.of(), false, null, true, root.toString());
    }

    private void touch(SheetRow sheet, DataScope scope, CallingSheetRepository.Update update) {
        var result = sheetRepository.update(sheet.id(),update,sheet.rowVersion(),
                new ScopeSpec(scope.type()==com.smoa.permission.ScopeType.ALL,scope.districts()),AuditStamp.current());
        if(result.outcome()!=CallingSheetRepository.Outcome.OK) throw stale();
    }

    private static ApiException stale() { return ApiException.conflict("STALE_CALLING_VERSION","결과가 변경되었습니다. 다시 조회한 뒤 입력해 주세요."); }

    private static String revision(List<CallingRecord> rows) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(JSON.writeValueAsBytes(
                rows.stream().map(row -> row.id()+":"+row.rowVersion()).sorted().toList()))); }
        catch(Exception failure) {throw new IllegalStateException("차수별 결과 버전을 확인하지 못했습니다.");}
    }

    @Override public SheetRow project(SheetRow row, ScopeSpec scope) {
        var dataScope = scope.unassigned() ? DataScope.allListed(scope.districts()) : DataScope.org(scope.districts());
        var history = rows(dataScope, row);
        if (history.isEmpty()) return row;
        var latest = history.getFirst();
        String result = ManualCallingResult.applies(row.sourceEnc(), latest.id(), latest.rowVersion())
                ? row.callResult() : latest.outcome().display();
        String highest = history.stream().map(CallingSheetAttemptsService::code)
                .filter(code -> code.matches("[1-5]")).max(String::compareTo).orElse(null);
        return row.with(Map.of(SheetField.CALL_STATUS, status(latest), SheetField.CALL_RESULT, result),
                null, false, null, false, null, row.rowVersion(), row.updatedAt(), highest);
    }

    @Override public void lockForManualWrite() { calling.lock(); }

    @Override public Map<String, Long> snapshot(SheetRow row, ScopeSpec scope) {
        var dataScope = scope.unassigned() ? DataScope.allListed(scope.districts()) : DataScope.org(scope.districts());
        var versions = new LinkedHashMap<String, Long>();
        rows(dataScope, row).forEach(call -> versions.put(call.id(), call.rowVersion()));
        return versions;
    }

    private List<CallingRecord> rows(DataScope scope, SheetRow sheet) {
        return calling.sheetCalls(scope, List.of(sheet.id())).stream().map(CallingRepository.SheetCall::record)
                .filter(row -> Objects.equals(row.subject().district(), SheetLocalEdits.securityDistrict(sheet))).sorted(NEWEST).toList();
    }
    private static String status(CallingRecord row) { return row.round().number() == 0 ? "NEW" : row.round().label(); }
    private static String code(CallingRecord row) { return RoundEntry.SAME_DAY_LABEL.equals(row.round().label()) ? RoundEntry.SAME_DAY_CODE : row.round().name() == null && row.round().number() == 5 ? "EXTRA" : row.round().name() != null && !"5차".equals(row.round().label()) ? row.round().label() : Integer.toString(row.round().number()); }
    private static String hash(Object input) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(JSON.writeValueAsBytes(input))); }
        catch (Exception error) { throw new IllegalStateException("콜링 요청을 확인하지 못했습니다."); }
    }
    private static Map<String, Object> view(CallingRecord row, JsonNode details) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", row.id()); result.put("roundCode", code(row)); result.put("roundLabel", row.round().label());
        result.put("rowVersion", Long.toString(row.rowVersion()));
        result.put("date", row.date().toString()); result.put("time", row.time() == null ? "" : row.time().toString());
        result.put("caller", CallingRules.mask(row.caller())); result.put("result", CallingRules.mask(row.outcome().display()));
        result.put("notes", Objects.toString(CallingRules.mask(row.notes()), ""));
        if (details != null && details.path(row.id()).isObject()) {
            result.put("details", Details.read(details.get(row.id())));
        }
        return result;
    }
}
