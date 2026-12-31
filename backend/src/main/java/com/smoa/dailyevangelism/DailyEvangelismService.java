package com.smoa.dailyevangelism;

import static com.smoa.dailyevangelism.DailyEvangelismRules.PROGRAM;
import static com.smoa.dailyevangelism.DailyEvangelismRules.STATUS_NAMES;

import java.io.IOException;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.access.AccessGrant;
import com.smoa.audit.AuditStamp;
import com.smoa.callingsheet.PhoneMasker;
import com.smoa.common.ApiException;
import com.smoa.dailyevangelism.DailyEvangelismData.ActivityRequest;
import com.smoa.dailyevangelism.DailyEvangelismData.ActivityOption;
import com.smoa.dailyevangelism.DailyEvangelismData.AssignIntakeRequest;
import com.smoa.dailyevangelism.DailyEvangelismData.Change;
import com.smoa.dailyevangelism.DailyEvangelismData.Context;
import com.smoa.dailyevangelism.DailyEvangelismData.DatedTarget;
import com.smoa.dailyevangelism.DailyEvangelismData.DistrictOption;
import com.smoa.dailyevangelism.DailyEvangelismData.Employee;
import com.smoa.dailyevangelism.DailyEvangelismData.Member;
import com.smoa.dailyevangelism.DailyEvangelismData.NewPerson;
import com.smoa.dailyevangelism.DailyEvangelismData.NewTargetRequest;
import com.smoa.dailyevangelism.DailyEvangelismData.Period;
import com.smoa.dailyevangelism.DailyEvangelismData.Person;
import com.smoa.dailyevangelism.DailyEvangelismData.RecordedActivity;
import com.smoa.dailyevangelism.DailyEvangelismData.Stage;
import com.smoa.dailyevangelism.DailyEvangelismData.Summary;
import com.smoa.dailyevangelism.DailyEvangelismData.Target;
import com.smoa.dailyevangelism.DailyEvangelismData.TargetChange;
import com.smoa.dailyevangelism.DailyEvangelismData.UpdateTargetRequest;
import com.smoa.dailyevangelism.DailyEvangelismData.WeeklyComparison;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.ScopeType;
import com.smoa.program.ProgramAction;
import com.smoa.reference.ReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

@Service
public class DailyEvangelismService {
    private final DailyEvangelismRepository records;
    private final ReferenceRepository reference;
    private final ScopeEnforcer scope;
    private final com.smoa.crypto.ContactVault vault;

    DailyEvangelismService(DailyEvangelismRepository records, ReferenceRepository reference, ScopeEnforcer scope,
            com.smoa.crypto.ContactVault vault) {
        this.records = records;
        this.reference = reference;
        this.scope = scope;
        this.vault = vault;
    }

    /** Only suggest a name when exactly one current district leader is in scope. */
    @Transactional(readOnly = true)
    public String districtLeader(AccessGrant grant, DistrictKey district, LocalDate date) {
        if (district == null || !scope.effectiveScope(grant,date).allows(district)) return "";
        var leaders = records.roster(district, date).stream().filter(e -> ActivityRosterOrder.roleRank(e.titleName()) == 0).toList();
        return leaders.size() == 1 ? leaders.getFirst().name() : "";
    }

    @Transactional(readOnly = true)
    public Context context(AccessGrant grant, String rawDate, String region, String district) {
        require(grant, ProgramAction.READ);
        LocalDate day = DailyEvangelismRules.date(rawDate, true);
        var options = districts(grant,day);
        if (DailyEvangelismRules.blank(region) && DailyEvangelismRules.blank(district)) {
            var stages = reportStages();
            return new Context(day, options, List.of(), List.of(), stages, pendingIntake(grant, stages), type1Options(), activityOptions(),false,List.of(),false);
        }
        return context(grant, options, district(options, region, district), day);
    }

    /** Call inside the writer's transaction, before changing a submitted business date. */
    public void requireEditable(DistrictKey district, LocalDate day) {
        requireEditable(null,district,day);
    }

    /** Authenticated writers keep their own program and scope checks. */
    public void requireEditable(AccessGrant grant,DistrictKey district,LocalDate day) {
        records.lockDistrict(district);
        requireCurrentReport(district,day);
        requireOpenSameDay(grant,district,day);
    }

    private void requireOpenSameDay(AccessGrant grant,DistrictKey district,LocalDate day) {
        if ((grant==null || !grant.superAdmin()) && !unconfirmedDay(district,day))
            throw ApiException.conflict("REPORT_CONFIRMED","해당 일자와 구역의 전도일보가 확정되어 수정할 수 없습니다.");
    }

    LocalDate latestConfirmedDate(DistrictKey district, boolean currentRead) {
        return laterDate(records.latestDistrictConfirmation(district,currentRead),
                records.latestRegionalFinalization(district.regionCode(),currentRead));
    }

    static LocalDate laterDate(LocalDate first,LocalDate second) {
        return first==null || second!=null && second.isAfter(first) ? second : first;
    }

    static boolean beforeLatestConfirmation(LocalDate day,LocalDate latest) {
        return latest!=null && day.isBefore(latest);
    }

    static String historicalReportMessage(LocalDate latest) {
        return "최신 확정일(" + latest + ") 이전의 전도일보는 조회만 가능합니다.";
    }

    /** Call after acquiring the district lock in the writer's transaction. */
    public void requireCurrentReport(DistrictKey district,LocalDate day) {
        requireCurrentReport(day,latestConfirmedDate(district,true));
    }

    static void requireCurrentReport(LocalDate day,LocalDate latest) {
        if (beforeLatestConfirmation(day,latest))
            throw ApiException.conflict("REPORT_BEFORE_LATEST_CONFIRMATION",historicalReportMessage(latest));
    }

    public boolean lockUnconfirmedDay(AccessGrant grant,DistrictKey district,LocalDate day) {
        boolean open=lockUnconfirmedDay(district,day);
        return open || grant!=null && grant.superAdmin();
    }

    /** Non-report milestones can progress on a district-confirmed day within the writable date range. */
    void requireNotFinalized(AccessGrant grant,DistrictKey district,LocalDate day) {
        records.lockDistrict(district);
        requireCurrentReport(district,day);
        if(records.isFinalized(district.regionCode(),day) && (grant==null || !grant.superAdmin()))
            throw ApiException.conflict("REPORT_CONFIRMED","해당 일자와 구역의 전도일보가 최종 확정되어 수정할 수 없습니다.");
    }

    // 대상자 관리에서 저장한 원본이 열려 있는 일보의 이전 사본보다 우선한다. 구역 잠금 안에서 호출한다.
    void useUpdatedPerson(DistrictKey key,long id) {
        LocalDate latest=latestConfirmedDate(key,true);
        var days=records.draftDays(key,id,latest==null ? LocalDate.of(1000,1,1) : latest);
        if(days.isEmpty())return;
        var protectedDays=records.deletionRequests().stream().filter(r->"PENDING".equals(r.status())
                && r.personId().equals(Long.toString(id)) && r.regionCode().equals(key.regionCode())
                && r.districtCode().equals(key.districtCode())).map(DailyDeletionData.Request::date).toList();
        for(var day:days) {
            if(protectedDays.contains(day))continue;
            var edits=records.draft(key,day);
            if(edits.stream().anyMatch(e->e.id()==id && e.action()==DailyEvangelismData.DraftAction.ASSIGN))continue;
            var remaining=edits.stream().filter(e->e.id()!=id).toList();
            if(remaining.size()!=edits.size()) records.saveDraft(key,day,remaining,AuditStamp.current());
        }
    }

    /** Refresh the frozen report in the same transaction as an administrator's direct business correction. */
    public void refreshConfirmed(AccessGrant grant,DistrictKey district,LocalDate day) {
        refreshConfirmed(grant,district,day,java.util.Set.of());
    }

    void refreshConfirmed(AccessGrant grant,DistrictKey district,LocalDate day,java.util.Set<String> editedForms) {
        if (grant==null || !grant.superAdmin()) return;
        records.lockDistrict(district);
        if (beforeLatestConfirmation(day,latestConfirmedDate(district,true))) return;
        if (records.isConfirmed(district,day) || records.isFinalized(district.regionCode(),day)) {
            var options=districts(grant,day);
            var selected=district(options,district.regionCode(),district.districtCode());
            writeConfirmation(grant,options,selected,day,editedForms);
        }
    }

    /** Trusted intake writers use the same district lock as report confirmation, inside their transaction. */
    public boolean lockUnconfirmedDay(DistrictKey district, LocalDate day) {
        records.lockDistrict(district);
        return unconfirmedDay(district,day);
    }

    private boolean unconfirmedDay(DistrictKey district,LocalDate day) {
        return !records.isConfirmed(district,day) && !records.isFinalized(district.regionCode(),day);
    }

    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public Context confirm(AccessGrant grant, DailyEvangelismData.ConfirmRequest input) {
        return confirm(grant,input,java.util.Set.of());
    }

    Context confirm(AccessGrant grant,DailyEvangelismData.ConfirmRequest input,java.util.Set<String> editedForms) {
        require(grant,ProgramAction.WRITE);
        var day=DailyEvangelismRules.date(input.date(),false);
        var options=districts(grant,day);
        var selected=district(options,input.regionCode(),input.districtCode());
        var key=key(selected);
        records.lockDistrict(key);
        requireCurrentReport(key,day);
        if (!records.isConfirmed(key,day) || grant.superAdmin()) {
            requireOpenSameDay(grant,key,day);
            writeConfirmation(grant,options,selected,day,editedForms);
        }
        return context(grant,options,selected,day);
    }

    private void writeConfirmation(AccessGrant grant,List<DistrictOption> options,DistrictOption selected,LocalDate day,
            java.util.Set<String> editedForms) {
            var key=key(selected);
            var previous=records.snapshots(key,day,day).get(day);
            var detailIds=new java.util.HashSet<>(editedForms);
            if(previous!=null) previous.changes().stream().filter(change->"DETAIL".equals(change.action()))
                    .forEach(change->detailIds.add(change.personId()));
            var current=liveContext(grant,options,selected,day,previous!=null || records.isFinalized(key.regionCode(),day),null);
            var changes = new ArrayList<>(displayChanges(reportChanges(records.changes(key,day,day)),stages(),type1Options()));
            var lastDrop = new HashMap<String,Change>();
            changes.stream().filter(change -> "DROP".equals(change.action())).forEach(change -> lastDrop.put(change.personId(),change));
            changes.removeIf(change -> "DROP".equals(change.action()) && change!=lastDrop.get(change.personId()));
            var changed = new java.util.HashSet<String>();
            changes.forEach(change -> changed.add(change.personId()));
            for (var row : records.reportTargets(key,day)) {
                var person = row.person();
                var id = Long.toString(person.id());
                if (detailIds.contains(id) && !changed.contains(id) && DailyEvangelismRules.isReportStage(person.stageCode(),stages())) {
                    changes.add(new Change(day,id,safe(person.name()),"DETAIL",null,
                            DailyEvangelismRules.displayStage(person.stageCode(),stages()),null,safe(person.employeeName()),
                            safe(person.className()),person.findDate(),
                            DailyEvangelismRules.displayStage(person.type1(),type1Options()),person.type2()));
                    changed.add(id);
                }
            }
            var details = new LinkedHashMap<String,Map<String,String>>();
            for (var id : changed) {
                var fields = records.readTargetFormOn(key,DailyEvangelismRules.id(id),day);
                if (fields == null) continue;
                var meta = new LinkedHashMap<String,String>();
                Map.of("도구","tool","성별","gender","나이","age","거주지","residence","찾기장소","place",
                        "찾기시간","foundTime","상담사","teacher").forEach((label,field) -> {
                    var value = java.util.Objects.toString(fields.get(field),"");
                    if (field.equals("foundTime") && value.matches("[0-9]{4}")) value = value.substring(0,2)+":"+value.substring(2);
                    meta.put(label,safe(value));
                });
                boolean rollback=changes.stream().anyMatch(event->event.personId().equals(id) && "DETAIL".equals(event.action())
                        && StageRollback.backward(event.fromStage(),event.toStage()));
                if(rollback)meta.put("_stageRollback","true");
                if (rollback || editedForms.contains(id) || previous!=null && previous.details()!=null
                        && "v1".equals(previous.details().getOrDefault(id,Map.of()).get("_stageDates"))) {
                meta.put("_stageDates","v1");
                Map.of("만픽","manpikDate","찾A","findADate","합B","habBDate","합A","habADate",
                        "영따","youngTtaDate","복음방","bokshinDate","신카접수","cardReceivedDate","센터등록","centerRegisteredDate")
                        .forEach((label,field) -> {
                            var value=DailyEvangelismRules.storedDate(java.util.Objects.toString(fields.get(field),"").replace("-",""));
                            meta.put(label,value==null || value.isAfter(day)?"":value.toString());
                        });
                for (var event:changes) {
                    if (!event.personId().equals(id) || !List.of("NEW","STAGE").contains(event.action()) || event.toStage()==null) continue;
                    String label=DailyEvangelismWorkbook.milestoneStage(DailyEvangelismRules.displayStage(event.toStage()));
                    if (meta.containsKey(label) && meta.get(label).isBlank()) meta.put(label,event.date().toString());
                }
                }
                details.put(id,Map.copyOf(meta));
            }
            var snapshot=new DailyEvangelismData.Snapshot(current.members(),current.targets(),records.activity(key,day,day),
                    List.copyOf(changes),Map.copyOf(details));
            // Atomically replace the completed snapshot, preserving its original audit creation and region finalization flag.
            records.confirm(key,day,snapshot,AuditStamp.current());
    }

    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public Context saveActivities(AccessGrant grant, ActivityRequest input) {
        require(grant, ProgramAction.WRITE);
        LocalDate day = DailyEvangelismRules.date(input.date(), false);
        var options = districts(grant,day);
        DistrictOption selected = district(options, input.regionCode(), input.districtCode());
        DistrictKey key = key(selected);
        requireEditable(grant,key,day);
        var roster = records.roster(key, day).stream().map(Employee::id).collect(java.util.stream.Collectors.toSet());
        var excluded = records.attendanceExclusions(key);
        if (input.activities() == null || input.activities().size() > 2_000) {
            throw ApiException.badRequest("INVALID_ACTIVITIES", "저장할 활동 명단을 확인해 주세요.");
        }
        Map<Long, Integer> changes = new LinkedHashMap<>();
        for (var row : input.activities()) {
            if (row == null) throw ApiException.badRequest("INVALID_ACTIVITIES", "저장할 활동 명단을 확인해 주세요.");
            long id = DailyEvangelismRules.id(row.employeeId());
            if (excluded.contains(id)) {
                throw ApiException.conflict("ATTENDANCE_EXCLUDED", "출결 제외 명단이 변경되었습니다. 일보를 다시 조회해 주세요.");
            }
            if (!roster.contains(id) || changes.containsKey(id)) {
                throw ApiException.badRequest("INVALID_ACTIVITIES", "선택한 날짜와 구역의 명단을 확인해 주세요.");
            }
            if (row.status() != null && (row.status() < 1 || row.status() > STATUS_NAMES.size())) {
                throw ApiException.badRequest("INVALID_ACTIVITY_STATUS", "활동 상태를 확인해 주세요.");
            }
            changes.put(id, row.status());
        }
        records.saveActivity(key, day, changes, AuditStamp.current());
        refreshConfirmed(grant,key,day);
        return context(grant, options, selected, day);
    }

    @Transactional
    public Target create(AccessGrant grant, NewTargetRequest input) {
        require(grant, ProgramAction.WRITE);
        LocalDate day = DailyEvangelismRules.date(input.date(), false);
        DistrictKey district = key(district(districts(grant,day), input.regionCode(), input.districtCode()));
        LocalDate found = DailyEvangelismRules.blank(input.findDate()) ? day
                : DailyEvangelismRules.date(input.findDate(), false);
        if (found.isAfter(day)) throw ApiException.badRequest("INVALID_FIND_DATE", "찾기일은 보고일 이후일 수 없습니다.");
        requireEditable(grant,district,day);
        if (!found.equals(day)) requireEditable(grant,district,found);
        var employee = introducer(district, day, input.employeeId());
        var stages = reportStages();
        var request = new NewPerson(district, day, employee,
                DailyEvangelismRules.field(input.name(), 100, "대상자 이름", true),
                DailyEvangelismRules.stage(input.stageCode(), stages), found,
                DailyEvangelismRules.field(DailyEvangelismRules.code(input.type1(), type1Options(), "분류1", false),
                        20, "분류1", false),
                DailyEvangelismRules.field(input.type2(), 20, "분류2", false));
        return target(records.createTarget(request, AuditStamp.current()), stages);
    }

    @Transactional
    public Target assignIntake(AccessGrant grant, String personId, AssignIntakeRequest input) {
        require(grant, ProgramAction.WRITE);
        if (grant.scope().type() != ScopeType.ALL) {
            throw ApiException.forbidden("INTAKE_SCOPE_DENIED", "전체 구역 범위에서만 미배정 접수를 확인하고 배정할 수 있습니다.");
        }
        LocalDate day = DailyEvangelismRules.date(input.date(), false);
        DistrictKey district = key(district(districts(grant,day), input.regionCode(), input.districtCode()));
        requireEditable(grant,district,day);
        return target(records.assignIntake(district, day, DailyEvangelismRules.id(personId),
                introducer(district, day, input.employeeId()), input.revision(), AuditStamp.current()), stages());
    }

    @Transactional
    public Target update(AccessGrant grant, String personId, UpdateTargetRequest input) {
        require(grant, ProgramAction.WRITE);
        LocalDate day = DailyEvangelismRules.date(input.date(), false);
        DistrictKey district = key(district(districts(grant,day), input.regionCode(), input.districtCode()));
        return updateReportTarget(grant,district,day,DailyEvangelismRules.id(personId),input,false);
    }

    @Transactional
    public Target restore(AccessGrant grant,String personId,UpdateTargetRequest input) {
        require(grant,ProgramAction.WRITE);
        var day=DailyEvangelismRules.date(input.date(),false);
        var district=key(district(districts(grant,day),input.regionCode(),input.districtCode()));
        if(records.lockTarget(district,day,DailyEvangelismRules.id(personId))==null)throw ApiException.notFound("대상자를 찾을 수 없습니다.");
        throw DailyEvangelismRules.newSubmissionRequired();
    }

    private Target updateReportTarget(AccessGrant grant,DistrictKey district,LocalDate day,long id,UpdateTargetRequest input,boolean restore) {
        return updateReportTarget(grant,district,day,id,input,restore,null);
    }

    /** The caller captured this report state under the district lock before saving profile fields. */
    Target updateAfterForm(AccessGrant grant,DistrictKey district,LocalDate day,long id,UpdateTargetRequest input,DatedTarget beforeForm) {
        require(grant,ProgramAction.WRITE);
        if (beforeForm == null || beforeForm.person().id() != id) throw new IllegalArgumentException("Invalid report stage baseline");
        return updateReportTarget(grant,district,day,id,input,false,beforeForm);
    }

    private Target updateReportTarget(AccessGrant grant,DistrictKey district,LocalDate day,long id,UpdateTargetRequest input,
            boolean restore,DatedTarget beforeForm) {
        if(restore)throw DailyEvangelismRules.newSubmissionRequired();
        requireEditable(grant,district,day);
        var current=records.lockTarget(district,day,id);
        if (current==null) throw ApiException.notFound("대상자를 찾을 수 없습니다.");
        if (!current.revision().equals(input.revision())) throw stale();
        var entry=beforeForm != null ? beforeForm : records.reportTargets(district,day).stream().filter(r->r.person().id()==id).findFirst()
                .orElseThrow(()->ApiException.notFound("선택한 일보의 대상자를 찾을 수 없습니다."));
        var person=entry.person();
        if (beforeForm != null) {
            // Profile audit timestamps are not later stage arrivals. Keep the pre-save chronology,
            // but use the freshly saved names, assignment and revision in the stage journal.
            person=new Person(current.id(),current.employeeId(),current.name(),current.employeeName(),current.className(),
                    person.stageCode(),current.findDate(),person.failDate(),person.failReason(),current.source(),current.revision(),
                    current.type1(),current.type2(),current.teacher());
        }
        boolean dropped=person.failDate()!=null;
        if(!DailyEvangelismRules.blank(input.stageCode()))requireOpenForStage(id,day);
        if (dropped!=restore) throw ApiException.conflict("INVALID_TARGET_STATUS",restore ? "이미 진행 중인 대상자입니다." : "탈락한 대상자는 먼저 복귀해 주세요.");
        boolean stageChange=!DailyEvangelismRules.blank(input.stageCode());
        boolean drop=!DailyEvangelismRules.blank(input.dropReason());
        if (restore ? stageChange || drop : stageChange==drop)
            throw ApiException.badRequest("INVALID_TARGET_CHANGE","변경할 단계를 선택하거나 탈락 사유를 입력해 주세요.");
        var stageCodes=reportStages();
        var stage=stageChange ? DailyEvangelismRules.stage(input.stageCode(),stageCodes) : person.stageCode();
        String teacher=DailyEvangelismRules.stageTeacher(input.teacher(),stageChange ? stage : null,stageCodes);
        if (stageChange && DailyEvangelismRules.displayStage(stage,stageCodes).equals(DailyEvangelismRules.displayStage(person.stageCode(),stageCodes))
                && (entry.laterStage() || DailyEvangelismRules.displayStage(stage,stageCodes).equals(DailyEvangelismRules.displayStage(current.stageCode(),stageCodes))))
            return target(person,stageCodes,entry.group());
        var reason=drop ? DailyEvangelismRules.dropReason(input.dropReason(),true) : null;
        var source=stageChange && !entry.laterStage() && StageRollback.backward(current.stageCode(),stage) ? current : person;
        var cleared=stageChange ? rollbackFields(district,day,id,source.stageCode(),stage,records.targetFormOn(district,id,day),entry.laterStage()) : Map.<String,String>of();
        var change=new TargetChange(district,day,source,stage,reason,entry.laterStage(),entry.laterLifecycle(),restore,teacher,cleared);
        return target(records.updateTarget(change,AuditStamp.current()),stageCodes);
    }

    void requireOpenForStage(long id, LocalDate day) {
        var terminal=records.firstDropDate(id);
        if(terminal!=null && !day.isBefore(terminal))throw DailyEvangelismRules.newSubmissionRequired();
    }

    Target changeTarget(DistrictKey district, LocalDate day, long id, UpdateTargetRequest input) {
        return changeTarget(null,district,day,id,input,false);
    }

    Target changeTarget(DistrictKey district,LocalDate day,long id,UpdateTargetRequest input,boolean peopleOnlyStage) {
        return changeTarget(null,district,day,id,input,peopleOnlyStage);
    }

    Target changeTarget(AccessGrant grant,DistrictKey district,LocalDate day,long id,UpdateTargetRequest input) {
        return changeTarget(grant,district,day,id,input,false);
    }

    Target changeTarget(AccessGrant grant,DistrictKey district,LocalDate day,long id,UpdateTargetRequest input,boolean peopleOnlyStage) {
        boolean stageChange = !DailyEvangelismRules.blank(input.stageCode());
        boolean drop = !DailyEvangelismRules.blank(input.dropReason());
        if (stageChange == drop) {
            throw ApiException.badRequest("INVALID_TARGET_CHANGE", "단계 변경 또는 탈락을 하나 선택해 주세요.");
        }
        if (peopleOnlyStage) requireNotFinalized(grant,district,day);
        else requireEditable(grant,district,day);
        var current = records.lockTarget(district, day, id);
        if (current == null) throw ApiException.notFound("선택한 날짜와 구역에서 대상자를 찾을 수 없습니다.");
        if (!current.revision().equals(input.revision())) throw stale();
        if (current.failDate() != null) {
            throw ApiException.conflict("TARGET_ALREADY_DROPPED", "이미 탈락한 대상자입니다.");
        }
        if (current.findDate() != null && day.isBefore(current.findDate())) {
            throw ApiException.badRequest("INVALID_TARGET_DATE", "대상자 찾기일보다 앞선 변경일은 저장할 수 없습니다.");
        }
        if(stageChange)requireOpenForStage(id,day);
        var stages = stages();
        String stage = stageChange ? DailyEvangelismRules.stage(input.stageCode(), stages) : current.stageCode();
        String teacher = DailyEvangelismRules.stageTeacher(input.teacher(),stageChange ? stage : null,stages);
        String reason = drop ? DailyEvangelismRules.field(input.dropReason(), 255, "탈락 사유", true) : null;
        var dated=records.reportTargets(district,day).stream().filter(entry->entry.person().id()==id).findFirst()
                .orElseThrow(()->ApiException.notFound("선택한 일보의 대상자를 찾을 수 없습니다."));
        String display=DailyEvangelismRules.displayStage(stage,stages);
        if (stageChange && display.equals(DailyEvangelismRules.displayStage(current.stageCode(),stages))
                && display.equals(DailyEvangelismRules.displayStage(dated.person().stageCode(),stages))) return target(current,stages);
        var source=stageChange && !dated.laterStage() && StageRollback.backward(current.stageCode(),stage) ? current : dated.person();
        var cleared=stageChange ? rollbackFields(district,day,id,source.stageCode(),stage,records.targetFormOn(district,id,day),dated.laterStage()) : Map.<String,String>of();
        var change=new TargetChange(district,day,source,stage,reason,dated.laterStage(),dated.laterLifecycle(),false,teacher,cleared);
        return target(records.updateTarget(change,AuditStamp.current()),stages);
    }

    Map<String,String> rollbackFields(DistrictKey district,LocalDate day,long id,String from,String to,Map<String,?> fields,boolean laterStage) {
        if(!StageRollback.backward(from,to))return Map.of();
        if(laterStage)throw ApiException.conflict("LATER_STAGE_EXISTS","보고일 이후 단계 기록이 있어 되돌릴 수 없습니다.");
        requireEditable(district,day);
        var found=fields==null?null:DailyEvangelismRules.storedDate(java.util.Objects.toString(fields.get("findDate"),"").replace("-",""));
        for(var event:records.changes(district,found==null?LocalDate.of(1000,1,1):found,day)) {
            if(event.personId().equals(Long.toString(id)) && List.of("NEW","STAGE").contains(event.action())
                    && StageRollback.rank(event.toStage())>StageRollback.rank(to))requireEditable(district,event.date());
        }
        return StageRollback.cleared(from,to,fields==null?Map.of():fields,day,date->requireEditable(district,date));
    }

    void correctReportDropReason(AccessGrant grant,DistrictKey district,LocalDate day,long id,String reason) {
        requireEditable(grant,district,day);
        var row = records.reportTargets(district,day).stream().filter(entry -> entry.person().id()==id)
                .findFirst().orElseThrow(() -> ApiException.notFound("선택한 일보의 대상자를 찾을 수 없습니다."));
        var person = row.person();
        if (!day.equals(person.failDate())) throw ApiException.conflict("INVALID_TARGET_STATUS","탈락일과 보고일을 확인해 주세요.");
        records.updateTarget(new TargetChange(district,day,person,person.stageCode(),reason,
                row.laterStage(),row.laterLifecycle(),false),AuditStamp.current());
    }

    @Transactional(readOnly = true)
    public Summary summary(AccessGrant grant, String rawDate, String region, String district) {
        require(grant, ProgramAction.READ);
        LocalDate day = DailyEvangelismRules.date(rawDate, true);
        DistrictOption selected = district(districts(grant,day), region, district);
        DistrictKey key = key(selected);
        int weekday = day.getDayOfWeek().getValue() % 7;
        LocalDate weekStart = day.minusDays(Math.floorMod(weekday - records.weekStart(), 7));
        LocalDate weekEnd = weekStart.plusDays(6);
        LocalDate previousStart = weekStart.minusWeeks(1);
        LocalDate previousEnd = weekStart.minusDays(1);
        var rows=reportRows(key,grant.superAdmin() ? previousStart : day,grant.superAdmin() ? weekEnd : day);
        var activity=rows.activity();
        var changes=displayChanges(reportChanges(rows.changes()),stages(),type1Options());
        var statusLabels = activityOptions();
        var currentDay = period(selected, day, day, activity, changes, statusLabels);
        if (!grant.superAdmin()) return new Summary(day,currentDay,null,null,null);
        var currentWeek = period(selected, weekStart, weekEnd, activity, changes, statusLabels);
        var previousWeek = period(selected, previousStart, previousEnd, activity, changes, statusLabels);
        Map<Integer, Integer> differences = statusCounts();
        differences.replaceAll((status, count) -> currentWeek.statusCounts().get(status) - previousWeek.statusCounts().get(status));
        var prior = strongest(previousStart, previousEnd, activity);
        var transitions = strongest(weekStart, weekEnd, activity).values().stream()
                .filter(row -> row.status() == 4 && prior.containsKey(row.employeeId()) && prior.get(row.employeeId()).status() < 4)
                .map(row -> safe(row.name())).sorted().toList();
        return new Summary(day, currentDay, currentWeek, previousWeek,
                new WeeklyComparison(currentWeek.activeCount() - previousWeek.activeCount(), differences, transitions));
    }

    @Transactional(readOnly = true)
    public byte[] export(AccessGrant grant, String rawFrom, String rawTo, String region, String district) throws IOException {
        return DailyEvangelismWorkbook.create(exportGroups(grant, rawFrom, rawTo, region, district));
    }

    @Transactional(readOnly = true)
    public byte[] applyWorkbook(AccessGrant grant, String rawFrom, String rawTo, String region, String district,
            java.io.InputStream base, String password) throws IOException {
        return DailyEvangelismWorkbook.apply(base,password,exportGroups(grant,rawFrom,rawTo,region,district));
    }

    private record ReportRows(List<RecordedActivity> activity,List<Change> changes) {}
    private ReportRows reportRows(DistrictKey key,LocalDate from,LocalDate to) {
        var frozen=new HashMap<>(records.snapshots(key,from,to));
        frozen.replaceAll((day,snapshot)->effectiveSnapshot(key,day,snapshot));
        var activity=new ArrayList<>(records.activity(key,from,to));
        var events=new ArrayList<>(records.changes(key,from,to));
        if (!frozen.isEmpty()) {
            activity.removeIf(row->frozen.containsKey(row.date()));
            events.removeIf(row->frozen.containsKey(row.date()));
            frozen.forEach((date,snapshot)->{ activity.addAll(snapshot.activity()); events.addAll(snapshot.changes()); });
            activity.sort(java.util.Comparator.comparing(RecordedActivity::date));
            events.sort(java.util.Comparator.comparing(Change::date));
        }
        var excluded = records.attendanceExclusions(key);
        activity.removeIf(row -> excluded.contains(row.employeeId()));
        return new ReportRows(activity,events);
    }

    private record ExportRows(DistrictOption district, List<RecordedActivity> activity, List<Change> changes,
            Map<Change,Map<String,String>> details) {}

    // Older releases froze a canceled promotion and its reverse as two new arrivals.
    // Correct those derived rows on read; keep the stored snapshot and audit history intact.
    private DailyEvangelismData.Snapshot effectiveSnapshot(DistrictKey key,LocalDate day,DailyEvangelismData.Snapshot stored) {
        stored=terminalSnapshot(day,stored);
        var rollbackIds=stored.changes().stream().filter(change->"STAGE".equals(change.action())
                && StageRollback.backward(change.fromStage(),change.toStage())).map(Change::personId)
                .collect(java.util.stream.Collectors.toSet());
        if(rollbackIds.isEmpty())return stored;
        var fields=new HashMap<String,Map<String,?>>();
        for(var id:rollbackIds) {
            var form=records.readTargetFormOn(key,DailyEvangelismRules.id(id),day);
            if(form==null)continue;
            var values=new HashMap<String,Object>(form);values.put("authoritativeStageDates","1");fields.put(id,values);
        }
        var corrected=DailyTargetHistory.effectiveChanges(stored.changes().stream().filter(change->rollbackIds.contains(change.personId())).toList(),
                change->fields.getOrDefault(change.personId(),Map.of()));
        var changes=new ArrayList<Change>();boolean inserted=false;
        for(var change:stored.changes()) {
            if(!rollbackIds.contains(change.personId()))changes.add(change);
            else if(!inserted){changes.addAll(corrected);inserted=true;}
        }
        var projected=records.reportTargets(key,day).stream().collect(java.util.stream.Collectors.toMap(
                row->Long.toString(row.person().id()),java.util.function.Function.identity(),(a,b)->a));
        var stageCodes=stages();
        var targets=stored.targets().stream().map(row->{
            var dated=projected.get(row.personId());
            if(!fields.containsKey(row.personId())||dated==null)return row;
            var person=dated.person();
            return new Target(row.personId(),row.name(),person.stageCode(),DailyEvangelismRules.displayStage(person.stageCode(),stageCodes),
                    row.status(),row.dropReason(),row.source(),row.findDate(),row.revision(),row.introducer(),dated.group(),row.teacher());
        }).toList();
        var details=new LinkedHashMap<String,Map<String,String>>(stored.details()==null?Map.of():stored.details());
        for(var id:fields.keySet()) {
            var meta=new LinkedHashMap<String,String>(details.getOrDefault(id,Map.of()));
            meta.put("_stageDates","v1");meta.put("_stageRollback","true");
            Map.of("만픽","manpikDate","찾A","findADate","합B","habBDate","합A","habADate",
                    "영따","youngTtaDate","복음방","bokshinDate","신카접수","cardReceivedDate","센터등록","centerRegisteredDate")
                    .forEach((label,field)->{var date=DailyEvangelismRules.storedDate(java.util.Objects.toString(fields.get(id).get(field),"").replace("-",""));
                        meta.put(label,date==null || date.isAfter(day)?"":date.toString());});
            details.put(id,Map.copyOf(meta));
        }
        return new DailyEvangelismData.Snapshot(stored.members(),targets,stored.activity(),List.copyOf(changes),Map.copyOf(details));
    }

    /** Interpret legacy closed reports without rewriting their saved document or audit history. */
    private DailyEvangelismData.Snapshot terminalSnapshot(LocalDate day,DailyEvangelismData.Snapshot stored) {
        var ids=java.util.stream.Stream.concat(stored.targets().stream().map(Target::personId),stored.changes().stream().map(Change::personId))
                .distinct().map(DailyEvangelismRules::id).toList();
        var dates=records.firstDropDates(ids);
        if(dates.isEmpty())return stored;
        var stageCodes=stages();
        var targets=stored.targets().stream().filter(row->{var date=dates.get(row.personId());return date==null || !date.isBefore(day);})
                .map(row->{
                    if(!day.equals(dates.get(row.personId())))return row;
                    var reason=stored.changes().stream().filter(e->e.personId().equals(row.personId()) && "DROP".equals(e.action()) && day.equals(e.date()))
                            .map(Change::dropReason).filter(java.util.Objects::nonNull).reduce((a,b)->b).orElse(row.dropReason());
                    var stage=stored.changes().stream().filter(e->e.personId().equals(row.personId()) && "DROP".equals(e.action()) && day.equals(e.date()))
                            .map(Change::fromStage).filter(java.util.Objects::nonNull).findFirst().orElse(row.stageCode());
                    return new Target(row.personId(),row.name(),stage,DailyEvangelismRules.displayStage(stage,stageCodes),"DROPPED",reason,row.source(),row.findDate(),row.revision(),row.introducer(),"DROP",row.teacher());
                }).toList();
        var changes=new ArrayList<Change>();
        var closed=new java.util.HashSet<String>();
        for(var change:stored.changes().stream().sorted(java.util.Comparator.comparing(Change::date)).toList()) {
            if("RETURN".equals(change.action()) || "STAGE".equals(change.action()) && change.toStage()==null)continue;
            var date=dates.get(change.personId());
            if(date!=null && (change.date().isAfter(date) || "DROP".equals(change.action()) && !date.equals(change.date())))continue;
            if(date!=null && date.equals(change.date())) {
                if("DROP".equals(change.action()))closed.add(change.personId());
                else if(closed.contains(change.personId()))continue;
            }
            changes.add(change);
        }
        return new DailyEvangelismData.Snapshot(stored.members(),targets,stored.activity(),changes,stored.details());
    }

    private List<DailyEvangelismWorkbook.Input> exportGroups(AccessGrant grant,String rawFrom,String rawTo,String region,String district) {
        requireReportAdmin(grant);
        require(grant, ProgramAction.EXPORT);
        LocalDate from = DailyEvangelismRules.date(rawFrom, false);
        LocalDate to = DailyEvangelismRules.date(rawTo, false);
        if (!from.equals(to)) {
            throw ApiException.badRequest("INVALID_REPORT_RANGE", "누적 엑셀은 보고일 하루씩 반영해 주세요.");
        }
        List<DistrictOption> selected;
        if(!DailyEvangelismRules.blank(district)) selected=List.of(district(districts(grant,to),region,district));
        else {
            selected=districts(grant,to).stream().filter(d->DailyEvangelismRules.blank(region)||d.regionCode().equals(region)).toList();
            if(selected.isEmpty()) throw ApiException.badRequest("INVALID_REGION","반영할 지역과 구역을 확인해 주세요.");
        }
        var groups=new ArrayList<DailyEvangelismWorkbook.Input>();
        var contacts=new HashMap<DistrictKey,Map<String,String>>();
        for(var area:selected) {
            var rows=exportRows(area,from,to,contacts.computeIfAbsent(key(area),ignored->new HashMap<>()));
            if(rows!=null) {
                var roster=new LinkedHashMap<Long,Employee>();
                var excluded = records.attendanceExclusions(key(area));
                records.roster(key(area),from).stream().filter(member -> !excluded.contains(member.id()))
                        .forEach(member->roster.put(member.id(),member));
                var activity = rows.activity().stream().filter(row -> !excluded.contains(row.employeeId())).toList();
                groups.add(new DailyEvangelismWorkbook.Input(area,activity,rows.changes(),rows.details()).withRoster(List.copyOf(roster.values())));
            }
        }
        if(groups.isEmpty()) throw ApiException.badRequest("NO_CONFIRMED_REPORTS","선택한 일자에 최종 확정된 일보가 없습니다.");
        if(groups.stream().mapToLong(g->g.activity().size()+g.changes().size()).sum()>100_000)
            throw ApiException.badRequest("REPORT_TOO_LARGE","기간을 줄여 100,000행 이하로 내려받아 주세요.");
        return List.copyOf(groups);
    }

    private ExportRows exportRows(DistrictOption selected,LocalDate from,LocalDate to,Map<String,String> contacts) {
        DistrictKey key = key(selected);
        var frozen=records.snapshots(key,from,to).entrySet().stream()
                .filter(row->records.isFinalized(selected.regionCode(),row.getKey()))
                .map(row->Map.entry(row.getKey(),effectiveSnapshot(key,row.getKey(),row.getValue())))
                .sorted(Map.Entry.comparingByKey()).toList();
        if (frozen.isEmpty()) return null;
        var workbookCodes=new WorkbookCodeNames(records::codes);
        var rosterByDay=new HashMap<LocalDate,Map<Long,Employee>>();
        var activity=frozen.stream().flatMap(row -> row.getValue().activity().stream().filter(entry -> row.getKey().equals(entry.date())))
                .map(entry -> {
                    var roster=rosterByDay.computeIfAbsent(entry.date(),date -> records.roster(key,date).stream()
                            .collect(java.util.stream.Collectors.toMap(Employee::id,java.util.function.Function.identity(),(a,b)->a)));
                    var member=roster.get(entry.employeeId());
                    String title=member==null?entry.titleName():member.titleName();
                    String className=workbookCodes.value("PS02",entry.className());
                    return new RecordedActivity(entry.date(),entry.employeeId(),entry.name(),className,entry.status(),title);
                }).filter(entry->!"지역장".equals(entry.titleName())).sorted(ActivityRosterOrder.activities()).toList();
        var changes=new ArrayList<Change>();
        var details=new LinkedHashMap<Change,Map<String,String>>();
        for (var row : frozen) {
            var snapshot = row.getValue();
            var events = snapshot.details()==null ? displayChanges(reportChanges(snapshot.changes()),stages(),type1Options())
                    : snapshot.changes();
            for (var event : events) {
                if (!row.getKey().equals(event.date())) continue;
                var displayed=workbookCodes.change(event);
                changes.add(displayed);
                var fields=new LinkedHashMap<String,String>();
                if (snapshot.details()!=null && snapshot.details().containsKey(event.personId()))
                    fields.putAll(workbookCodes.details(snapshot.details().get(event.personId())));
                // Historical snapshots intentionally omit contacts. Enrich only this authorized
                // export from the scoped, non-locking contact source; never rewrite the snapshot.
                String phone=contacts.computeIfAbsent(event.personId(),id->
                        TargetContacts.open(vault,DailyEvangelismRules.id(id),records.readTargetForm(key,DailyEvangelismRules.id(id))));
                if (!phone.isBlank()) fields.put("연락처",phone);
                if (!fields.isEmpty()) details.put(displayed,Map.copyOf(fields));
            }
        }
        if (activity.size() + changes.size() > 100_000) {
            throw ApiException.badRequest("REPORT_TOO_LARGE", "기간을 줄여 100,000행 이하로 내려받아 주세요.");
        }
        return new ExportRows(selected,activity,changes,details);
    }

    private Context context(AccessGrant grant, List<DistrictOption> options, DistrictOption selected, LocalDate day) {
        DistrictKey key = key(selected);
        var latest=latestConfirmedDate(key,false);
        boolean historical=beforeLatestConfirmation(day,latest);
        var frozen=records.snapshots(key,day,day).get(day);
        // Apply the current view policy without rewriting raw logs, saved confirmations or introducer rosters.
        var excluded = records.attendanceExclusions(key);
        if (frozen!=null && (historical || !grant.superAdmin())) {
            frozen=effectiveSnapshot(key,day,frozen);
            return new Context(day,options,orderedMembers(frozen.members(),key,day),reportTargets(frozen.targets()),
                    reportStages(),List.of(),type1Options(),activityOptions(),true,List.of(),
                    !historical && writable(grant,key),List.of(),latest).forAttendance(excluded);
        }
        return liveContext(grant,options,selected,day,frozen!=null || records.isFinalized(key.regionCode(),day),latest)
                .forAttendance(excluded);
    }

    private Context liveContext(AccessGrant grant,List<DistrictOption> options,DistrictOption selected,LocalDate day,
            boolean confirmed,LocalDate latest) {
        var key=key(selected);
        var stages=reportStages();
        Map<Long, Integer> statuses = new HashMap<>();
        records.activity(key, day, day).forEach(row -> statuses.put(row.employeeId(), row.status()));
        var members = records.roster(key, day).stream().filter(row->!"지역장".equals(row.titleName())).sorted(ActivityRosterOrder.employees())
                .map(row -> new Member(Long.toString(row.id()), row.name(), row.className(), statuses.get(row.id()))).toList();
        var targets = reportTargets(records.reportTargets(key,day).stream().map(row->target(row.person(),stages,row.group())).toList());
        boolean historical=beforeLatestConfirmation(day,latest);
        return new Context(day,options,members,targets,stages,historical ? List.of() : pendingIntake(grant,stages),
                type1Options(),activityOptions(),confirmed,List.of(),!historical && writable(grant,key),List.of(),latest);
    }

    private List<Member> orderedMembers(List<Member> members,DistrictKey key,LocalDate day) {
        var roster=records.roster(key,day).stream().collect(java.util.stream.Collectors.toMap(Employee::id,java.util.function.Function.identity(),(a,b)->a));
        return members.stream().filter(member->{var row=roster.get(DailyEvangelismRules.id(member.employeeId()));return row==null||!"지역장".equals(row.titleName());})
                .sorted((left,right)-> {
                    var a=roster.getOrDefault(DailyEvangelismRules.id(left.employeeId()),new Employee(DailyEvangelismRules.id(left.employeeId()),left.name(),left.className()));
                    var b=roster.getOrDefault(DailyEvangelismRules.id(right.employeeId()),new Employee(DailyEvangelismRules.id(right.employeeId()),right.name(),right.className()));
                    return ActivityRosterOrder.employees().compare(a,b);
                }).toList();
    }

    static boolean writable(AccessGrant grant,DistrictKey key) {
        return grant.scopeFor(PROGRAM,ProgramAction.WRITE).allows(key);
    }

    private List<Target> pendingIntake(AccessGrant grant, List<Stage> stages) {
        return grant.scope().type() == ScopeType.ALL
                ? records.pendingIntake().stream().map(row -> target(row, stages)).toList() : List.of();
    }

    private List<Stage> stages() { return records.codes("JD01"); }

    List<Stage> reportStages() { return DailyEvangelismRules.reportStages(stages()); }

    private List<Target> reportTargets(List<Target> targets) {
        var stages = stages();
        return targets.stream().filter(target -> DailyEvangelismRules.isReportStage(target.stageCode(),stages)
                && DailyEvangelismRules.isReportStage(target.stageName(),stages)).toList();
    }

    private List<Change> reportChanges(List<Change> changes) {
        var stages = stages();
        return changes.stream().filter(change -> DailyEvangelismRules.isReportStage(change.toStage(),stages)
                && DailyEvangelismRules.isReportStage(change.fromStage(),stages)).toList();
    }

    private List<Stage> type1Options() { return records.codes("AT03"); }

    private List<ActivityOption> activityOptions() {
        var options = new LinkedHashMap<String, ActivityOption>();
        for (var stage : records.codes("AT01")) {
            if (stage.code().matches("AT[1-4]")) {
                options.putIfAbsent(stage.code(), new ActivityOption(stage.code().charAt(2) - '0', stage.code(), stage.name()));
            }
        }
        for (int status = 1; status <= STATUS_NAMES.size(); status++) {
            String code = "AT" + status;
            options.putIfAbsent(code, new ActivityOption(status, code, STATUS_NAMES.get(status - 1)));
        }
        return List.copyOf(options.values());
    }

    Employee introducer(DistrictKey district, LocalDate day, String id) {
        long employeeId = DailyEvangelismRules.id(id);
        return records.roster(district, day).stream().filter(member -> member.id() == employeeId).findFirst()
                .orElseThrow(() -> ApiException.badRequest("INVALID_INTRODUCER", "선택한 날짜와 구역의 인도자를 확인해 주세요."));
    }

    List<DistrictOption> districts(AccessGrant grant) { return districts(grant,null); }

    List<DistrictOption> districts(AccessGrant grant, LocalDate day) {
        var visible = scope.visibility(grant,day);
        Map<String, String> regions = new HashMap<>();
        reference.regions().forEach(region -> regions.put(region.regionCode(), region.name()));
        return scope.districtsOn(day).stream().filter(row -> visible.test(row.key()))
                .map(row -> new DistrictOption(row.key().regionCode(), row.key().districtCode(), row.name(),
                        regions.getOrDefault(row.key().regionCode(), ""))).toList();
    }

    static DistrictOption district(List<DistrictOption> options, String region, String district) {
        if (!DistrictKey.valid(region, district)) throw ApiException.badRequest("INVALID_DISTRICT", "구역을 선택해 주세요.");
        return options.stream().filter(row -> row.regionCode().equals(region) && row.districtCode().equals(district))
                .findFirst().orElseThrow(() -> ApiException.forbidden("OUT_OF_SCOPE", "접근할 수 없는 구역입니다."));
    }

    static DistrictKey key(DistrictOption row) {
        return new DistrictKey(row.regionCode(), row.districtCode());
    }

    static void require(AccessGrant grant, ProgramAction action) {
        if (!grant.canAll(PROGRAM, ProgramAction.ACCESS, ProgramAction.READ, action)) {
            throw ApiException.forbidden("REPORT_ACCESS_DENIED", "전도일보 권한을 확인해 주세요.");
        }
    }

    private static Target target(Person row, List<Stage> stages) { return target(row,stages,null); }

    private static Target target(Person row, List<Stage> stages, String group) {
        return new Target(Long.toString(row.id()), safe(row.name()), row.stageCode(), DailyEvangelismRules.displayStage(row.stageCode(), stages),
                row.failDate() == null ? "ACTIVE" : "DROPPED", safe(row.failReason()), row.source(), row.findDate(),
                row.revision(), safe(row.employeeName()),group,safe(row.teacher()));
    }

    static String safe(String text) {
        return text == null ? null : PhoneMasker.mask(text).text();
    }

    static ApiException stale() {
        return ApiException.conflict("TARGET_CHANGED", "대상자 기록이 변경되었습니다. 새로 조회해 주세요.");
    }

    static void requireReportAdmin(AccessGrant grant) {
        if (!grant.superAdmin()) throw ApiException.forbidden("REPORT_ADMIN_REQUIRED", "관리자만 일보·주간 보고를 조회할 수 있습니다.");
    }

    private static Map<Long, RecordedActivity> strongest(LocalDate from, LocalDate to, List<RecordedActivity> activity) {
        Map<Long, RecordedActivity> strongest = new LinkedHashMap<>();
        activity.stream().filter(row -> inPeriod(row.date(), from, to)).forEach(row -> strongest.merge(
                row.employeeId(), row, (before, after) -> before.status() <= after.status() ? before : after));
        return strongest;
    }

    private static Period period(DistrictOption district, LocalDate from, LocalDate to, List<RecordedActivity> activity,
            List<Change> changes, List<ActivityOption> statusLabels) {
        var strongest = strongest(from, to, activity);
        var counts = statusCounts();
        strongest.values().forEach(row -> counts.computeIfPresent(row.status(), (status, count) -> count + 1));
        var periodChanges = changes.stream().filter(row -> inPeriod(row.date(), from, to)).toList();
        int active = counts.get(1) + counts.get(2) + counts.get(3);
        List<String> lines = new ArrayList<>();
        lines.add("[" + district.name() + " 전도일보]");
        lines.add(from.equals(to) ? from.toString() : from + " ~ " + to);
        lines.add("활동자 " + active + "명");
        counts.forEach((status, count) -> {
            var names = strongest.values().stream().filter(row -> row.status() == status).map(row -> safe(row.name())).toList();
            lines.add(statusLabels.get(status - 1).name() + " " + count + "명" + (names.isEmpty() ? "" : "  " + String.join(", ", names)));
        });
        lines.add("대상자 변경 " + periodChanges.size() + "건");
        periodChanges.forEach(row -> lines.add(row.date() + "  " + row.name() + "  " + switch (row.action()) {
            case "NEW" -> "신규 " + row.toStage();
            case "DROP" -> "탈락 " + row.dropReason();
            default -> row.fromStage() == null ? "도달 " + row.toStage() : row.fromStage() + " → " + row.toStage();
        }));
        return new Period(from, to, counts, active, periodChanges, String.join("\n", lines));
    }

    private static List<Change> displayChanges(List<Change> changes, List<Stage> stageCodes, List<Stage> type1Codes) {
        return changes.stream().map(row -> new Change(row.date(), row.personId(), safe(row.name()), row.action(),
                DailyEvangelismRules.displayStage(row.fromStage(), stageCodes), DailyEvangelismRules.displayStage(row.toStage(), stageCodes),
                safe(row.dropReason()), safe(row.employeeName()), row.className(), row.findDate(),
                type1Codes.stream().filter(item -> item.code().equals(row.type1())).findFirst().map(Stage::name).orElse(row.type1()),
                row.type2())).toList();
    }

    private static Map<Integer, Integer> statusCounts() {
        Map<Integer, Integer> counts = new LinkedHashMap<>();
        for (int status = 1; status <= STATUS_NAMES.size(); status++) counts.put(status, 0);
        return counts;
    }

    private static boolean inPeriod(LocalDate date, LocalDate from, LocalDate to) {
        return !date.isBefore(from) && !date.isAfter(to);
    }
}
