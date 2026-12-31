package com.smoa.dailyevangelism;

import static com.smoa.dailyevangelism.DailyEvangelismRules.databaseDate;
import static com.smoa.dailyevangelism.DailyEvangelismRules.storedDate;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Pattern;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Repository;

import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.dailyevangelism.DailyEvangelismData.Change;
import com.smoa.dailyevangelism.DailyEvangelismData.Employee;
import com.smoa.dailyevangelism.DailyEvangelismData.NewPerson;
import com.smoa.dailyevangelism.DailyEvangelismData.Person;
import com.smoa.dailyevangelism.DailyEvangelismData.RecordedActivity;
import com.smoa.dailyevangelism.DailyEvangelismData.Stage;
import com.smoa.dailyevangelism.DailyEvangelismData.TargetChange;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.ReferenceRepository;

@Repository
@Profile({"local", "prod"})
class MyBatisDailyEvangelismRepository implements DailyEvangelismRepository {
    private static final Pattern WEEK_START = Pattern.compile("[0-6]|\"[0-6]\"");
    private final DailyEvangelismMapper mapper;
    private final ReferenceRepository reference;
    private final String compatibilityKey;
    private final com.smoa.module.mapper.RecordsMapper recordMapper;
    private final DailyDeletionMapper deletionMapper;
    private final com.smoa.crypto.ContactVault vault;
    private final ApplicationEventPublisher events;

    MyBatisDailyEvangelismRepository(DailyEvangelismMapper mapper, LibraryContext library, ReferenceRepository reference,
            com.smoa.module.mapper.RecordsMapper recordMapper, DailyDeletionMapper deletionMapper,com.smoa.crypto.ContactVault vault,
            ApplicationEventPublisher events) {
        this.events = events;
        this.vault=vault;
        this.mapper = mapper;
        this.recordMapper = recordMapper;
        this.deletionMapper = deletionMapper;
        this.reference = reference;
        this.compatibilityKey = library.id();
    }

    @Override
    public List<Employee> roster(DistrictKey district, LocalDate date) {
        var parameters = query(district, date, date);
        parameters.put("rosterSort", reference.hasRosterSort());
        return mapper.roster(parameters).stream().map(row -> new Employee(
                number(row, "employeeId"), text(row, "name"), text(row, "className"), text(row,"titleName")))
                .sorted(ActivityRosterOrder.employees()).toList();
    }

    @Override public void lockDeletionWrites() { recordMapper.lockBusinessWrites(compatibilityKey,AuditStamp.current()); }
    private Map<String,Object> deletionQuery(long id) {
        var query=new HashMap<String,Object>(); query.put("storageKey",compatibilityKey); query.put("personId",id);
        query.put("lock",!org.springframework.transaction.support.TransactionSynchronizationManager.isCurrentTransactionReadOnly());
        query.put("stamp",AuditStamp.current());
        if (id>0) {
            var person=deletionMapper.person(query);
            if (!person.isEmpty()) query.put("sheetIds",DailyDeletionLinks.resolve(vault,"SYSTEM",person.getFirst(),deletionMapper.unlinkedSheets(query)));
        }
        return query;
    }
    @Override public List<Long> verifiedUnlinkedSheetIds(long personId) {
        if (personId<1) return List.of();
        // deletionQuery only reads candidates and uses full-contact verification with the legacy SYSTEM AAD.
        return ((List<?>)deletionQuery(personId).getOrDefault("sheetIds",List.of())).stream()
                .map(value->Long.valueOf(value.toString())).toList();
    }
    @Override public List<DailyDeletionData.Request> deletionRequests() {
        return deletionMapper.requests(Map.of("storageKey",compatibilityKey)).stream().map(value -> {
            try { return SNAPSHOT_JSON.readValue(value,DailyDeletionData.Request.class); }
            catch (com.fasterxml.jackson.core.JsonProcessingException e) { throw new IllegalStateException("삭제 상신을 읽을 수 없습니다."); }
        }).toList();
    }
    @Override public void saveDeletionRequest(DailyDeletionData.Request request,boolean create) {
        var row=deletionQuery(0); row.put("code","FBDEL1_"+request.id());
        try { row.put("value",SNAPSHOT_JSON.writeValueAsString(request)); }
        catch (com.fasterxml.jackson.core.JsonProcessingException e) { throw new IllegalStateException("삭제 상신을 저장할 수 없습니다."); }
        int count=create ? deletionMapper.insertRequest(row) : deletionMapper.updateRequest(row);
        if(count!=1) throw new IllegalStateException("삭제 상신 저장 결과가 1건이 아닙니다.");
    }
    private List<Object> deletionState(long id) {
        var query=deletionQuery(id);
        var people=deletionMapper.person(query);
        var sheets=deletionMapper.sheets(query);
        var calls=deletionMapper.calls(query);
        for(var row:calls) {
            Object linked=row.get("PERSON_ID");
            if(linked!=null && Long.parseLong(linked.toString())!=id)
                throw ApiException.conflict("DELETE_LINK_CONFLICT","다른 대상자와 연결된 콜링이 있어 삭제할 수 없습니다.");
        }
        var events=deletionMapper.events(query);
        var owners=deletionMapper.callOwners(query);
        if(owners.stream().anyMatch(row -> row.get("sheetId")!=null && (row.get("personId")==null
                ? !((java.util.List<?>)query.getOrDefault("sheetIds",java.util.List.of())).contains(Long.parseLong(row.get("sheetId").toString()))
                : Long.parseLong(row.get("personId").toString())!=id)))
            throw ApiException.conflict("DELETE_LINK_CONFLICT","콜링이 다른 콜링시트에 연결되어 있어 삭제할 수 없습니다.");
        return List.of(people,sheets,calls,deletionMapper.assignments(query),deletionMapper.sheetCalls(query),events,owners);
    }
    @Override public String deletionFingerprint(DistrictKey district,long id) { return DailyDeletionData.digest(deletionState(id)); }
    @Override public Map<String,Long> deletionImpact(long id) {
        if(id<0) return Map.of("people",0L,"callingSheets",0L,"calls",0L,"newFindings",0L);
        var query=deletionQuery(id); query.put("lock",false);
        return Map.of("people",(long)deletionMapper.person(query).size(),"callingSheets",(long)deletionMapper.sheets(query).size(),
                "calls",(long)deletionMapper.calls(query).size(),"newFindings",(long)deletionMapper.events(query).size());
    }
    @Override public void deleteNewFinding(DistrictKey district,long id,AuditStamp stamp) {
        var query=deletionQuery(id); query.put("stamp",stamp);
        deletionState(id);
        var documents=deletionMapper.documents(query);
        try {
            for(var document:documents) {
                String code=Objects.toString(document.get("code")),value=Objects.toString(document.get("value"));
                String next;
                if(code.startsWith("DR1_")) {
                    var before=SNAPSHOT_JSON.readValue(value,DailyEvangelismData.Snapshot.class);
                    var after=DailyDeletionData.without(before,Long.toString(id));
                    if(before.equals(after)) continue;
                    next=SNAPSHOT_JSON.writeValueAsString(after);
                } else {
                    List<DailyEvangelismData.DraftEdit> before=SNAPSHOT_JSON.readValue(value,new com.fasterxml.jackson.core.type.TypeReference<>() {});
                    var after=before.stream().filter(e -> e.id()!=id).toList();
                    if(before.size()==after.size()) continue;
                    next=SNAPSHOT_JSON.writeValueAsString(after);
                }
                var update=new HashMap<>(query); update.put("code",code); update.put("value",next);
                if(deletionMapper.updateDocument(update)!=1) throw new IllegalStateException("일보 삭제 반영에 실패했습니다.");
            }
        } catch(com.fasterxml.jackson.core.JsonProcessingException e) { throw new IllegalStateException("일보 보관 정보를 읽을 수 없습니다."); }
        deletionMapper.archiveApplications(query);
        var callIds=deletionMapper.calls(query).stream().map(r -> Long.parseLong(r.get("CALL_ID").toString())).toList();
        query.put("callIds",callIds);
        deletionMapper.deleteSheetCalls(query);
        if(!callIds.isEmpty()) deletionMapper.deleteCalls(query);
        deletionMapper.deleteAssignments(query);
        if (!((java.util.List<?>)query.getOrDefault("sheetIds",java.util.List.of())).isEmpty()) deletionMapper.archiveUnlinkedSheets(query);
        deletionMapper.deleteSheets(query); deletionMapper.deleteEvents(query);
        if(deletionMapper.deletePerson(query)!=1) throw DailyEvangelismService.stale();
    }

    @Override
    public List<RecordedActivity> activity(DistrictKey district, LocalDate from, LocalDate to) {
        var parameters = query(district, from, to);
        parameters.put("rosterSort", reference.hasRosterSort());
        return mapper.activity(parameters).stream().map(row -> new RecordedActivity(
                storedDate(row.get("date")), number(row, "employeeId"), text(row, "name"), text(row, "className"),
                status(row.get("status")),text(row,"titleName"))).filter(row -> row.date() != null && row.status() >= 1)
                .sorted(ActivityRosterOrder.activities()).toList();
    }

    @Override
    public void saveActivity(DistrictKey district, LocalDate date, Map<Long, Integer> selections, AuditStamp stamp) {
        var values = query(district, date, date);
        values.put("stamp", stamp);
        for (Long id : selections.keySet().stream().sorted().toList()) {
            Integer status = selections.get(id);
            values.put("employeeId", id);
            values.put("status", status == null ? null : "AT" + status);
            if (status == null) mapper.deleteActivity(values);
            else mapper.upsertActivity(values);
        }
    }

    private static final com.fasterxml.jackson.databind.ObjectMapper SNAPSHOT_JSON =
            new com.fasterxml.jackson.databind.ObjectMapper().findAndRegisterModules();

    private Map<String,Object> snapshotQuery(DistrictKey scope, LocalDate from, LocalDate to) {
        return storedDayQuery(scope,from,to,"DR1_");
    }

    private static String districtDigest(DistrictKey scope) {
        String identity = scope.regionCode().length() + ":" + scope.regionCode() + scope.districtCode();
        return org.apache.commons.codec.digest.DigestUtils.sha256Hex(identity);
    }

    private Map<String,Object> exclusionsQuery(DistrictKey scope) {
        return new HashMap<>(Map.of("storageKey",compatibilityKey,"fromKey","DAE1_" + districtDigest(scope)));
    }

    @Override public Set<Long> attendanceExclusions(DistrictKey scope) {
        var value = mapper.selectDraft(exclusionsQuery(scope));
        if (value == null) return Set.of();
        try {
            var ids = SNAPSHOT_JSON.readValue(value, Long[].class);
            return Set.of(ids);
        } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
            throw new IllegalStateException("전도일보 출결 제외 명단을 읽을 수 없습니다.");
        }
    }

    @Override public void saveAttendanceExclusions(DistrictKey scope, Set<Long> ids, AuditStamp stamp) {
        var row = exclusionsQuery(scope);
        row.put("stamp",stamp);
        try {
            row.put("value",SNAPSHOT_JSON.writeValueAsString(ids.stream().sorted().map(String::valueOf).toList()));
        } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
            throw new IllegalStateException("전도일보 출결 제외 명단을 저장할 수 없습니다.");
        }
        mapper.upsertAttendanceExclusions(row);
    }

    private Map<String,Object> storedDayQuery(DistrictKey scope, LocalDate from, LocalDate to, String group) {
        String prefix = group + districtDigest(scope) + "_";
        return new HashMap<>(Map.of("storageKey",compatibilityKey,"fromKey",prefix + databaseDate(from),"toKey",prefix + databaseDate(to)));
    }

    @Override
    public void lockDistrict(DistrictKey scope) {
        if (mapper.lockDistrict(Map.of("regionCode",scope.regionCode(),"districtCode",scope.districtCode())) == null)
            throw ApiException.notFound("구역을 찾을 수 없습니다.");
    }

    @Override
    public boolean isConfirmed(DistrictKey scope, LocalDate day) {
        return mapper.confirmedDay(snapshotQuery(scope,day,day))!=null;
    }

    @Override
    public boolean readConfirmation(DistrictKey scope, LocalDate day) {
        var query=snapshotQuery(scope,day,day);
        query.put("readOnly",true);
        return mapper.confirmedDay(query)!=null;
    }

    @Override public LocalDate latestDistrictConfirmation(DistrictKey scope, boolean currentRead) {
        return latestStoredDay(scope,"DR1_",false,currentRead);
    }

    @Override public LocalDate latestRegionalFinalization(String region, boolean currentRead) {
        return latestStoredDay(new DistrictKey(region,"ALL"),"DF1_",true,currentRead);
    }

    private LocalDate latestStoredDay(DistrictKey scope, String group, boolean finalization, boolean currentRead) {
        var query=storedDayQuery(scope,LocalDate.of(1000,1,1),LocalDate.of(9999,12,31),group);
        query.put("finalization",finalization);
        query.put("currentRead",currentRead);
        return storedDate(mapper.latestConfirmedDay(query));
    }

    @Override public void cancelConfirmation(DistrictKey scope, LocalDate day, AuditStamp stamp) {
        if (mapper.deleteDraft(snapshotQuery(scope,day,day)) > 0)
            events.publishEvent(new DailyConfirmationSignal.Changed());
    }
    private Map<String,Object> finalizationQuery(String region, LocalDate day) {
        return storedDayQuery(new DistrictKey(region,"ALL"),day,day,"DF1_");
    }
    @Override public boolean isFinalized(String region, LocalDate day) {
        return "true".equals(mapper.selectDraft(finalizationQuery(region,day)));
    }
    @Override public void setFinalized(String region, LocalDate day, boolean finalized, AuditStamp stamp) {
        var query=finalizationQuery(region,day);
        query.put("snapshot",Boolean.toString(finalized)); query.put("stamp",stamp);
        if(mapper.upsertFinalization(query)!=1 && !Boolean.toString(finalized).equals(mapper.selectDraft(query)))
            throw new IllegalStateException("최종확정 상태를 저장하지 못했습니다.");
    }

    @Override
    public Map<LocalDate,DailyEvangelismData.Snapshot> snapshots(DistrictKey scope, LocalDate from, LocalDate to) {
        Map<LocalDate,DailyEvangelismData.Snapshot> days = new HashMap<>();
        for (var row : mapper.snapshots(snapshotQuery(scope,from,to))) {
            try {
                days.put(storedDate(row.get("day")),SNAPSHOT_JSON.readValue(text(row,"snapshot"),DailyEvangelismData.Snapshot.class));
            } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
                throw new IllegalStateException("확정된 일보 자료를 읽을 수 없습니다.",e);
            }
        }
        return days;
    }

    @Override
    public void confirm(DistrictKey scope, LocalDate day, DailyEvangelismData.Snapshot snapshot, AuditStamp stamp) {
        var row = snapshotQuery(scope,day,day);
        try {
            row.put("snapshot",SNAPSHOT_JSON.writeValueAsString(snapshot));
        } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
            throw new IllegalStateException("일보를 확정할 수 없습니다.",e);
        }
        row.put("stamp",stamp);
        if (mapper.insertConfirmation(row) > 0)
            events.publishEvent(new DailyConfirmationSignal.Changed());
    }

    @Override public List<LocalDate> draftDays(DistrictKey district,long personId,LocalDate from) {
        var row=storedDayQuery(district,from,LocalDate.of(9999,12,31),"DD1_");
        row.put("personId",personId);
        return mapper.targetDraftDays(row).stream().map(DailyEvangelismRules::storedDate).toList();
    }

    @Override
    public List<DailyEvangelismData.DraftEdit> draft(DistrictKey district,LocalDate day) {
        String value = mapper.selectDraft(storedDayQuery(district,day,day,"DD1_"));
        if (value == null) return List.of();
        try {
            return SNAPSHOT_JSON.readValue(value,new com.fasterxml.jackson.core.type.TypeReference<>() {});
        } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
            throw new IllegalStateException("작성 중인 전도일보를 읽을 수 없습니다.",e);
        }
    }

    @Override
    public void saveDraft(DistrictKey district,LocalDate day,List<DailyEvangelismData.DraftEdit> edits,AuditStamp stamp) {
        var row = storedDayQuery(district,day,day,"DD1_");
        if (edits.isEmpty()) {
            mapper.deleteDraft(row);
            return;
        }
        try {
            row.put("snapshot", SNAPSHOT_JSON.writeValueAsString(edits));
        } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
            throw new IllegalStateException("작성 중인 전도일보를 저장할 수 없습니다.",e);
        }
        row.put("stamp",stamp);
        mapper.upsertDraft(row);
    }

    @Override public Map<String,DailyEvangelismData.DraftBaseline> baselines(DistrictKey district,LocalDate day) {
        String value=mapper.selectDraft(storedDayQuery(district,day,day,"DB1_"));
        if(value==null)return Map.of();
        try { return SNAPSHOT_JSON.readValue(value,new com.fasterxml.jackson.core.type.TypeReference<>() {}); }
        catch(com.fasterxml.jackson.core.JsonProcessingException e) { throw new IllegalStateException("일보 변경 비교 기준을 읽을 수 없습니다."); }
    }
    @Override public void saveBaselines(DistrictKey district,LocalDate day,Map<String,DailyEvangelismData.DraftBaseline> values,AuditStamp stamp) {
        var row=storedDayQuery(district,day,day,"DB1_");
        try { row.put("snapshot",SNAPSHOT_JSON.writeValueAsString(values)); }
        catch(com.fasterxml.jackson.core.JsonProcessingException e) { throw new IllegalStateException("일보 변경 비교 기준을 저장할 수 없습니다."); }
        row.put("stamp",stamp);mapper.upsertBaseline(row);
    }

    private Map<String,Object> createRequestQuery(String key) {
        if (key == null || !key.matches("DC1_[a-f0-9]{64}")) throw new IllegalArgumentException("Invalid report request key");
        return new HashMap<>(Map.of("storageKey",compatibilityKey,"fromKey",key));
    }

    @Override public String createRequest(String key) { return mapper.selectDraft(createRequestQuery(key)); }

    @Override public void recordCreateRequest(String key,String value,AuditStamp stamp) {
        var row=createRequestQuery(key);row.put("snapshot",value);row.put("stamp",stamp);
        try {
            if (mapper.insertCreateRequest(row)!=1) throw ApiException.conflict("REPORT_CREATE_REQUEST_CONFLICT","등록 요청이 이미 처리되었습니다. 일보를 다시 조회해 주세요.");
        } catch (org.springframework.dao.DuplicateKeyException conflict) {
            // The enclosing saveForm transaction also rolls back its newly appended draft.
            throw ApiException.conflict("REPORT_CREATE_REQUEST_CONFLICT","등록 요청이 이미 처리되었습니다. 일보를 다시 조회해 주세요.");
        }
    }

    @Override
    public List<DailyEvangelismData.DatedTarget> reportTargets(DistrictKey scope, LocalDate day) {
        var query=targetQuery(scope,day);
        Map<Long,List<Change>> events=new HashMap<>();
        if (Boolean.TRUE.equals(query.get("journalAvailable"))) {
            for (var row : mapper.scopedJournal(query)) {
                long id=number(row,"personId");
                var date=storedDate(row.get("day"));
                if (date!=null) events.computeIfAbsent(id,k->new java.util.ArrayList<>()).add(new Change(date,Long.toString(id),
                        null,text(row,"kind"),text(row,"fromStage"),text(row,"toStage"),text(row,"reason"),null,null,null,null,null));
            }
        }
        return mapper.targets(query).stream().map(row->DailyTargetHistory.at(person(row),row,
                events.getOrDefault(number(row,"personId"),List.of()),day)).filter(Objects::nonNull).toList();
    }

    @Override
    public List<Person> targets(DistrictKey district, LocalDate date) {
        return mapper.targets(targetQuery(district, date)).stream().map(MyBatisDailyEvangelismRepository::person).toList();
    }

    private List<Map<String,Object>> qualificationRows(DistrictKey district, List<Long> personIds) {
        if (personIds.isEmpty() || !mapper.intakeAvailable()) return List.of();
        return mapper.qualificationDecisions(Map.of("storageKey",compatibilityKey,"personIds",personIds,
                "regionCode",district.regionCode(),"districtCode",district.districtCode()));
    }

    private static boolean knownDecision(String decision) {
        return "O".equals(decision) || "X".equals(decision) || "REVIEW".equals(decision);
    }

    @Override
    public String qualificationApplicationId(DistrictKey district, long personId) {
        var rows = qualificationRows(district,List.of(personId));
        if (rows.size()!=1 || number(rows.getFirst(),"personId")!=personId
                || !knownDecision(text(rows.getFirst(),"decision"))) return null;
        return text(rows.getFirst(),"applicationId");
    }

    @Override
    public Map<String,String> qualificationDecisions(DistrictKey district, List<Long> personIds) {
        var result = new HashMap<String,String>();
        for (var row : qualificationRows(district,personIds)) {
            String decision = text(row,"decision");
            if (knownDecision(decision))
                result.put(Long.toString(number(row,"personId")),decision);
        }
        return Map.copyOf(result);
    }

    @Override
    public List<Person> pendingIntake() {
        if (!mapper.intakeAvailable()) return List.of();
        return mapper.pendingIntake(Map.of("intakeAvailable", true, "journalAvailable", false,"storageKey",compatibilityKey)).stream()
                .map(MyBatisDailyEvangelismRepository::person).toList();
    }

    @Override
    public Person assignIntake(DistrictKey district, LocalDate date, long personId, Employee employee,
            String revision, AuditStamp stamp) {
        if (!mapper.intakeAvailable()) throw ApiException.notFound("미배정 여백 접수를 찾을 수 없습니다.");
        var values = query(district, date, date);
        values.put("intakeAvailable", true);
        values.put("journalAvailable", false);
        values.put("personId", personId);
        values.put("employeeId", employee.id());
        values.put("employeeName", employee.name());
        values.put("stamp", stamp);
        var pending = mapper.lockPendingIntake(values);
        if (pending == null) throw ApiException.notFound("미배정 여백 접수를 찾을 수 없습니다.");
        if (!person(pending).revision().equals(revision)) throw DailyEvangelismService.stale();
        if (mapper.assignIntakeSheet(values) != 1 || mapper.assignIntakeTarget(values) != 1) {
            throw DailyEvangelismService.stale();
        }
        return requiredTarget(district, date, personId);
    }

    @Override
    public Person lockTarget(DistrictKey district, LocalDate date, long id) {
        var values = targetQuery(district, date);
        values.put("personId", id);
        Map<String, Object> row = mapper.lockTarget(values);
        return row == null ? null : person(row);
    }

    @Override
    public Person createTarget(NewPerson input, AuditStamp stamp) {
        requireJournal();
        var values = query(input.district(), input.date(), input.date());
        values.put("date", databaseDate(input.date()));
        values.put("employeeId", input.employee().id());
        values.put("employeeName", input.employee().name());
        values.put("className", input.employee().className());
        values.put("name", input.name());
        values.put("findDate", databaseDate(input.findDate()));
        values.put("type1", input.type1());
        values.put("type2", input.type2());
        values.put("toStage", input.stageCode());
        values.put("stamp", stamp);
        includeIntroducerSnapshot(values);
        mapper.insertTarget(values);
        long id = number(values, "personId");
        values.put("kind", "NEW");
        mapper.insertChange(values);
        return requiredTarget(input.district(), input.date(), id);
    }

    @Override
    public Map<String, Object> targetForm(DistrictKey district, long personId) {
        return targetForm(district,personId,null,true);
    }
    @Override
    public Map<String,Object> readTargetForm(DistrictKey district,long personId) {
        return targetForm(district,personId,null,false);
    }
    @Override public Map<String,Object> targetFormOn(DistrictKey district,long personId,LocalDate day) {
        return targetForm(district,personId,day,true);
    }
    @Override public Map<String,Object> readTargetFormOn(DistrictKey district,long personId,LocalDate day) {
        return targetForm(district,personId,day,false);
    }
    private Map<String,Object> targetForm(DistrictKey district,long personId,LocalDate day,boolean lock) {
        var data = day==null ? new HashMap<String,Object>() : targetQuery(district,day);
        data.put("lockTarget",lock);
        data.put("regionCode", district.regionCode());
        data.put("districtCode", district.districtCode());
        data.put("personId", personId);
        data.put("shape", recordMapper.selectCanonicalPeopleShape());
        return mapper.targetForm(data);
    }

    @Override
    public void saveTargetForm(Map<String, Object> values) {
        if (mapper.saveTargetForm(values) != 1) throw DailyEvangelismService.stale();
    }

    @Override
    public LocalDate latestReturnDate(long personId) {
        requireJournal();
        return storedDate(mapper.latestReturnDate(personId));
    }

    @Override
    public LocalDate firstDropDate(long personId) {
        return storedDate(mapper.firstDropDate(Map.of("personId",personId,"journalAvailable",mapper.journalAvailable())));
    }

    @Override
    public Map<String,LocalDate> firstDropDates(List<Long> personIds) {
        if(personIds.isEmpty())return Map.of();
        var dates=new HashMap<String,LocalDate>();
        for(var row:mapper.firstDropDates(Map.of("personIds",personIds,"journalAvailable",mapper.journalAvailable()))) {
            var date=storedDate(row.get("firstDropDate"));
            if(date!=null)dates.put(Long.toString(number(row,"personId")),date);
        }
        return Map.copyOf(dates);
    }

    @Override
    public void saveDropout(Map<String,Object> row) {
        // targetForm locks PERSON_MSTR and saveTargetForm checks its revision in the same transaction.
        Object previous = row.get("priorDropDate"), next = row.get("dropDate");
        if(previous!=null && next==null)throw DailyEvangelismRules.newSubmissionRequired();
        if (previous != null || next != null) {
            requireJournal();
            Long currentLog = previous == null ? null : mapper.currentDropLog(row);
            if (currentLog == null) {
                // Materialize an imported drop before clearing its only effective date.
                var snapshot = new HashMap<>(row);
                if (row.get("priorDropSnapshot") instanceof Map<?,?> previousFields)
                    previousFields.forEach((key,value) -> snapshot.put(key.toString(),value));
                snapshot.put("kind","DROP");
                snapshot.put("date",next != null ? next : previous);
                if (next == null) snapshot.put("dropReason",row.get("priorReason"));
                mapper.insertChange(snapshot);
            } else if (next != null) {
                row.put("logId",currentLog);
                mapper.correctDropLog(row);
            }
        }
        if (previous != null && next == null) {
            // A real promotion always has a destination. Keep the restoration date and original stage for as-of holdings.
            var restored = new HashMap<>(row);
            restored.put("kind","STAGE");
            restored.put("date",row.get("returnDate"));
            restored.put("toStage",null);
            restored.put("dropReason",null);
            mapper.insertChange(restored);
        }
        mapper.saveDropout(row);
    }

    @Override public Promotion lastPromotion(DistrictKey district,long personId) {
        requireJournal();
        var row=mapper.lastPromotion(Map.of("personId",personId,"regionCode",district.regionCode(),"districtCode",district.districtCode()));
        return promotion(row);
    }

    @Override public Map<String,Promotion> promotionsOn(DistrictKey district,LocalDate day) {
        if(!mapper.journalAvailable())return Map.of();
        var result=new HashMap<String,Promotion>();
        for(var row:mapper.promotionsOn(Map.of("regionCode",district.regionCode(),"districtCode",district.districtCode(),"date",databaseDate(day))))
            result.put(Long.toString(number(row,"personId")),promotion(row));
        return result;
    }

    private Promotion promotion(Map<String,Object> row) {
        return row==null ? null : new Promotion(number(row,"logId"),storedDate(row.get("eventDate")),
                text(row,"fromStage"),text(row,"toStage"),storedDate(row.get("previousDate")));
    }

    @Override public void correctPromotion(DistrictKey district,Person person,Promotion promotion,LocalDate newDate,
            boolean adjustMilestone,AuditStamp stamp) {
        var row=query(district,promotion.date(),promotion.date());
        row.put("personId",person.id());row.put("logId",promotion.logId());row.put("date",databaseDate(promotion.date()));
        row.put("fromStage",promotion.from());row.put("toStage",promotion.to());
        row.put("adjustMilestone",adjustMilestone);row.put("newDate",databaseDate(newDate));row.put("stamp",stamp);
        if(mapper.correctPromotionTarget(row)!=1 ||
                (newDate==null ? mapper.removePromotion(row) : mapper.movePromotion(row))!=1) throw DailyEvangelismService.stale();
    }

    @Override
    public Person updateTarget(TargetChange input, AuditStamp stamp) {
        if(input.restore())throw DailyEvangelismRules.newSubmissionRequired();
        requireJournal();
        var values = query(input.district(), input.date(), input.date());
        Person person = input.person();
        boolean drop = input.dropReason() != null;
        boolean firstFinding = person.findDate() == null && "NEW".equals(person.stageCode())
                && DailyEvangelismRules.findingStage(input.nextStage());
        values.put("personId", person.id());
        values.put("date", databaseDate(input.date()));
        values.put("findDate", databaseDate(firstFinding ? input.date() : person.findDate()));
        values.put("firstFinding", firstFinding);
        values.put("name", person.name());
        values.put("employeeName", person.employeeName());
        values.put("className", person.className());
        values.put("type1", person.type1());
        values.put("type2", person.type2());
        values.put("fromStage", person.stageCode());
        values.put("toStage",drop || input.restore() ? null : input.nextStage());
        values.put("restore",input.restore());
        values.put("preserveStage",input.preserveStage());
        // A new earlier dropout closes this identity now; later duplicate logs remain audit evidence only.
        values.put("preserveLifecycle",!drop && input.preserveLifecycle());
        values.put("dropReason", input.dropReason());
        values.put("teacher",input.teacher());
        values.put("clearedMilestones",input.clearedMilestones());
        values.put("stamp", stamp);
        values.put("kind", drop ? "DROP" : "STAGE");
        if (input.restore()) {
            values.put("priorDropDate",databaseDate(person.failDate()));
            if (mapper.currentDropLog(values)==null) {
                var previous=new HashMap<>(values);
                previous.put("date",databaseDate(person.failDate()));
                previous.put("kind","DROP");
                previous.put("dropReason",person.failReason());
                mapper.insertChange(previous);
            }
        }
        if (mapper.updateTarget(values) != 1) throw DailyEvangelismService.stale();
        mapper.insertChange(values);
        return requiredTarget(input.district(), input.date(), person.id());
    }

    @Override
    public List<Change> changes(DistrictKey district, LocalDate from, LocalDate to) {
        boolean hasJournal = mapper.journalAvailable();
        var values = query(district, from, to);
        values.put("journalAvailable", hasJournal);
        includeIntroducerSnapshot(values);
        var historical = mapper.listHistoricalChanges(values).stream();
        var recorded = hasJournal ? mapper.listChanges(values).stream() : java.util.stream.Stream.<Map<String, Object>>empty();
        var sourceRows=java.util.stream.Stream.concat(historical,recorded).toList();
        var events=new java.util.ArrayList<Change>();
        for(var row:sourceRows) {
            var event=new Change(
                storedDate(row.get("date")), Long.toString(number(row, "personId")), text(row, "name"), text(row, "action"),
                text(row, "fromStage"), text(row, "toStage"), text(row, "dropReason"), text(row, "employeeName"),
                text(row, "className"), storedDate(row.get("findDate")), text(row, "type1"), text(row, "type2"));
            if(event.date()==null)continue;
            var effective=DailyTargetHistory.effectiveChange(event,row);
            if(effective==null)continue;
            var terminal=storedDate(row.get("firstDropDate"));
            if(terminal!=null && (effective.date().isAfter(terminal) || "DROP".equals(effective.action()) && !effective.date().equals(terminal)))continue;
            events.add(effective);
        }
        return DailyTargetHistory.uniqueChanges(events).stream().sorted(java.util.Comparator.comparing(Change::date)).toList();
    }

    @Override
    public int weekStart() {
        String stored = mapper.selectWeekStart(compatibilityKey);
        String value = stored == null ? "" : stored.strip();
        return WEEK_START.matcher(value).matches() ? Integer.parseInt(value.replace("\"", "")) : 0;
    }

    @Override
    public List<Stage> codes(String group) {
        var configured = mapper.selectCodes(group).stream().map(row -> new Stage(text(row, "code"), text(row, "name")))
                .filter(row -> !DailyEvangelismRules.blank(row.code()) && !DailyEvangelismRules.blank(row.name())).toList();
        return configured.isEmpty() ? DailyEvangelismRepository.super.codes(group) : configured;
    }

    private void requireJournal() {
        if (!mapper.journalAvailable()) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "DATA_SCHEMA_NOT_READY",
                "전도일보의 단계·탈락 기록 구조가 준비되면 대상자를 저장할 수 있습니다.");
    }

    private Person requiredTarget(DistrictKey district, LocalDate date, long id) {
        Person result = lockTarget(district, date, id);
        if (result == null) throw DailyEvangelismService.stale();
        return result;
    }

    private Map<String, Object> targetQuery(DistrictKey district, LocalDate date) {
        var values = query(district, date, date);
        values.put("intakeAvailable", mapper.intakeAvailable());
        values.put("journalAvailable", mapper.journalAvailable());
        includeIntroducerSnapshot(values);
        return values;
    }

    private void includeIntroducerSnapshot(Map<String, Object> values) {
        Map<String, Object> fields = mapper.introducerColumns();
        for (String key : List.of("introducerCodes", "introducerNames", "introducerEmployeeName")) {
            Object raw = fields.get(key);
            values.put(key, raw instanceof Number number ? number.intValue() != 0 : Boolean.TRUE.equals(raw));
        }
    }

    private Map<String, Object> query(DistrictKey district, LocalDate from, LocalDate to) {
        Map<String, Object> values = new HashMap<>();
        values.put("storageKey",compatibilityKey);
        values.put("regionCode", district.regionCode());
        values.put("districtCode", district.districtCode());
        values.put("from", databaseDate(from));
        values.put("to", databaseDate(to));
        return values;
    }

    private static Person person(Map<String, Object> row) {
        Object employee = row.get("employeeId");
        return new Person(number(row, "personId"), employee instanceof Number id ? id.longValue() : null,
                text(row, "name"), text(row, "employeeName"), text(row, "className"), text(row, "stageCode"),
                storedDate(row.get("findDate")), storedDate(row.get("failDate")), text(row, "dropReason"),
                text(row, "source"), text(row, "revision"), text(row, "type1"), text(row, "type2"), text(row,"teacher"));
    }

    private static long number(Map<String, Object> row, String field) {
        return ((Number) row.get(field)).longValue();
    }

    private static String text(Map<String, Object> row, String field) {
        return Objects.toString(row.get(field), null);
    }

    private static int status(Object raw) {
        String value = Objects.toString(raw, "").strip();
        for (int index = 0; index < DailyEvangelismRules.STATUS_NAMES.size(); index++) {
            if (value.equals(Integer.toString(index + 1)) || value.equalsIgnoreCase("AT" + (index + 1))
                    || value.equals(DailyEvangelismRules.STATUS_NAMES.get(index))) {
                return index + 1;
            }
        }
        return 0;
    }
}
