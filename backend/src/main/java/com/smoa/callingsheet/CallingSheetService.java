package com.smoa.callingsheet;

import static com.smoa.callingsheet.SheetRow.inlineNotes;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.account.AccountRepository;
import com.smoa.account.UnitOfWork;
import com.smoa.audit.AuditStamp;
import com.smoa.callingsheet.CallingSheetRepository.AuditEntry;
import com.smoa.callingsheet.CallingSheetRepository.Lookup;
import com.smoa.callingsheet.CallingSheetRepository.NewSheet;
import com.smoa.callingsheet.CallingSheetRepository.Outcome;
import com.smoa.callingsheet.CallingSheetRepository.Page;
import com.smoa.callingsheet.CallingSheetRepository.Result;
import com.smoa.callingsheet.CallingSheetRepository.Secrets;
import com.smoa.callingsheet.CallingSheetRepository.Stats;
import com.smoa.callingsheet.CallingSheetRepository.Update;
import com.smoa.common.ApiException;
import com.smoa.crypto.ContactVault;
import com.smoa.crypto.ContactVault.PhoneSecret;
import com.smoa.crypto.ContactCrypto.ContactCryptoException;
import com.smoa.permission.DistrictKey;
import com.smoa.program.ProgramAction;
import com.smoa.reference.District;
import com.smoa.reference.ReferenceRepository;

/**
 * 콜링시트 업무 규칙. 컨트롤러는 인증된 {@link AccessGrant} 와 요청 값만 넘기며, 범위(구역)·권한·검증·봉인은 모두 여기서 서버가 결정한다.
 * <ul>
 *   <li>범위: 매 호출마다 {@link ScopeSpec} 을 grant + 활성 구역으로 새로 계산한다. 요청의 지역·구역은 필터일 뿐 권한이 아니다.</li>
 *   <li>쓰기: 입력 전체를 먼저 검증한 뒤(허용 목록·길이·형식·참조) 저장한다. PATCH 는 키가 없으면 보존, 명시 null/빈 값이면 비움.
 *       기존 행 변경은 rowVersion 필수이며 다르면 409. 본표·회차·감사는 한 UnitOfWork 에서 처리한다.</li>
 *   <li>연락처는 ContactVault 로 봉인한다. 전용 시트가 조회 권한과 구역을 확인한 뒤 원문을 표시하며 일반 조회와 엑셀에는 끝 네 자리만 제공한다.</li>
 * </ul>
 */
@Service
public class CallingSheetService {

    public static final String PROGRAM_ID = "callingSheet";
    public static final int MAX_BATCH = 100;

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final Pattern CODE = Pattern.compile("[\\p{L}\\p{N}_.:@-]{1,64}");
    private static final Pattern DIGITS = Pattern.compile("\\d{1,18}");
    private static final Pattern IMPORTED_PHONE = Pattern.compile(
            "(?<![0-9])(?:\\+?82[ .()-]*|0)[0-9]{1,2}[ .()-]*[0-9]{3,4}[ .()-]*[0-9]{4}(?![0-9])");
    private static final Set<String> BODY_KEYS = new LinkedHashSet<>();
    private static final Set<String> ROUND_KEYS = Set.of("code", "label", "callerUserId", "callerName", "callerEmployeeId", "remove");
    private static final Set<String> ASSIGNMENT_FIELDS = Set.of("rowVersion", "assignedUserId", "notes", "rounds",
            "manpikInfo", "manpikConfirmedAt", "callStatus", "callResult");
    private static final Set<String> MANUAL_FIELDS = Set.of("targetName", "phone", "callStatus", "callResult", "foundDate", "introducerName",
            "regionCode", "districtCode", "ageText", "residence", "notes", "consultTopic", "manpikInfo", "manpikConfirmedAt", "assignedUserId", "rounds");
    private static final Set<String> NOTION_FIELDS = Set.of("rowVersion", "targetName", "phone", "callResult",
            "introducerName", "regionCode", "districtCode", "sexCode", "ageText", "residence", "preferredPlace", "consultTopic",
            "manpikInfo", "manpikConfirmedAt", "assignedUserId", "rounds", "notes", "notesAppend");
    private static final LocalDate MIN_DATE = LocalDate.of(1900, 1, 1);
    private static final LocalDate MAX_DATE = LocalDate.of(2100, 12, 31);

    static {
        BODY_KEYS.addAll(SheetField.keys());
        BODY_KEYS.add("phone");
        BODY_KEYS.add("rounds");
        BODY_KEYS.add("rowVersion");
        BODY_KEYS.add("notesAppend");
    }

    private final CallingSheetRepository repository;
    private final ReferenceRepository reference;
    private final AccountRepository accounts;
    private final ContactVault vault;
    private final UnitOfWork unitOfWork;

    @org.springframework.beans.factory.annotation.Autowired
    private org.springframework.beans.factory.ObjectProvider<CallingSheetResultProjection> resultProjection;

    public CallingSheetService(CallingSheetRepository repository, ReferenceRepository reference,
            AccountRepository accounts, ContactVault vault, UnitOfWork unitOfWork) {
        this.repository = repository;
        this.reference = reference;
        this.accounts = accounts;
        this.vault = vault;
        this.unitOfWork = unitOfWork;
    }

    // ================= 조회 =================

    public boolean assignmentOnly() { return repository.assignmentOnly(); }

    public Map<String, Object> options(AccessGrant grant) {
        requireAction(grant, ProgramAction.READ);
        ScopeSpec scope = ScopeSpec.of(grant, reference);
        Map<String, Object> result = new LinkedHashMap<>();
        List<Map<String, Object>> districts = new ArrayList<>();
        for (District d : reference.districts()) {
            if (scope.districts().contains(d.key())) {
                districts.add(Map.of("regionCode", d.key().regionCode(), "districtCode", d.key().districtCode(), "name",
                        d.name()));
            }
        }
        result.put("districts", districts);
        result.put("unassignedAllowed", scope.unassigned());
        Map<String, String> codes = roundCodes();
        result.put("rounds", codes.entrySet().stream()
                .map(round -> Map.of("code", round.getKey(), "label", round.getValue())).toList());
        result.put("defaultRounds", RoundEntry.DEFAULT_CODES.stream().filter(codes::containsKey)
                .map(c -> Map.of("code", c, "label", codes.get(c))).toList());
        Set<String> statuses = new LinkedHashSet<>();
        if (CallingSheetAccess.notion(grant)) statuses.addAll(List.of("0차", "1차", "2차", "3차", "4차", "5차"));
        else {
            statuses.add("NEW");
            statuses.addAll(repository.distinctValues("callStatus", scope, 200));
        }
        result.put("statuses", statuses);
        if (CallingSheetAccess.notion(grant)) result.put("propertyOptions", NotionPropertyOptions.options());
        var resultCodes = CallingResultCodes.options(reference);
        result.put("results", resultCodes);
        result.put("resultCodes", resultCodes);
        boolean write = grant.can(PROGRAM_ID, ProgramAction.WRITE);
        boolean assignmentOnly = repository.assignmentOnly();
        result.put("assignmentOnly", assignmentOnly);
        result.put("canWrite", write);
        result.put("canDelete", write);
        result.put("today", LocalDate.now(java.time.ZoneId.of("Asia/Seoul")).toString());
        result.put("myMember", repository.selfMember(grant.account().id(), grant.account().displayName(), scope).orElse(null));
        result.put("canExport", grant.can(PROGRAM_ID, ProgramAction.EXPORT));
        result.put("sortKeys", new TreeSet<>(SheetQuery.SORT_KEYS));
        result.put("fields", java.util.Arrays.stream(SheetField.values())
                .map(f -> Map.of("key", f.key(), "label",
                f.label(), "kind", f.kind().name(), "max", f.max())).toList());
        if (write) {
            // 쓰기 권한자에게만: 콜링 담당 선택용 활성 계정(내부 ID + 표시명만).
            result.put("accounts", accounts.findAll().stream().filter(Account::active)
                    .map(a -> Map.of("id", a.id(), "name", PhoneMasker.mask(a.displayName()).text())).toList());
            result.put("contactKeyAvailable", vault.available());
        }
        return result;
    }

    private Map<String, String> roundCodes() {
        Map<String, String> codes = new LinkedHashMap<>();
        reference.displayCodes(RoundEntry.CODE_GROUP).forEach((code, name) -> {
            if (code.length() <= 20 && RoundEntry.CODE.matcher(code).matches()) {
                String canonical = RoundEntry.canonicalCode(code);
                codes.put(canonical, RoundEntry.SAME_DAY_CODE.equals(canonical) ? RoundEntry.SAME_DAY_LABEL : name);
            }
        });
        if (codes.isEmpty() && !repository.assignmentOnly()) {
            RoundEntry.LOCAL_CODES.forEach(code -> codes.put(code, RoundEntry.defaultLabel(code)));
        }
        return codes;
    }

    public SheetPage list(AccessGrant grant, Map<String, String> params) {
        requireAction(grant, ProgramAction.READ);
        SheetQuery query = parseQuery(grant, params, true);
        Page page = repository.search(query, ScopeSpec.of(grant, reference));
        return new SheetPage(page.rows(), page.total(), query.offset() / Math.max(1, query.size()) + 1, query.size(),
                query.sort(), query.desc());
    }

    Page assignmentPage(AccessGrant grant, Map<String,String> params) {
        requireAction(grant, ProgramAction.READ);
        SheetQuery query = parseQuery(grant, params, true);
        var period = query.assignment();
        if (period.from() == null || period.to() == null)
            throw ApiException.badRequest("INVALID_QUERY", "배분 시작일과 종료일을 선택하세요.");
        return repository.search(query.withAssignment(new SheetAssignmentQuery(null, null, period.from(), period.to(), true)),
                ScopeSpec.of(grant, reference));
    }

    public record SheetPage(List<SheetRow> items, long total, int page, int size, String sort, boolean desc) {
    }

    public Map<String,Object> columnValues(AccessGrant grant, Map<String,String> params) {
        requireAction(grant,ProgramAction.READ);
        var column = SheetColumnFilter.column(params.get("column"));
        var query = parseQuery(grant,params,false);
        query = query.withColumns(query.columns().stream().filter(c -> !c.key().equals(column.key())).toList());
        String search = trimOrNull(params.get("valueSearch"),100);
        var values = repository.columnValues(query,ScopeSpec.of(grant,reference),column,search,201);
        return Map.of("items",values.stream().limit(200).map(c -> Map.of("value",c.key(),"count",c.count())).toList(),
                "truncated",values.size()>200);
    }

    /** Dedicated worksheet response. Other screens, write responses and exports retain their masked projections. */
    public Map<String, Object> worksheet(AccessGrant grant, Map<String, String> params) {
        var page = list(grant, params);
        var result = new LinkedHashMap<String,Object>();
        result.put("items", worksheetItems(grant, page.items()));
        result.put("total", page.total());
        result.put("page", page.page());
        result.put("size", page.size());
        result.put("sort", page.sort());
        result.put("dir", page.desc() ? "desc" : "asc");
        if ("only".equals(params.get("pending"))) {
            // The caller breakdown covers the entire authorized queue, regardless of page, search or selected caller.
            var pending = parseQuery(grant, Map.of("pending","only"), false);
            var callers = repository.pendingCallers(pending, ScopeSpec.of(grant, reference));
            result.put("pendingCallers", callers);
            result.put("pendingTotal", callers.stream().mapToLong(CallingSheetRepository.PendingCaller::count).sum());
        } else if ("true".equals(params.get("includePendingCount"))) {
            var pending = parseQuery(grant, Map.of("pending","only"), false);
            result.put("pendingTotal", repository.count(pending, ScopeSpec.of(grant, reference)));
        }
        return result;
    }

    List<Map<String,Object>> worksheetItems(AccessGrant grant, List<SheetRow> rows) {
        return worksheetItems(grant, rows, true);
    }

    List<Map<String,Object>> assignmentViews(List<SheetRow> rows) {
        var items = rows.stream().map(CallingSheetService::view).toList();
        markDuplicateAssignments(rows, items);
        return items;
    }

    public Map<String,Object> assignmentView(SheetRow row) {
        return assignmentViews(List.of(row)).getFirst();
    }

    List<RoundEntry> mergedAssignments(SheetRow authorizedRow, String code) {
        if (authorizedRow.sourceEnc() == null || !authorizedRow.sourceEnc().contains("\"_callingMergedFrom\"")) return List.of();
        return repository.mergedAssignments(authorizedRow.id(), code);
    }

    void markDuplicateAssignments(List<SheetRow> rows, List<Map<String,Object>> items) {
        var duplicates = repository.assignmentDuplicates(rows.stream().map(SheetRow::id).toList());
        for (int i = 0; i < rows.size(); i++) {
            if (duplicates.contains(rows.get(i).id())) items.get(i).put("assignmentDuplicate", true);
        }
    }

    List<Map<String,Object>> worksheetItems(AccessGrant grant, List<SheetRow> rows, boolean contacts) {
        requireAction(grant, ProgramAction.READ);
        var secrets = repository.worksheetSecrets(rows.stream().map(SheetRow::id).toList(), ScopeSpec.of(grant, reference));
        var items = rows.stream().map(row -> {
            var item = view(row);
            var secret = secrets.get(row.id());
            if (secret != null && vault.available()) {
                String application = secret.applicationId();
                String prefix = application == null ? null : "SMOA:v1:CALLING_SHEET:application:" + application + ":";
                boolean localPhone = SheetLocalEdits.phoneEdited(row.sourceEnc());
                String phoneEnvelope = localPhone ? SheetLocalEdits.phoneEnvelope(row.sourceEnc()) : secret.phoneEnc();
                if (contacts && phoneEnvelope != null) {
                    String aad = prefix == null || localPhone ? CallingSheetAad.phone(repository.libraryId(), row.id()) : prefix + "PHONE_ENC";
                    try { item.put("phone", vault.openText(phoneEnvelope, aad)); }
                    catch (ContactCryptoException ex) { item.put("phoneUnavailable", true); }
                } else if (contacts && !localPhone && prefix == null && secret.notionSourceEnc() != null) {
                    try {
                        String original = vault.openText(secret.notionSourceEnc(), CallingSheetAad.notionSource(repository.libraryId(), row.id()));
                        String phones = importedContacts(original);
                        if (!phones.isEmpty()) item.put("phone", phones);
                    } catch (ContactCryptoException | JsonProcessingException ex) {
                        item.put("phoneUnavailable", true);
                    }
                }
                if (prefix != null && secret.detailEnc() != null && isBlank(row.consultTopic()) && !SheetLocalEdits.has(row.sourceEnc(), "consultTopic")) {
                    try {
                        String value = vault.openText(secret.detailEnc(), prefix + "APPLICATION_DETAIL_ENC");
                        item.put("consultTopic", PhoneMasker.mask(JSON.readTree(value).path("directing").asText("")).text());
                    } catch (ContactCryptoException | JsonProcessingException ex) {
                        item.put("topicUnavailable", true);
                    }
                }
            }
            return item;
        }).toList();
        var calls = resultProjection == null ? null : resultProjection.getIfAvailable();
        if (calls != null) calls.enrich(grant, items, rows);
        if (contacts) markDuplicateAssignments(rows, items);
        return items;
    }

    private static String importedContacts(String original) throws JsonProcessingException {
        var source = JSON.readTree(original);
        if (source == null || !source.isObject()) return "";
        var numbers = new LinkedHashMap<String, String>();
        for (String value : List.of(source.path("fields").path("연락처").asText(""),
                source.path("otherFields").path("전화번호").asText(""))) {
            var matcher = IMPORTED_PHONE.matcher(value);
            while (matcher.find()) {
                String number = matcher.group();
                numbers.putIfAbsent(number.replaceAll("[^0-9]", ""), number);
            }
        }
        return String.join(" / ", numbers.values());
    }

    // A date correction is independent of reassignment. Keep the Korean time of day, even across midnight UTC.
    Map<String,String> correctAssignedDates(AccessGrant grant, long id, long version, List<String> codes, LocalDate date) {
        requireAction(grant, ProgramAction.WRITE);
        var scope = ScopeSpec.of(grant, reference);
        repository.lockForWrite();
        var row = repository.find(id, scope, false)
                .orElseThrow(() -> ApiException.notFound("배분을 찾을 수 없습니다."));
        if (row.rowVersion() != version) throw versionConflict();
        var saved = new LinkedHashMap<String,String>();
        var changes = new LinkedHashMap<String,LocalDateTime>();
        for (String code : codes) {
            var round = row.rounds().stream().filter(r -> r.code().equals(code) && r.assignedAt() != null)
                    .findFirst().orElseThrow(CallingSheetService::versionConflict);
            var original = Instant.parse(round.assignedAt()).atZone(ZoneId.of("Asia/Seoul"));
            var utc = date.atTime(original.toLocalTime()).atZone(original.getZone()).toInstant();
            saved.put(code, utc.toString());
            if (!original.toLocalDate().equals(date)) changes.put(code, LocalDateTime.ofInstant(utc, ZoneOffset.UTC));
        }
        // 한 대상자의 여러 차수를 같은 버전으로 검증하고 시트 버전은 한 번만 올린다.
        if (!changes.isEmpty() && !repository.changeAssignmentDates(id, changes, version, scope, AuditStamp.current()))
            throw versionConflict();
        return saved;
    }

    public SheetRow get(AccessGrant grant, long id, boolean includeDeleted) {
        requireAction(grant, ProgramAction.READ);
        if (includeDeleted) {
            requireAction(grant, ProgramAction.WRITE);
        }
        return repository.find(id, ScopeSpec.of(grant, reference), includeDeleted)
                .map(row -> project(grant, row))
                .orElseThrow(() -> ApiException.notFound("자료를 찾을 수 없습니다."));
    }

    /** 같은 필터(페이지 제외) 전체 집합의 상태·구역·결과별 정확한 건수. 목록 총건수와 항상 같은 집합이다. */
    public Stats stats(AccessGrant grant, Map<String, String> params) {
        requireAction(grant, ProgramAction.READ);
        return repository.stats(parseQuery(grant, params, false), ScopeSpec.of(grant, reference));
    }

    /** 내보내기용 전체 행. 목록과 같은 필터·범위. 너무 많으면 거부한다(부분 파일로 가장하지 않음). */
    public List<SheetRow> exportRows(AccessGrant grant, Map<String, String> params) {
        requireAction(grant, ProgramAction.READ);
        requireAction(grant, ProgramAction.EXPORT);
        SheetQuery query = parseQuery(grant, params, false);
        List<SheetRow> rows = repository.findAll(query, ScopeSpec.of(grant, reference), SheetQuery.MAX_EXPORT_ROWS + 1);
        if (rows.size() > SheetQuery.MAX_EXPORT_ROWS) {
            throw ApiException.badRequest("TOO_MANY_ROWS", "내보낼 행이 너무 많습니다. 기간·구역 필터로 범위를 좁혀 주세요.");
        }
        return rows;
    }

    public void checkResultCode(String value, String existing) {
        if (value == null || value.isBlank() || value.equals(existing)) return;
        if (!CallingResultCodes.options(reference).contains(value))
            throw ApiException.badRequest("INVALID_CALL_RESULT", "등록된 콜링 결과를 선택해 주세요. 목록이 바뀌었다면 새로고침해 주세요.");
    }

    public static boolean isManpik(String result) {
        return result != null && Set.of("만픽", "만남픽스").contains(result.replace(" ", ""));
    }

    /** Match the effective latest result, including manual corrections. Never export contacts or older attempts. */
    List<Map<String,Object>> manpik(AccessGrant grant, Map<String,String> params, Map<String,String> selection) {
        var rows = exportRows(grant, params).stream().filter(r -> !r.deleted() && isManpik(r.callResult()))
                .filter(r -> selection == null || selection.containsKey(Long.toString(r.id()))).toList();
        var result = new java.util.ArrayList<Map<String,Object>>();
        for (int i = 0; i < rows.size(); i += 200) {
            var batch = rows.subList(i, Math.min(i + 200, rows.size()));
            var items = worksheetItems(grant, batch, false);
            for (int j = 0; j < items.size(); j++) {
                var item = items.get(j);
                item.keySet().retainAll(Set.of("id", "rowVersion", "targetName", "introducerName", "foundDate", "sexCode", "ageText",
                        "residence", "consultTopic", "latestAttempt"));
                if (item.get("latestAttempt") instanceof Map<?,?> call && !isManpik((String) call.get("result")))
                    item.remove("latestAttempt");
                if (selection != null && (!(item.get("latestAttempt") instanceof Map<?,?> latest)
                        || !latest.get("roundCode").equals(selection.get(item.get("id"))))) continue;
                if (item.get("latestAttempt") instanceof Map<?,?> call) {
                    batch.get(j).rounds().stream().filter(r -> r.code().equals(call.get("roundCode")))
                            .map(RoundEntry::callerName).filter(name -> name != null && !name.isBlank())
                            .findFirst().ifPresent(name -> item.put("assignedCallerName", PhoneMasker.maskForDisplay(name)));
                }
                result.add(item);
            }
        }
        return result;
    }

    public List<Lookup> targets(AccessGrant grant, String q, int limit) {
        requireFullWrite(grant);
        return repository.targets(trimOrNull(q, 100), ScopeSpec.of(grant, reference), clamp(limit, 1, 30, 20));
    }

    List<Lookup> teamMembers(AccessGrant grant, List<String> ids) {
        requireAction(grant, ProgramAction.READ);
        var scope = ScopeSpec.of(grant, reference);
        return ids.stream().flatMap(id -> repository.member(id, scope).stream()).toList();
    }

    public List<Lookup> members(AccessGrant grant, String q, int limit) {
        requireAction(grant, ProgramAction.READ);
        return repository.members(trimOrNull(q, 100), ScopeSpec.of(grant, reference), clamp(limit, 1, 500, 20));
    }

    // ================= 쓰기 =================

    public SheetRow create(AccessGrant grant, Map<String, Object> body) {
        requireAction(grant, ProgramAction.WRITE);
        ScopeSpec scope = ScopeSpec.of(grant, reference);
        boolean notion = CallingSheetAccess.notion(grant);
        validateEditPolicy(body, notion, true);
        if (notion) NotionPropertyOptions.validate(body, null);
        Parsed p = parse(body, true, SheetField.NOTES.max());
        checkResultCode((String) p.fields.get(SheetField.CALL_RESULT), null);
        if (notion && p.fields.get(SheetField.SEX_CODE) instanceof String sex) p.fields.put(SheetField.SEX_CODE, SheetColumnFilter.normalize("sexCode", sex));
        if (p.notesAppend != null) appendNotes(p, "");
        if (repository.assignmentOnly()) {
            if (!notion && !MANUAL_FIELDS.containsAll(body.keySet())) throw ApiException.badRequest("INVALID_FIELD", "콜링시트 등록 항목을 확인하세요.");
            validateSheetStatus(p, true);
        }
        if (p.rowVersion != null) {
            throw ApiException.badRequest("INVALID_FIELD", "새 행에는 rowVersion 을 보낼 수 없습니다.");
        }
        Map<SheetField, Object> values = new EnumMap<>(SheetField.class);
        for (SheetField f : SheetField.values()) {
            values.put(f, p.fields.containsKey(f) ? p.fields.get(f) : f.nullable() ? null : "");
        }
        if (isBlank((String) values.get(SheetField.TARGET_NAME))) {
            throw ApiException.badRequest("INVALID_FIELD", "대상자 이름은 필수입니다.");
        }
        checkDistrict((String) values.get(SheetField.REGION_CODE), (String) values.get(SheetField.DISTRICT_CODE), scope,
                true);
        List<RoundEntry> rounds = mergeRounds(List.of(), p.rounds, new ArrayList<>(), new ArrayList<>(), scope);
        checkReferences(values, rounds, p.fields.keySet(), scope);
        if (notion) {
            fillOwnerName(values, p.fields.keySet());
            if (p.fields.containsKey(SheetField.ASSIGNED_USER_ID)) p.fields.put(SheetField.ASSIGNED_USER_NAME, values.get(SheetField.ASSIGNED_USER_NAME));
        }
        requireKeyIfNeeded(p);
        AuditStamp stamp = AuditStamp.current();
        return unitOfWork.execute(() -> repository.executeBatch(() -> {
            repository.lockForWrite();
            var calculator = resultProjection == null ? null : resultProjection.getIfAvailable();
            if (calculator != null && !rounds.isEmpty()) calculator.lockForManualWrite();
            SheetRow created = repository.insert(new NewSheet(values, rounds),
                    id -> {
                        var secrets = sealAll(id, p, null, p.fields.keySet());
                        if (!notion) {
                            // Preserve free-form ages and addresses in the same local fields read by the worksheet.
                            Map<SheetField,Object> profile = new EnumMap<>(SheetField.class);
                            for (var f : List.of(SheetField.AGE_TEXT, SheetField.RESIDENCE))
                                if (p.fields.get(f) instanceof String text && !text.isBlank()) profile.put(f, text);
                            if (profile.isEmpty()) return secrets;
                            return new Secrets(secrets.phone(), SheetLocalEdits.mark(secrets.sourceEnc(), null, profile,
                                    false, false, null, null));
                        }
                        return new Secrets(secrets.phone(), SheetLocalEdits.mark(secrets.sourceEnc(), null, p.fields,
                                false, p.phonePresent,
                                secrets.phone() == null ? null : secrets.phone().envelope(), secrets.phone() == null ? null : secrets.phone().last4()));
                    }, stamp);
            checkAssignmentDuplicate(created.id(), rounds);
            if (!repository.assignmentOnly()) repository.appendAudit(audit("callingSheet.create", created.id(), grant, null, createdJson(created)), stamp);
            return project(grant, created);
        }));
    }

    public SheetRow update(AccessGrant grant, long id, Map<String, Object> body) {
        requireAction(grant, ProgramAction.WRITE);
        ScopeSpec scope = ScopeSpec.of(grant, reference);
        AuditStamp stamp = AuditStamp.current();
        return unitOfWork.execute(() -> repository.executeBatch(() -> {
            repository.lockForWrite();
            Prepared prepared = prepare(grant, scope, id, body);
            SheetRow saved = apply(grant, scope, prepared, stamp);
            if (!prepared.noop()) checkAssignmentDuplicate(id, prepared.update().roundUpserts());
            return saved;
        }));
    }

    /** Save the receipt in the very same version-checked write as the patch, including attempt-only requests. */
    SheetRow applyAutosave(AccessGrant grant, long id, Map<String,Object> body, java.util.function.UnaryOperator<String> receipt) {
        requireAction(grant, ProgramAction.WRITE);
        ScopeSpec scope = ScopeSpec.of(grant, reference);
        repository.lockForWrite();
        Prepared patch = prepare(grant, scope, id, body);
        Update update = patch.noop() ? new Update(Map.of(), List.of(), List.of(), false, null, false, null) : patch.update();
        String source = update.sourceChange() ? update.sourceEnc() : patch.current().sourceEnc();
        var recorded = new Update(update.changes(), update.roundUpserts(), update.roundRemovals(), update.phoneChange(),
                update.phone(), true, receipt.apply(source));
        SheetRow saved = apply(grant, scope, new Prepared(id, patch.current(), patch.expectedVersion(), recorded, false, patch.changed()),
                AuditStamp.current());
        checkAssignmentDuplicate(id, recorded.roundUpserts());
        return saved;
    }

    /**
     * 여러 행을 한 번에 수정(예: 담당자 일괄 배정). 모든 항목을 먼저 검증(범위·버전·형식·참조·봉인 준비)하고 하나라도 실패하면
     * 아무것도 저장하지 않는다(DB 는 같은 트랜잭션, 메모리는 검증 후 반영). 항목 id 중복·최대 100건.
     */
    public List<SheetRow> batch(AccessGrant grant, List<Map<String, Object>> items) {
        requireAction(grant, ProgramAction.WRITE);
        if (items == null || items.isEmpty() || items.size() > MAX_BATCH) {
            throw ApiException.badRequest("INVALID_BATCH", "한 번에 1~" + MAX_BATCH + "건까지 수정할 수 있습니다.");
        }
        ScopeSpec scope = ScopeSpec.of(grant, reference);
        AuditStamp stamp = AuditStamp.current();
        return unitOfWork.execute(() -> repository.executeBatch(() -> {
            repository.lockForWrite();
            List<Prepared> prepared = new ArrayList<>();
            Set<Long> seen = new LinkedHashSet<>();
            for (Map<String, Object> item : items) {
                Object rawId = item == null ? null : item.get("id");
                long id = parseId(rawId);
                if (!seen.add(id)) {
                    throw ApiException.badRequest("INVALID_BATCH", "같은 행이 한 요청에 두 번 들어 있습니다.");
                }
                Map<String, Object> body = new LinkedHashMap<>(item);
                body.remove("id");
                prepared.add(prepare(grant, scope, id, body));
            }
            List<SheetRow> result = new ArrayList<>();
            for (Prepared p : prepared) {
                result.add(apply(grant, scope, p, stamp));
            }
            // 같은 묶음에서 이름·연락처 등도 바뀔 수 있어 모든 변경을 반영한 뒤 커밋 전에 판정한다.
            var assigned = prepared.stream().filter(p -> !p.noop() && RoundEntry.latestAssigned(p.update().roundUpserts()) != null)
                    .map(Prepared::id).toList();
            if (!assigned.isEmpty() && !repository.assignmentDuplicates(assigned).isEmpty()) throw duplicateAssignment();
            return result;
        }));
    }

    public SheetRow delete(AccessGrant grant, long id, Long rowVersion) {
        return setDeleted(grant, id, rowVersion, true);
    }

    public SheetRow undelete(AccessGrant grant, long id, Long rowVersion) {
        return setDeleted(grant, id, rowVersion, false);
    }

    private SheetRow setDeleted(AccessGrant grant, long id, Long rowVersion, boolean deleted) {
        requireAction(grant, ProgramAction.WRITE);
        if (rowVersion == null) {
            throw ApiException.badRequest("ROW_VERSION_REQUIRED", "rowVersion 이 필요합니다.");
        }
        ScopeSpec scope = ScopeSpec.of(grant, reference);
        AuditStamp stamp = AuditStamp.current();
        return unitOfWork.execute(() -> {
            repository.lockForWrite();
            Result r = repository.setDeleted(id, deleted, rowVersion, scope, stamp);
            if (r.outcome() == Outcome.NOT_FOUND) {
                throw ApiException.notFound("자료를 찾을 수 없습니다.");
            }
            if (r.outcome() == Outcome.CONFLICT) {
                throw versionConflict();
            }
            ObjectNode before = JSON.createObjectNode().put("rowVersion", rowVersion).put("deleted", !deleted);
            ObjectNode after = JSON.createObjectNode().put("rowVersion", r.row().rowVersion()).put("deleted", deleted);
            // The DB repository keeps the deletion/restore history with the preserved sheet source envelope.
            if (!repository.assignmentOnly()) repository.appendAudit(audit(deleted ? "callingSheet.delete" : "callingSheet.undelete", id, grant,
                    before.toString(), after.toString()), stamp);
            return project(grant, r.row());
        });
    }

    // ================= 수정 준비/적용 =================

    private record Prepared(long id, SheetRow current, long expectedVersion, Update update, boolean noop,
            List<String> changed) {
    }

    static ApiException pendingAssignment() {
        return ApiException.conflict("ASSIGNMENT_PENDING", "이미 배분된 미진행 건입니다. 결과를 입력하거나 배분 내역에서 담당자를 변경하세요.");
    }

    static ApiException closedAssignment() {
        return ApiException.conflict("ROUND_CLOSED", "완료했거나 이후 차수가 진행된 경우 배분 및 담당 변경·취소를 할 수 없습니다.");
    }

    private void checkAssignmentDuplicate(long id, List<RoundEntry> upserts) {
        if (RoundEntry.latestAssigned(upserts) != null && repository.assignmentDuplicate(id)) throw duplicateAssignment();
    }

    private static ApiException duplicateAssignment() {
        return ApiException.conflict("DUPLICATE_ASSIGNMENT", "같은 대상자로 보이는 행이 여러 건입니다. 중복 여부를 확인한 뒤 배분하세요.");
    }

    private Prepared prepare(AccessGrant grant, ScopeSpec scope, long id, Map<String, Object> body) {
        boolean notion = CallingSheetAccess.notion(grant);
        validateEditPolicy(body, notion, false);
        var calculator = resultProjection == null ? null : resultProjection.getIfAvailable();
        if (calculator != null && (body.containsKey("callResult") || body.containsKey("rounds"))) calculator.lockForManualWrite();
        SheetRow current = repository.find(id, scope, false)
                .orElseThrow(() -> ApiException.notFound("자료를 찾을 수 없습니다."));
        // Legacy cells can contain several appended entries. Allow editing the entire existing memo.
        String previous = notion && body.containsKey("notes") ? inlineNotes(current.notes()) : null;
        Parsed p = parse(body, false, SheetField.NOTES.max() + (previous == null ? 0 : previous.length()));
        if (notion && p.fields.get(SheetField.SEX_CODE) instanceof String sex) p.fields.put(SheetField.SEX_CODE, SheetColumnFilter.normalize("sexCode", sex));
        if (repository.assignmentOnly() && !notion) validateAssignmentPatch(body, p);
        if (p.rowVersion == null) throw ApiException.badRequest("ROW_VERSION_REQUIRED", "rowVersion 이 필요합니다.");
        if (current.rowVersion() != p.rowVersion) {
            throw versionConflict();
        }
        if (notion) NotionPropertyOptions.validate(body, current);
        if (p.notesAppend != null) appendNotes(p, current.notes());
        // 현재 값과 같은 값은 변경이 아니다(마스킹된 값을 그대로 다시 보내도 봉인 보존본을 지우지 않는다).
        Map<SheetField, Object> changes = new EnumMap<>(SheetField.class);
        for (Map.Entry<SheetField, Object> e : p.fields.entrySet()) {
            if (!Objects.equals(visibleValue(current, e.getKey()), e.getValue())) {
                changes.put(e.getKey(), e.getValue());
            }
        }
        // Explicitly entering the same visible text is still a manual result decision.
        // A later notes/assignment edit must never renew this decision by accident.
        boolean manualResult = p.fields.containsKey(SheetField.CALL_RESULT);
        if (manualResult) checkResultCode((String) p.fields.get(SheetField.CALL_RESULT), current.callResult());
        if (manualResult) changes.put(SheetField.CALL_RESULT, p.fields.get(SheetField.CALL_RESULT));
        if (notion) p.fields.forEach((field,value) -> { if (SheetLocalEdits.FIELDS.contains(field)) changes.put(field,value); });
        if (changes.containsKey(SheetField.TARGET_NAME) && isBlank((String) changes.get(SheetField.TARGET_NAME))) {
            throw ApiException.badRequest("INVALID_FIELD", "대상자 이름은 비울 수 없습니다.");
        }
        String region = changes.containsKey(SheetField.REGION_CODE) ? (String) changes.get(SheetField.REGION_CODE)
                : current.regionCode();
        String district = changes.containsKey(SheetField.DISTRICT_CODE) ? (String) changes.get(SheetField.DISTRICT_CODE)
                : current.districtCode();
        checkDistrict(region, district, scope,
                notion || changes.containsKey(SheetField.REGION_CODE) || changes.containsKey(SheetField.DISTRICT_CODE));
        List<RoundEntry> upserts = new ArrayList<>();
        List<String> removals = new ArrayList<>();
        mergeRounds(current.rounds(), p.rounds, upserts, removals, scope);
        // 수기 편집·자동저장도 담당과 실제 이력·이관 결과를 함께 확인한다.
        if (!upserts.isEmpty() || !removals.isEmpty()) {
            var latest = RoundEntry.latestAssigned(current.rounds());
            var completed = current.latestCompletedRound();
            if (java.util.stream.Stream.concat(upserts.stream().map(RoundEntry::code), removals.stream())
                    .anyMatch(code -> code.matches("[1-5]") && RoundEntry.closed(code, latest, completed)))
                throw closedAssignment();
            if (RoundEntry.pending(latest, completed) && upserts.stream()
                    .anyMatch(r -> r.code().matches("[1-5]") && r.code().compareTo(latest) > 0))
                throw pendingAssignment();
        }
        checkReferences(changes, upserts, p.fields.keySet(), scope);
        if (notion || SheetLocalEdits.has(current.sourceEnc(), "assignedUserId")) fillOwnerName(changes, p.fields.keySet());
        Set<SheetField> touched = changes.keySet();
        Parsed effective = p.restrictedTo(touched);
        // Preserve the sealed numbers when the user edits prose around masked digits.
        if (previous != null && previous.contains("***") && changes.get(SheetField.NOTES) instanceof String memo
                && memo.contains("***")) effective.appendNotes = true;
        boolean noop = changes.isEmpty() && upserts.isEmpty() && removals.isEmpty() && !p.phonePresent;
        List<String> changed = new ArrayList<>();
        changes.keySet().forEach(f -> changed.add(f.key()));
        if (p.phonePresent) {
            changed.add("phone");
        }
        upserts.forEach(u -> changed.add("round:" + u.code()));
        removals.forEach(c -> changed.add("round:" + c));
        if (noop) {
            return new Prepared(id, current, p.rowVersion, null, true, changed);
        }
        requireKeyIfNeeded(effective);
        Set<SheetField> sealedFields = new LinkedHashSet<>(touched);
        // A client can re-enter only the masked display of an unchanged value.
        // Keep its existing encrypted numbers while still recording an explicit
        // sheet override/manual result decision. Newly supplied raw numbers replace it.
        sealedFields.removeIf(field -> field.personalText() && Objects.equals(visibleValue(current, field), changes.get(field))
                && p.numbers.getOrDefault(field, List.of()).isEmpty() && !(p.appendNotes && field == SheetField.NOTES));
        Secrets secrets = sealAll(id, effective, current, sealedFields);
        boolean phoneChange = p.phonePresent;
        boolean sourceChange = effective.touchesPersonalText(sealedFields);
        String source = secrets.sourceEnc();
        if (manualResult) {
            source = ManualCallingResult.mark(sourceChange ? source : current.sourceEnc(),
                    calculator == null ? Map.of() : calculator.snapshot(current, scope));
            sourceChange = true;
        }
        {
            var localValues = new EnumMap<SheetField,Object>(SheetField.class);
            changes.forEach((field,value) -> {
                if (SheetLocalEdits.FIELDS.contains(field) && (notion || SheetLocalEdits.has(current.sourceEnc(), field.key())
                        || field == SheetField.ASSIGNED_USER_NAME && SheetLocalEdits.has(current.sourceEnc(), "assignedUserId")))
                    localValues.put(field,value);
            });
            if (!localValues.isEmpty() || notion && p.phonePresent) {
                source = SheetLocalEdits.mark(sourceChange ? source : current.sourceEnc(), current, localValues, false,
                        notion && p.phonePresent, secrets.phone() == null ? null : secrets.phone().envelope(), secrets.phone() == null ? null : secrets.phone().last4());
                sourceChange = true;
            }
            changes.keySet().removeAll(localValues.keySet());
            if (notion) phoneChange = false;
        }
        Update update = new Update(changes, upserts, removals, phoneChange, secrets.phone(), sourceChange,
                source);
        return new Prepared(id, current, p.rowVersion, update, false, changed);
    }

    private SheetRow apply(AccessGrant grant, ScopeSpec scope, Prepared p, AuditStamp stamp) {
        if (p.noop()) {
            return project(grant, p.current());
        }
        Update update = AssignmentHistory.archive(p.current(), p.update(), stamp);
        Result r = repository.update(p.id(), update, p.expectedVersion(), scope, stamp);
        if (r.outcome() == Outcome.NOT_FOUND) {
            throw ApiException.notFound("자료를 찾을 수 없습니다.");
        }
        if (r.outcome() == Outcome.CONFLICT) {
            throw versionConflict();
        }
        if (!repository.assignmentOnly()) {
            ObjectNode before = JSON.createObjectNode().put("rowVersion", p.expectedVersion());
            ObjectNode after = JSON.createObjectNode().put("rowVersion", r.row().rowVersion());
            ArrayNode changed = after.putArray("changed");
            p.changed().forEach(changed::add);
            putDistrict(after, r.row());
            repository.appendAudit(audit("callingSheet.update", p.id(), grant, before.toString(), after.toString()), stamp);
        }
        return project(grant, r.row());
    }

    private static SheetRow project(AccessGrant grant, SheetRow row) {
        return row.withProgressStatus(CallingSheetAccess.notion(grant));
    }

    private void requireFullWrite(AccessGrant grant) {
        requireAction(grant, ProgramAction.WRITE);
        if (repository.assignmentOnly()) {
            throw ApiException.notConnected("DB 콜링시트에서는 담당·회차 배정과 특이사항을 수정할 수 있습니다.");
        }
    }

    private static void validateAssignmentPatch(Map<String, Object> body, Parsed patch) {
        if (!ASSIGNMENT_FIELDS.containsAll(body.keySet())) {
            throw ApiException.badRequest("INVALID_FIELD", "콜링시트에서 수정할 수 없는 항목입니다.");
        }
        validateSheetStatus(patch, false);
    }

    private static void validateEditPolicy(Map<String,Object> body, boolean notion, boolean create) {
        if (body == null) throw ApiException.badRequest("INVALID_BODY", "요청 본문이 필요합니다.");
        if (notion && body.keySet().stream().anyMatch(key -> !NOTION_FIELDS.contains(key)
                    && !(create && "foundDate".equals(key)))
                || !notion && body.containsKey("notesAppend") || body.containsKey("notes") && body.containsKey("notesAppend"))
            throw ApiException.badRequest("INVALID_FIELD", "이 메뉴에서 수정할 수 없는 항목입니다.");
        if (!notion && body.get("manpikInfo") instanceof String text && text.chars().anyMatch(Character::isISOControl))
            throw invalid(SheetField.MANPIK_INFO);
    }

    private void fillOwnerName(Map<SheetField,Object> values, Set<SheetField> requested) {
        if (!requested.contains(SheetField.ASSIGNED_USER_ID) || !values.containsKey(SheetField.ASSIGNED_USER_ID)) return;
        String id = (String) values.get(SheetField.ASSIGNED_USER_ID);
        String name = id == null ? "" : accounts.findById(id).filter(Account::active).map(Account::displayName)
                .orElseThrow(() -> ApiException.badRequest("INVALID_ACCOUNT", "연결할 계정을 찾을 수 없습니다."));
        values.put(SheetField.ASSIGNED_USER_NAME, PhoneMasker.mask(name).text());
    }

    private static Object visibleValue(SheetRow row, SheetField field) {
        return field == SheetField.NOTES ? inlineNotes(row.notes()) : row.value(field);
    }

    private static void appendNotes(Parsed parsed, String existing) {
        if (parsed.notesAppend.isBlank()) return;
        var appended = PhoneMasker.maskMultiline(parsed.notesAppend);
        parsed.fields.put(SheetField.NOTES, existing == null || existing.isEmpty()
                ? appended.text() : inlineNotes(existing) + "  " + appended.text());
        parsed.numbers.put(SheetField.NOTES, appended.numbers());
        parsed.appendNotes = true;
    }

    private static void validateSheetStatus(Parsed patch, boolean create) {
        if (patch.fields.get(SheetField.CALL_STATUS) instanceof String status
                && (status.length() > 20 || !create && status.isBlank())) throw invalid(SheetField.CALL_STATUS);
    }

    // ================= 파싱·검증 =================

    private record RoundInput(String code, boolean remove, boolean labelPresent, String label, boolean userPresent,
            String userId, boolean namePresent, String name, String employeeId) {
    }

    /** 검증이 끝난 요청. fields 는 정규화된 값(개인 문자열은 마스킹됨), masked 는 봉인할 원문 번호. */
    private static final class Parsed {
        final Map<SheetField, Object> fields = new EnumMap<>(SheetField.class);
        final Map<SheetField, List<String>> numbers = new EnumMap<>(SheetField.class);
        boolean phonePresent;
        String phone;
        final List<RoundInput> rounds = new ArrayList<>();
        Long rowVersion;
        String notesAppend;
        boolean appendNotes;

        boolean touchesPersonalText(Set<SheetField> touched) {
            return touched.stream().anyMatch(SheetField::personalText);
        }

        /** 실제로 바뀐 필드의 봉인 대상만 남긴 사본. */
        Parsed restrictedTo(Set<SheetField> touched) {
            Parsed copy = new Parsed();
            copy.phonePresent = phonePresent;
            copy.phone = phone;
            copy.appendNotes = appendNotes;
            numbers.forEach((f, n) -> {
                if (touched.contains(f)) {
                    copy.numbers.put(f, n);
                }
            });
            return copy;
        }
    }

    private Parsed parse(Map<String, Object> body, boolean create, int notesLimit) {
        if (body == null) {
            throw ApiException.badRequest("INVALID_BODY", "요청 본문이 필요합니다.");
        }
        for (String key : body.keySet()) {
            if (!BODY_KEYS.contains(key)) {
                throw ApiException.badRequest("INVALID_FIELD", "허용되지 않은 항목이 있습니다.");
            }
        }
        Parsed p = new Parsed();
        if (body.containsKey("notesAppend")) {
            if (!(body.get("notesAppend") instanceof String)) throw invalid(SheetField.NOTES);
            p.notesAppend = (String) normalize(SheetField.NOTES, body.get("notesAppend"), SheetField.NOTES.max());
        }
        for (SheetField f : SheetField.values()) {
            if (!body.containsKey(f.key())) {
                continue;
            }
            Object value = normalize(f, body.get(f.key()), f == SheetField.NOTES ? notesLimit : f.max());
            if (f.personalText() && value instanceof String s && !s.isEmpty()) {
                PhoneMasker.Masked masked = f.kind() == SheetField.Kind.TEXT ? PhoneMasker.maskMultiline(s) : PhoneMasker.mask(s);
                if (masked.found()) {
                    p.numbers.put(f, masked.numbers());
                }
                value = masked.text();
            }
            p.fields.put(f, value);
        }
        if (body.containsKey("phone")) {
            p.phonePresent = true;
            Object raw = body.get("phone");
            if (raw == null || raw instanceof String s && s.isBlank()) {
                p.phone = null;
            } else if (raw instanceof String s) {
                ContactVault.digitsOf(s);   // 형식 오류는 값을 싣지 않는 400
                p.phone = s.strip();
            } else {
                throw ApiException.badRequest("INVALID_PHONE", "연락처 형식이 올바르지 않습니다(숫자 7~15자리).");
            }
        }
        if (body.containsKey("rowVersion")) {
            Object raw = body.get("rowVersion");
            if (!(raw instanceof Number n) || n.longValue() < 1 || n.doubleValue() != n.longValue()) {
                throw ApiException.badRequest("INVALID_FIELD", "rowVersion 이 올바르지 않습니다.");
            }
            p.rowVersion = n.longValue();
        }
        if (body.containsKey("rounds")) {
            parseRounds(body.get("rounds"), p, create);
        }
        return p;
    }

    private static void parseRounds(Object raw, Parsed p, boolean create) {
        int limit = create ? RoundEntry.MAX_ROUNDS : RoundEntry.MAX_ROUNDS * 2;
        if (!(raw instanceof List<?> list) || list.size() > limit) {
            throw ApiException.badRequest("INVALID_ROUNDS", "회차 변경 목록이 올바르지 않습니다.");
        }
        Set<String> codes = new LinkedHashSet<>();
        for (Object item : list) {
            if (!(item instanceof Map<?, ?> m)) {
                throw ApiException.badRequest("INVALID_ROUNDS", "회차 항목이 올바르지 않습니다.");
            }
            for (Object key : m.keySet()) {
                if (!(key instanceof String k) || !ROUND_KEYS.contains(k)) {
                    throw ApiException.badRequest("INVALID_ROUNDS", "회차에 허용되지 않은 항목이 있습니다.");
                }
            }
            Object codeRaw = m.get("code");
            if (!(codeRaw instanceof String code) || !RoundEntry.CODE.matcher(code.strip()).matches()) {
                throw ApiException.badRequest("INVALID_ROUNDS", "회차 코드가 올바르지 않습니다(영문·숫자·한글·_- 30자).");
            }
            code = RoundEntry.canonicalCode(code.strip());
            if (!codes.add(code)) {
                throw ApiException.badRequest("INVALID_ROUNDS", "같은 회차 코드가 중복되었습니다.");
            }
            boolean remove = Boolean.TRUE.equals(m.get("remove"));
            if (remove && create) {
                throw ApiException.badRequest("INVALID_ROUNDS", "새 행에서는 회차를 삭제할 수 없습니다.");
            }
            String label = roundText(m, "label", 60, "회차 이름");
            String name = roundText(m, "callerName", 100, "회차 담당자");
            String userId = null;
            if (m.get("callerUserId") != null) {
                if (!(m.get("callerUserId") instanceof String s) || !CODE.matcher(s.strip()).matches()
                        || s.strip().length() > 50) {
                    throw ApiException.badRequest("INVALID_ROUNDS", "회차 담당 계정 값이 올바르지 않습니다.");
                }
                userId = s.strip();
            }
            String employeeId = null;
            if (m.get("callerEmployeeId") != null) {
                if (!(m.get("callerEmployeeId") instanceof String id) || !CODE.matcher(id).matches())
                    throw ApiException.badRequest("INVALID_MEMBER", "콜링자 명부 연결을 확인하세요.");
                employeeId = id;
            }
            p.rounds.add(new RoundInput(code, remove, m.containsKey("label"), label, m.containsKey("callerUserId"),
                    userId, m.containsKey("callerName"), name, employeeId));
        }
    }

    private static String roundText(Map<?, ?> m, String key, int max, String label) {
        Object v = m.get(key);
        if (v == null) {
            return null;
        }
        if (!(v instanceof String s)) {
            throw ApiException.badRequest("INVALID_ROUNDS", label + " 값이 올바르지 않습니다.");
        }
        String t = s.strip();
        if (t.length() > max || t.chars().anyMatch(Character::isISOControl)) {
            throw ApiException.badRequest("INVALID_ROUNDS", label + " 값이 올바르지 않습니다(" + max + "자 이내, 한 줄).");
        }
        if (PhoneMasker.containsPhone(t)) {
            throw ApiException.badRequest("INVALID_ROUNDS", label + "에는 연락처를 넣을 수 없습니다.");
        }
        return t.isEmpty() ? null : t;
    }

    /** 현재 회차에 요청을 코드 기준으로 합친다(요청에 없는 회차는 보존). 업서트/삭제 목록도 채운다. */
    private List<RoundEntry> mergeRounds(List<RoundEntry> current, List<RoundInput> inputs,
            List<RoundEntry> upserts, List<String> removals, ScopeSpec scope) {
        Map<String, RoundEntry> byCode = new LinkedHashMap<>();
        current.forEach(r -> byCode.put(r.code(), r));
        Map<String, String> codes = inputs.isEmpty() ? Map.of() : roundCodes();
        for (RoundInput in : inputs) {
            RoundEntry old = byCode.get(in.code());
            if (in.remove()) {
                if (old != null) {
                    byCode.remove(in.code());
                    removals.add(in.code());
                }
                continue;
            }
            if (in.employeeId() != null || repository.assignmentOnly()) {
                String label = codes.get(in.code());
                if (label == null) {
                    throw ApiException.badRequest("INVALID_ROUNDS", "공통코드에 등록된 회차를 선택하세요.");
                }
                if (in.employeeId() == null || in.userPresent()) {
                    throw ApiException.badRequest("INVALID_MEMBER", "조직 명부에서 콜링자를 선택하세요.");
                }
                Lookup member = repository.member(in.employeeId(), scope)
                        .orElseThrow(() -> ApiException.badRequest("INVALID_MEMBER", "연결할 콜링자를 조직 명부에서 찾을 수 없습니다."));
                RoundEntry next = new RoundEntry(in.code(), label, null, PhoneMasker.mask(member.name()).text(), member.id(), old == null ? null : old.assignedAt());
                if (!next.equals(old)) {
                    byCode.put(in.code(), next);
                    upserts.add(next);
                }
                continue;
            }
            String label = in.labelPresent() ? (in.label() == null ? RoundEntry.defaultLabel(in.code()) : in.label())
                    : old != null ? old.label() : RoundEntry.defaultLabel(in.code());
            String userId = in.userPresent() ? in.userId() : old == null ? null : old.callerUserId();
            String name = in.namePresent() ? in.name() : old == null ? null : old.callerName();
            if (in.userPresent() && !in.namePresent() && userId != null) {
                // 계정만 연결하고 이름을 보내지 않으면 계정 표시명을 스냅샷으로 쓴다(원본 표기를 보낸 경우는 그대로 보존).
                name = accounts.findById(userId).filter(Account::active).map(Account::displayName)
                        .map(n -> PhoneMasker.mask(n).text()).orElse(name);
            }
            if (userId == null && (name == null || name.isEmpty())) {
                // 담당자가 없는 회차 행은 두지 않는다(기본 1~5차의 빈 칸은 "행 없음").
                if (old != null) {
                    byCode.remove(in.code());
                    removals.add(in.code());
                }
                continue;
            }
            RoundEntry next = new RoundEntry(in.code(), label, userId, name == null ? "" : name, null, old == null ? null : old.assignedAt());
            if (!next.equals(old)) {
                byCode.put(in.code(), next);
                upserts.add(next);
            }
        }
        if (byCode.size() > RoundEntry.MAX_ROUNDS) {
            throw ApiException.badRequest("INVALID_ROUNDS", "회차는 최대 " + RoundEntry.MAX_ROUNDS + "개입니다.");
        }
        return new ArrayList<>(byCode.values());
    }

    private Object normalize(SheetField f, Object raw, int max) {
        if (raw == null) {
            return f.nullable() ? null : "";
        }
        if (f.kind() == SheetField.Kind.ID) {
            if (raw instanceof Number n && n.longValue() > 0 && n.doubleValue() == n.longValue()) {
                return n.longValue();
            }
            if (raw instanceof String s && DIGITS.matcher(s.strip()).matches() && Long.parseLong(s.strip()) > 0) {
                return Long.parseLong(s.strip());
            }
            if (raw instanceof String s && s.isBlank()) {
                return null;
            }
            throw invalid(f);
        }
        if (!(raw instanceof String s)) {
            throw invalid(f);
        }
        String t = f.kind() == SheetField.Kind.TEXT ? s.replace("\r\n", "\n").replace('\r', '\n').strip() : s.strip();
        if (f == SheetField.NOTES) t = inlineNotes(t);
        if (t.length() > max) {
            throw ApiException.badRequest("INVALID_FIELD", f.label() + " 값이 너무 깁니다(" + max + "자 이내).");
        }
        for (int i = 0; i < t.length(); i++) {
            char c = t.charAt(i);
            boolean control = Character.isISOControl(c);
            if (control && !(f.kind() == SheetField.Kind.TEXT && (c == '\n' || c == '\t'))) {
                throw invalid(f);
            }
        }
        if (t.isEmpty()) {
            return f.nullable() ? null : "";
        }
        return switch (f.kind()) {
            case LINE, TEXT -> t;
            case CODE -> {
                if (!CODE.matcher(t).matches()) {
                    throw invalid(f);
                }
                yield t;
            }
            case DATE -> parseDate(f, t).toString();
            case DATETIME -> parseDateTime(f, t);
            case ID -> throw invalid(f);
        };
    }

    private static LocalDate parseDate(SheetField f, String t) {
        try {
            LocalDate d = LocalDate.parse(t);
            if (d.isBefore(MIN_DATE) || d.isAfter(MAX_DATE)) {
                throw invalid(f);
            }
            return d;
        } catch (DateTimeParseException e) {
            throw invalid(f);
        }
    }

    /** yyyy-MM-dd(시각 없음 = 00:00:00), yyyy-MM-ddTHH:mm[:ss] 또는 공백 구분. */
    private static String parseDateTime(SheetField f, String t) {
        try {
            String s = t.replace(' ', 'T');
            LocalDateTime dt = s.length() == 10 ? LocalDate.parse(s).atStartOfDay()
                    : s.length() == 16 ? LocalDateTime.parse(s + ":00") : LocalDateTime.parse(s);
            if (dt.toLocalDate().isBefore(MIN_DATE) || dt.toLocalDate().isAfter(MAX_DATE)) {
                throw invalid(f);
            }
            return dt.withNano(0).format(java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss"));
        } catch (DateTimeParseException e) {
            throw invalid(f);
        }
    }

    private static ApiException invalid(SheetField f) {
        return ApiException.badRequest("INVALID_FIELD", f.label() + " 값이 올바르지 않습니다.");
    }

    private static void checkDistrict(String region, String district, ScopeSpec scope, boolean enforceScope) {
        if ((region == null) != (district == null)) {
            throw ApiException.badRequest("INVALID_FIELD", "지역과 구역은 함께 지정하거나 함께 비워야 합니다.");
        }
        if (region != null && !DistrictKey.valid(region, district)) {
            throw ApiException.badRequest("INVALID_FIELD", "지역·구역 형식이 올바르지 않습니다.");
        }
        if (enforceScope && !scope.covers(region, district)) {
            throw ApiException.forbidden("OUT_OF_SCOPE", "접근할 수 없는 구역입니다.");
        }
    }

    /**
     * 선택 연결(대상자·명부·계정)을 검증하고 계정 표시명 기본값을 채운다. 오류 메시지에 입력값을 넣지 않는다.
     * 연결은 참조일 뿐이며 연결된 대상자·명부 정보를 이 메뉴가 덮어쓰지 않는다.
     */
    private void checkReferences(Map<SheetField, Object> values, List<RoundEntry> rounds, Set<SheetField> requested,
            ScopeSpec scope) {
        Object target = values.get(SheetField.TARGET_ID);
        if (target instanceof Long id && !repository.targetVisible(id, scope)) {
            throw ApiException.badRequest("INVALID_TARGET", "연결할 대상자를 찾을 수 없습니다.");
        }
        Object member = values.get(SheetField.INTRO_EMPL_ID);
        if (member instanceof String id && repository.member(id, scope).isEmpty()) {
            throw ApiException.badRequest("INVALID_MEMBER", "연결할 인도자(명부)를 찾을 수 없습니다.");
        }
        Object assigned = values.get(SheetField.ASSIGNED_USER_ID);
        if (assigned instanceof String id) {
            Account account = accounts.findById(id).filter(Account::active)
                    .orElseThrow(() -> ApiException.badRequest("INVALID_ACCOUNT", "연결할 계정을 찾을 수 없습니다."));
            if (!repository.assignmentOnly() && requested.contains(SheetField.ASSIGNED_USER_ID)
                    && !requested.contains(SheetField.ASSIGNED_USER_NAME)) {
                values.put(SheetField.ASSIGNED_USER_NAME, PhoneMasker.mask(account.displayName()).text());
            }
        }
        for (RoundEntry r : rounds) {
            if (r.callerUserId() != null && !accounts.findById(r.callerUserId()).filter(Account::active).isPresent()) {
                throw ApiException.badRequest("INVALID_ACCOUNT", "연결할 계정을 찾을 수 없습니다.");
            }
        }
    }

    // ================= 봉인 =================

    private void requireKeyIfNeeded(Parsed p) {
        boolean need = p.phonePresent && p.phone != null || p.numbers.values().stream().anyMatch(l -> !l.isEmpty());
        if (need && !vault.available()) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "CONTACT_KEY_UNAVAILABLE",
                    "연락처 암호화 키가 설정되지 않아 연락처를 저장할 수 없습니다. 관리자에게 문의하세요.");
        }
    }

    /** 확정된 행 ID 로 연락처와 자유 문자열 속 번호를 봉인한다. 기존 SOURCE_ENC 는 바뀐 필드만 교체해 합친다. */
    private Secrets sealAll(long id, Parsed p, SheetRow current, Set<SheetField> touched) {
        String lib = repository.libraryId();
        PhoneSecret phone = p.phonePresent && p.phone != null ? vault.seal(p.phone, CallingSheetAad.phone(lib, id)) : null;
        boolean personal = touched.stream().anyMatch(SheetField::personalText);
        String source = null;
        if (personal) {
            ObjectNode root = SheetLocalEdits.root(current == null ? null : current.sourceEnc());
            ObjectNode fields = SheetLocalEdits.fields(root);
            for (SheetField f : touched) {
                if (!f.personalText()) {
                    continue;
                }
                ArrayNode preserved = p.appendNotes && f == SheetField.NOTES && fields.get(f.key()) instanceof ArrayNode old
                        ? old.deepCopy() : JSON.createArrayNode();
                fields.remove(f.key());
                List<String> numbers = p.numbers.getOrDefault(f, List.of());
                if (!numbers.isEmpty() || !preserved.isEmpty()) {
                    ArrayNode array = preserved;
                    fields.set(f.key(), array);
                    int offset = array.size();
                    for (int i = 0; i < numbers.size(); i++) {
                        array.add(vault.sealText(numbers.get(i), CallingSheetAad.source(lib, id, f.key(), offset + i)));
                    }
                }
            }
            if (fields.size() > 0) {
                source = root.toString();
            } else if (current != null && current.sourceEnc() != null) {
                source = root.toString();
            }
        }
        return new Secrets(phone, source);
    }

    // ================= 질의 파라미터 =================

    SheetQuery parseQuery(AccessGrant grant, Map<String, String> params, boolean paged) {
        var program = grant.programs().get(PROGRAM_ID);
        Boolean pending = switch (params.getOrDefault("pending", "")) {
            case "only" -> Boolean.TRUE;
            case "exclude" -> program != null && CallingSheetAccess.ASSIGN_PROGRAM.equals(program.programId())
                    ? Boolean.FALSE : null;
            case "" -> null;
            default -> throw ApiException.badRequest("INVALID_QUERY", "미진행 조회 조건을 확인하세요.");
        };
        String pendingCaller = trimOrNull(params.get("pendingCaller"), 260);
        if (pendingCaller != null && (!Boolean.TRUE.equals(pending) || !pendingCaller.matches("[EUN]:.+")))
            throw ApiException.badRequest("INVALID_QUERY", "미진행 콜링자 조건을 확인하세요.");
        if (Boolean.TRUE.equals(pending)) {
            params = new LinkedHashMap<>(params);
            // Pending means all outstanding work, independent of the previous view's dates.
            for (var key : List.of("assignedFrom","assignedTo","foundFrom","foundTo","createdFrom","trash")) params.remove(key);
        }
        String region = trimOrNull(params.get("regionCode"), 64);
        String district = trimOrNull(params.get("districtCode"), 64);
        if (region != null && !CODE.matcher(region).matches() || district != null && !CODE.matcher(district).matches()) {
            throw ApiException.badRequest("INVALID_QUERY", "구역 조건이 올바르지 않습니다.");
        }
        if ((region == null) != (district == null)) {
            throw ApiException.badRequest("INVALID_QUERY", "지역과 구역을 함께 지정하세요.");
        }
        String q = trimOrNull(params.get("q"), 100);
        String roundCode = RoundEntry.canonicalCode(trimOrNull(params.get("roundCode"), 30));
        if (roundCode != null && !RoundEntry.CODE.matcher(roundCode).matches()) {
            throw ApiException.badRequest("INVALID_QUERY", "회차 조건이 올바르지 않습니다.");
        }
        String last4 = trimOrNull(params.get("phoneLast4"), 4);
        if (last4 != null && !last4.matches("\\d{4}")) {
            throw ApiException.badRequest("INVALID_QUERY", "끝 네 자리는 숫자 4자리입니다.");
        }
        boolean trash = "true".equalsIgnoreCase(params.get("trash"));
        if (trash && !grant.can(PROGRAM_ID, ProgramAction.WRITE)) {
            throw ApiException.forbidden("FORBIDDEN", "이 기능에 대한 권한이 없습니다.");
        }
        String sort = trimOrNull(params.get("sort"), 30);
        String callResult = trimOrNull(params.get("callResult"), 100);
        if (sort != null && !SheetQuery.SORT_KEYS.contains(sort)) {
            throw ApiException.badRequest("INVALID_QUERY", "정렬 조건이 올바르지 않습니다.");
        }
        boolean desc = !"asc".equalsIgnoreCase(params.get("dir"));
        int size = clamp(intParam(params.get("size")), 1, SheetQuery.MAX_SIZE, 50);
        int page = Math.max(1, intParam(params.get("page")));
        long offset = (page - 1L) * size;
        if (paged && offset > Integer.MAX_VALUE) {
            throw ApiException.badRequest("INVALID_QUERY", "페이지 범위가 올바르지 않습니다.");
        }
        String callerEmployeeId = trimOrNull(params.get("callerEmployeeId"), 64);
        var scope = ScopeSpec.of(grant, reference);
        if (callerEmployeeId != null && repository.member(callerEmployeeId, scope).isEmpty())
            throw ApiException.badRequest("INVALID_MEMBER", "조회할 콜링자를 권한 내 명부에서 선택하세요.");
        boolean mine = "true".equals(params.get("mine"));
        if (mine && callerEmployeeId == null) callerEmployeeId = repository.selfMember(grant.account().id(), grant.account().displayName(), scope)
                .map(Lookup::id).orElse(null);
        LocalDate assignedFrom = date(params.get("assignedFrom")), assignedTo = date(params.get("assignedTo"));
        if (assignedFrom != null && assignedTo != null && assignedFrom.isAfter(assignedTo))
            throw ApiException.badRequest("INVALID_QUERY", "배정기간 종료일은 시작일 이후여야 합니다.");
        if (assignedTo != null && assignedTo.equals(LocalDate.MAX))
            throw ApiException.badRequest("INVALID_QUERY", "배정기간 날짜가 올바르지 않습니다.");
        return new SheetQuery(q, region, district, trimOrNull(params.get("callStatus"), 60),
                callResult, date(params.get("foundFrom")), date(params.get("foundTo")),
                date(params.get("createdFrom")), trimOrNull(params.get("assignedUserId"), 50),
                enumParam(params.get("assigned")), enumParam(params.get("manpik")), roundCode,
                roundCode == null ? null : "none".equals(params.get("roundState")) ? "none" : "has", last4, trash,
                sort == null ? "foundDate" : sort, desc, paged ? (int) offset : 0, paged ? size : 0)
                .withNotion(CallingSheetAccess.notion(grant) || "true".equalsIgnoreCase(params.get("notion")))
                .withAdvanced(SheetAdvancedFilter.parse(params.get("rules")), SheetSort.parse(params.get("sortBy")))
                .withColumns(SheetColumnFilter.parse(params.get("columns")))
                .withAssignment(new SheetAssignmentQuery(callerEmployeeId, mine ? grant.account().id() : null,
                        assignedFrom, assignedTo, false, pending, pendingCaller))
                .withNames(trimOrNull(params.get("targetName"),100), trimOrNull(params.get("introducerName"),100));
    }

    private static String enumParam(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        if (!value.equals("any") && !value.equals("none")) {
            throw ApiException.badRequest("INVALID_QUERY", "조건 값이 올바르지 않습니다.");
        }
        return value;
    }

    private static LocalDate date(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return LocalDate.parse(value.strip());
        } catch (DateTimeParseException e) {
            throw ApiException.badRequest("INVALID_QUERY", "날짜 조건이 올바르지 않습니다(yyyy-MM-dd).");
        }
    }

    private static int intParam(String value) {
        if (value == null || value.isBlank()) {
            return 0;
        }
        try {
            return Integer.parseInt(value.strip());
        } catch (NumberFormatException e) {
            throw ApiException.badRequest("INVALID_QUERY", "숫자 조건이 올바르지 않습니다.");
        }
    }

    private static int clamp(int value, int min, int max, int fallback) {
        return value == 0 ? fallback : Math.max(min, Math.min(max, value));
    }

    private static String trimOrNull(String value, int max) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String t = value.strip();
        if (t.length() > max || t.chars().anyMatch(Character::isISOControl)) {
            throw ApiException.badRequest("INVALID_QUERY", "조건 값이 올바르지 않습니다.");
        }
        return t;
    }

    private static long parseId(Object raw) {
        if (raw instanceof Number n && n.longValue() > 0) {
            return n.longValue();
        }
        if (raw instanceof String s && DIGITS.matcher(s.strip()).matches() && Long.parseLong(s.strip()) > 0) {
            return Long.parseLong(s.strip());
        }
        throw ApiException.badRequest("INVALID_BATCH", "행 ID 가 올바르지 않습니다.");
    }

    // ================= 공통 =================

    private static void requireAction(AccessGrant grant, ProgramAction action) {
        if (!grant.canAll(PROGRAM_ID, ProgramAction.ACCESS, action)) {
            throw ApiException.forbidden("FORBIDDEN", "이 기능에 대한 권한이 없습니다.");
        }
    }

    private static boolean isBlank(String s) {
        return s == null || s.isBlank();
    }

    static ApiException versionConflict() {
        return ApiException.conflict("VERSION_CONFLICT", "다른 사용자가 먼저 수정했습니다. 새로 고침한 뒤 다시 시도하세요.");
    }

    private static AuditEntry audit(String action, long id, AccessGrant grant, String before, String after) {
        return new AuditEntry(action, id, grant.accountId(), grant.account().displayName(), before, after);
    }

    /** 감사 범위를 판별할 수 있도록 구역 코드만 기록한다. */
    private static void putDistrict(ObjectNode node, SheetRow row) {
        node.put("regionCode", row.regionCode());
        node.put("districtCode", row.districtCode());
    }

    private static String createdJson(SheetRow row) {
        ObjectNode node = JSON.createObjectNode().put("rowVersion", row.rowVersion());
        putDistrict(node, row);
        node.put("hasPhone", row.hasPhone());
        node.put("roundCount", row.rounds().size());
        return node.toString();
    }

    // ================= 응답 변환 =================

    /** API 응답용 맵. 연락처 원문·암호문·봉인본은 없다. 값이 없는 키는 null(JSON 에서는 생략될 수 있음). */
    public static Map<String, Object> view(SheetRow r) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", Long.toString(r.id()));
        for (SheetField f : SheetField.values()) {
            Object v = visibleValue(r, f);
            m.put(f.key(), v instanceof Long l ? Long.toString(l) : v);
        }
        m.put("phoneLast4", r.phoneLast4());
        m.put("applicationRemarks", r.applicationRemarks());
        m.put("hasPhone", r.hasPhone());
        m.put("rounds", r.rounds().stream().map(x -> {
            Map<String, Object> rm = new LinkedHashMap<>();
            rm.put("code", x.code());
            rm.put("label", x.label());
            rm.put("callerUserId", x.callerUserId());
            rm.put("callerEmployeeId", x.callerEmployeeId());
            rm.put("callerName", x.callerName());
            rm.put("assignedAt", x.assignedAt());
            return rm;
        }).toList());
        var beforeMerge = new LinkedHashMap<String, String>();
        var migrated = MigratedRoundResults.read(r.sourceEnc(), beforeMerge);
        if (!migrated.isEmpty()) m.put("roundMigrated", migrated);
        if (!beforeMerge.isEmpty()) m.put("roundBeforeMerge", beforeMerge);
        m.put("rowVersion", r.rowVersion());
        m.put("deleted", r.deleted());
        m.put("createdAt", r.createdAt());
        m.put("updatedAt", r.updatedAt());
        return m;
    }
}
