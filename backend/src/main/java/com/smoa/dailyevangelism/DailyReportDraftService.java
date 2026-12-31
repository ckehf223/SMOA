package com.smoa.dailyevangelism;

import static com.smoa.dailyevangelism.DailyEvangelismRules.PROGRAM;
import static com.smoa.dailyevangelism.DailyEvangelismRules.blank;
import static com.smoa.dailyevangelism.DailyEvangelismService.safe;
import static com.smoa.dailyevangelism.DailyEvangelismService.stale;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.access.AccessGrant;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.crypto.ContactVault;
import com.smoa.dailyevangelism.DailyEvangelismData.AssignIntakeRequest;
import com.smoa.dailyevangelism.DailyEvangelismData.ConfirmRequest;
import com.smoa.dailyevangelism.DailyEvangelismData.Context;
import com.smoa.dailyevangelism.DailyEvangelismData.DatedTarget;
import com.smoa.dailyevangelism.DailyEvangelismData.DraftAction;
import com.smoa.dailyevangelism.DailyEvangelismData.DraftEdit;
import com.smoa.dailyevangelism.DailyEvangelismData.DraftBaseline;
import com.smoa.dailyevangelism.DailyEvangelismData.StageCorrection;
import com.smoa.dailyevangelism.DailyEvangelismData.Target;
import com.smoa.dailyevangelism.DailyEvangelismData.UpdateTargetRequest;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.ScopeType;
import com.smoa.program.ProgramAction;

@Service
public class DailyReportDraftService {
    private static final com.fasterxml.jackson.databind.ObjectMapper REQUEST_JSON = new com.fasterxml.jackson.databind.ObjectMapper();
    private static final String CREATE_MARKER = "_createRequestKey";
    private static final List<String> COMPARED_FIELDS = List.of("name","employeeId","stageCode","findDate","type1","type2",
            "gender","age","residence","tool","foundTime","place","teacher","notes","phone",
            "manpikDate","findADate","habBDate","habADate","youngTtaDate","bokshinDate","cardReceivedDate","centerRegisteredDate",
            "failDate","dropReason");
    private record CreateRequest(String date,String regionCode,String districtCode,String draftId,String digest) {}
    private final DailyEvangelismService daily;
    private final DailyEvangelismRepository records;
    private final TargetEditorService editor;
    private final ContactVault vault;

    DailyReportDraftService(DailyEvangelismService daily, DailyEvangelismRepository records,
            TargetEditorService editor, ContactVault vault) {
        this.daily = daily;
        this.records = records;
        this.editor = editor;
        this.vault = vault;
    }

    private record ReportScope(DistrictKey district, LocalDate day) {
        Map<String,String> inputs() {
            return Map.of("date",day.toString(),"regionCode",district.regionCode(),"districtCode",district.districtCode());
        }
        String aad(long id) {
            var region = district.regionCode();
            return "SMOA:v1:DAILY_DRAFT:" + region.length() + ":" + region + district.districtCode() + ":" + day + ":" + id;
        }
    }

    @Transactional(readOnly=true, isolation=Isolation.REPEATABLE_READ)
    public Context context(AccessGrant grant, String date, String region, String district) {
        var current = daily.context(grant,date,region,district);
        if (blank(region) && blank(district)) return current;
        boolean historicalConfirmation=historicalConfirmation(current);
        var reportScope=new ReportScope(new DistrictKey(region,district),current.date());
        var edits=visibleEdits(current,grant,reportScope.district());
        var projected=overlay(current,edits);
        var baselines=records.baselines(reportScope.district(),current.date());
        var changed=new ArrayList<String>();
        for(var row:projected.targets()) {
            var baseline=baselines.get(row.personId());
            long id=Long.parseLong(row.personId());
            if(baseline==null && edits.stream().anyMatch(e->e.id()==id)) baseline=baseline(grant,reportScope,id,current);
            boolean pending=edits.stream().anyMatch(e->e.id()==id);
            String comparison=baseline!=null && current.confirmed() && !pending ? baseline.confirmedFingerprint() : null;
            if (baseline==null) continue;
            if (comparison==null && !historicalConfirmation)
                comparison=fingerprint(readForm(grant,reportScope,row,edits,true));
            if (!baseline.existed() || comparison!=null && !baseline.fingerprint().equals(comparison))
                changed.add(row.personId());
        }
        // 임시 단계 변경까지 반영한 화면 기준으로만 조회한다. 확정본과 변경 비교에는 판정이 들어가지 않는다.
        var newFindings = projected.targets().stream()
                .filter(DailyReportDraftService::newFinding)
                .map(row -> Long.parseLong(row.personId())).filter(id -> id > 0).distinct().toList();
        var decisions = newFindings.isEmpty() ? Map.<String,String>of()
                : records.qualificationDecisions(reportScope.district(),newFindings);
        return new Context(projected.date(),projected.districts(),projected.members(),projected.targets(),projected.stages(),
                projected.pendingIntake(),projected.type1Options(),projected.activityOptions(),projected.confirmed(),projected.pendingChanges(),
                projected.writable(),List.copyOf(changed),projected.latestConfirmedDate(),decisions,projected.excludedMemberCount(),
                projected.writable() && (!current.confirmed() || grant.superAdmin())
                        ? corrections(reportScope,current,edits) : Map.of());
    }

    private static boolean promotionOn(DailyEvangelismRepository.Promotion last, LocalDate day, String stage) {
        return last!=null && day.equals(last.date()) && last.to().equals(stage)
                && StageRollback.rank(last.from())>=0 && StageRollback.rank(last.from())<StageRollback.rank(last.to())
                && DailyEvangelismRules.STAGES.stream().anyMatch(s->s.code().equals(stage))
                && (last.previous()==null || !last.previous().isAfter(day));
    }

    private Map<String,StageCorrection> corrections(ReportScope scope,Context current,List<DraftEdit> edits) {
        var result=new HashMap<String,StageCorrection>();
        var drafts=edits.stream().collect(java.util.stream.Collectors.groupingBy(DraftEdit::id));
        var promotions=records.promotionsOn(scope.district(),scope.day());
        for(var row:current.targets()) {
            var mine=drafts.remove(Long.parseLong(row.personId()));
            if(mine!=null) {
                if(mine.stream().anyMatch(e->e.action()==DraftAction.ASSIGN))continue;
                var edit=mine.getFirst();
                boolean canMove=mine.size()==1 && edit.action()==DraftAction.STAGE
                        && Objects.equals(row.revision(),edit.baseRevision())
                        && StageRollback.rank(row.stageCode())<StageRollback.rank(edit.target().stageCode());
                result.put(row.personId(),new StageCorrection("DRAFT",canMove,row.stageName()));
            } else {
                var last=promotions.get(row.personId());
                if(!"DROPPED".equals(row.status()) && promotionOn(last,scope.day(),row.stageCode()))
                    result.put(row.personId(),new StageCorrection("STAGE",true,DailyEvangelismRules.displayStage(last.from(),current.stages())));
            }
        }
        // 원본의 찾기일이 이동해 이 일보에 임시본만 남아 있어도 취소는 가능해야 한다.
        drafts.forEach((id,mine)->{
            if(id>0 && mine.stream().noneMatch(e->e.action()==DraftAction.ASSIGN))
                result.put(Long.toString(id),new StageCorrection("DRAFT",false,null));
        });
        return Map.copyOf(result);
    }

    private List<DraftEdit> visibleEdits(Context current,AccessGrant grant,DistrictKey district) {
        if (historicalConfirmation(current) || current.confirmed() && !grant.superAdmin()) return List.of();
        return applicableEdits(current.date(),records.draft(district,current.date()));
    }

    private static boolean newFinding(Target row) {
        return "CB".equals(row.stageCode()) && "NEW".equals(row.reportGroup()) && !"DROPPED".equals(row.status());
    }

    // 일보 조회 권한과 구역 범위를 다시 검사하고, 화면과 동일한 확정본·초안 기준으로 신청서를 찾는다.
    public String qualificationApplicationId(AccessGrant grant,String date,String region,String district,String personId) {
        long id = DailyEvangelismRules.id(personId);
        DailyEvangelismRules.date(date,false);
        if (blank(region) || blank(district)) throw ApiException.badRequest("INVALID_DISTRICT","구역을 선택해 주세요.");
        var current = daily.context(grant,date,region,district);
        var key = new DistrictKey(region,district);
        var projected = overlay(current,visibleEdits(current,grant,key));
        if (newFinding(target(projected.targets(),id))) {
            String applicationId = records.qualificationApplicationId(key,id);
            if (!blank(applicationId)) return applicationId;
        }
        throw ApiException.notFound("선택한 일보에서 신규 찾B 판별 정보를 찾을 수 없습니다.");
    }

    private static boolean historicalConfirmation(Context context) {
        return context.confirmed() && DailyEvangelismService.beforeLatestConfirmation(context.date(),context.latestConfirmedDate());
    }

    private Context overlay(Context context, List<DraftEdit> edits) {
        edits=applicableEdits(context.date(),edits);
        if (edits.isEmpty()) return context;
        var targets = new LinkedHashMap<String,Target>();
        for (var target : context.targets()) targets.put(target.personId(),target);
        for (var edit : edits) {
            var target = edit.target();
            var existing=targets.get(target.personId());
            // A saved draft must never put a transferred person back in a former district.
            // Keep the draft itself so confirmation can reject stale revisions without losing edits.
            if (existing == null && edit.id() > 0 && edit.action() != DraftAction.ASSIGN) continue;
            if(existing!=null && "DROPPED".equals(existing.status()) && !"DROPPED".equals(target.status()))continue;
            if (target.teacher()==null) {
                var previous = targets.get(target.personId());
                target = target.withTeacher(edit.values().getOrDefault("teacher",previous==null ? null : previous.teacher()));
            }
            targets.put(target.personId(),target);
        }
        var pending = context.pendingIntake().stream().filter(target -> !targets.containsKey(target.personId())).toList();
        return new Context(context.date(),context.districts(),context.members(),List.copyOf(targets.values()),
                context.stages(),pending,context.type1Options(),context.activityOptions(),context.confirmed(),
                edits.stream().map(edit -> edit.target().personId()).distinct().toList(),context.writable(),
                context.changedTargets(),context.latestConfirmedDate(),context.qualificationDecisions(),context.excludedMemberCount(),Map.of());
    }

    private List<DraftEdit> applicableEdits(LocalDate day,List<DraftEdit> edits) {
        var dates=records.firstDropDates(edits.stream().map(DraftEdit::id).filter(id->id>0).distinct().toList());
        var accepted=new ArrayList<DraftEdit>();
        var closed=new java.util.HashSet<String>();
        for(var edit:edits) {
            if(edit.action()==DraftAction.RETURN)continue;
            var terminal=dates.get(edit.target().personId());
            if(terminal!=null && terminal.isBefore(day))continue;
            if((day.equals(terminal) || closed.contains(edit.target().personId())) && !"DROPPED".equals(edit.target().status()))continue;
            accepted.add(edit);
            if("DROPPED".equals(edit.target().status()))closed.add(edit.target().personId());
        }
        return List.copyOf(accepted);
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public String saveForm(AccessGrant grant, Long requestedId, Map<String,String> input) {
        var scope = editable(grant,input.get("date"),input.get("regionCode"),input.get("districtCode"));
        var edits = records.draft(scope.district(),scope.day());
        long id = requestedId == null ? edits.stream().mapToLong(DraftEdit::id).filter(value -> value < 0).min().orElse(0) - 1 : requestedId;
        var old = requestedId == null ? null : target(current(grant,scope,edits).targets(),id);
        if (old != null && !Objects.equals(old.revision(),input.get("revision"))) throw stale();
        var before = old == null ? Map.<String,Object>of() : readForm(grant,scope,old,edits);
        var values = editor.validateDailyDraft(grant,scope.district(),scope.day(),old,before,input);
        String requestKey=requestedId==null ? createRequestKey(grant,input.get("requestId")) : null;
        String requestDigest=requestKey==null ? null : createDigest(scope,values);
        if (requestKey!=null) {
            String previous=records.createRequest(requestKey);
            if (previous!=null) return replayCreate(scope,edits,requestKey,requestDigest,previous);
            values.put(CREATE_MARKER,requestKey);
        }
        var employee = values.containsKey("employeeId") && !blank(values.get("employeeId"))
                && !values.get("employeeId").equals(Objects.toString(before.get("employeeId"),""))
                ? daily.introducer(scope.district(),scope.day(),values.get("employeeId")) : null;
        if (values.containsKey("phone") && !blank(values.get("phone"))) {
            values.put("phone",vault.seal(values.get("phone"),scope.aad(id)).envelope());
        }
        String stage = values.getOrDefault("stageCode", old == null ? "" : old.stageCode());
        boolean stageChanged = old == null || !Objects.equals(stage,old.stageCode());
        if(old!=null && stageChanged)values.putAll(daily.rollbackFields(scope.district(),scope.day(),id,old.stageCode(),stage,before,false));
        boolean dropped = values.containsKey("failDate") ? !blank(values.get("failDate")) : old != null && "DROPPED".equals(old.status());
        var target = new Target(Long.toString(id),safe(values.get("name")),stage,
                DailyEvangelismRules.displayStage(stage,daily.reportStages()),dropped ? "DROPPED" : "ACTIVE",
                dropped ? safe(values.getOrDefault("dropReason",Objects.toString(before.get("dropReason"),""))) : null,
                old == null ? "DAILY_REPORT" : old.source(),
                blank(values.get("findDate")) ? null : DailyEvangelismRules.date(values.get("findDate"),false),
                UUID.randomUUID().toString(), employee == null ? (old == null ? null : old.introducer()) : safe(employee.name()),
                dropped ? "DROP" : stageChanged ? old==null ? "NEW" : StageRollback.projectedGroup(old.stageCode(),stage,before,scope.day()) : "DROPPED".equals(old.status()) ? "KEEP" : old.reportGroup(),
                safe(values.get("teacher")));
        append(grant,scope,edits,new DraftEdit(id,DraftAction.FORM,Map.copyOf(values),baseRevision(edits,id,old),target));
        if (requestKey!=null) records.recordCreateRequest(requestKey,createJson(new CreateRequest(scope.day().toString(),
                scope.district().regionCode(),scope.district().districtCode(),target.personId(),requestDigest)),AuditStamp.current());
        return target.personId();
    }

    static String createRequestKey(AccessGrant grant,String raw) {
        if (raw==null) return null; // Existing clients remain compatible.
        String request;
        try { request=UUID.fromString(raw).toString();if (!request.equalsIgnoreCase(raw)) throw new IllegalArgumentException(); }
        catch (IllegalArgumentException invalid) { throw ApiException.badRequest("INVALID_REPORT_REQUEST_ID","등록 요청 식별자를 확인해 주세요."); }
        String actor=grant.accountId();
        return "DC1_"+org.apache.commons.codec.digest.DigestUtils.sha256Hex(actor.length()+":"+actor+":"+request);
    }

    private static String createJson(Object value) {
        try { return REQUEST_JSON.writeValueAsString(value); }
        catch (com.fasterxml.jackson.core.JsonProcessingException failure) { throw new IllegalStateException("등록 요청을 보관할 수 없습니다.",failure); }
    }

    private static String createDigest(ReportScope scope,Map<String,String> values) {
        var canonical=new java.util.TreeMap<>(values);canonical.putAll(scope.inputs());
        return org.apache.commons.codec.digest.DigestUtils.sha256Hex(createJson(canonical));
    }

    private static String replayCreate(ReportScope scope,List<DraftEdit> edits,String key,String digest,String raw) {
        CreateRequest prior;
        try { prior=REQUEST_JSON.readValue(raw,CreateRequest.class); }
        catch (com.fasterxml.jackson.core.JsonProcessingException failure) { throw new IllegalStateException("등록 요청을 확인할 수 없습니다.",failure); }
        if (prior==null || !scope.day().toString().equals(prior.date()) || !scope.district().regionCode().equals(prior.regionCode())
                || !scope.district().districtCode().equals(prior.districtCode()) || !digest.equals(prior.digest()))
            throw ApiException.conflict("REPORT_CREATE_REQUEST_CHANGED","이미 사용한 등록 요청의 내용이 달라졌습니다. 일보를 다시 조회해 주세요.");
        if (edits.stream().noneMatch(edit->edit.target().personId().equals(prior.draftId())&&key.equals(edit.values().get(CREATE_MARKER))))
            throw ApiException.conflict("REPORT_CREATE_REQUEST_CONSUMED","이미 반영되거나 취소된 등록 요청입니다. 일보를 다시 조회해 주세요.");
        return prior.draftId();
    }

    @Transactional(readOnly=true, isolation=Isolation.REPEATABLE_READ)
    public Map<String,Object> readForm(AccessGrant grant,String date,String region,String district,long id) {
        DailyEvangelismService.require(grant,ProgramAction.WRITE);
        var scope = scope(grant,date,region,district);
        var context = daily.context(grant,date,region,district);
        var edits = historicalConfirmation(context) ? List.<DraftEdit>of() : records.draft(scope.district(),scope.day());
        return readForm(grant,scope,target(overlay(context,edits).targets(),id),edits);
    }

    private Map<String,Object> readForm(AccessGrant grant,ReportScope scope,Target projected,List<DraftEdit> edits) {
        return readForm(grant,scope,projected,edits,false);
    }
    private Map<String,Object> readForm(AccessGrant grant,ReportScope scope,Target projected,List<DraftEdit> edits,boolean comparison) {
        long id = Long.parseLong(projected.personId());
        // A pending intake has no district person form until its assignment is confirmed.
        boolean assignedHere = edits.stream().anyMatch(edit -> edit.id()==id && edit.action()==DraftAction.ASSIGN);
        if (assignedHere) throw ApiException.conflict("ASSIGNMENT_PENDING","인도자 배정을 확정한 뒤 상세 정보를 수정할 수 있습니다.");
        var fields = id < 0 ? new HashMap<String,Object>() : comparison ? editor.readForDailyComparison(scope.district(),id,scope.day())
                : editor.readOn(grant,scope.district(),id,scope.day());
        for (var edit : edits) {
            if (edit.id() != id) continue;
            if (edit.action()==DraftAction.FORM) fields.putAll(openValues(scope,edit));
            if (edit.action()==DraftAction.STAGE && edit.values().containsKey("teacher")) fields.put("teacher",edit.values().get("teacher"));
            if(edit.action()==DraftAction.STAGE)StageRollback.DATES.keySet().forEach(field->{
                if(edit.values().containsKey(field))fields.put(field,edit.values().get(field));
            });
        }
        if(!comparison)fields.put("name",projected.name());
        fields.put("employeeName",projected.introducer());
        fields.put("stageCode",projected.stageCode());
        fields.put("findDate",projected.findDate()==null ? "" : projected.findDate().toString());
        fields.put("dropReason",Objects.toString(projected.dropReason(),""));
        fields.put("failDate","DROPPED".equals(projected.status()) ? scope.day().toString() : "");
        fields.put("revision",projected.revision());
        if(!comparison)fields.put("teacher",Objects.toString(projected.teacher(),Objects.toString(fields.get("teacher"),"")));
        return fields;
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public Target change(AccessGrant grant,String rawId,UpdateTargetRequest input,boolean restore) {
        var scope = editable(grant,input.date(),input.regionCode(),input.districtCode());
        if(restore)throw DailyEvangelismRules.newSubmissionRequired();
        var edits = records.draft(scope.district(),scope.day());
        long id;
        try { id = Long.parseLong(rawId); }
        catch (NumberFormatException invalid) { throw ApiException.badRequest("INVALID_REPORT_ID","대상자 식별자를 확인해 주세요."); }
        var old = target(current(grant,scope,edits).targets(),id);
        if (!Objects.equals(old.revision(),input.revision())) throw stale();
        boolean dropped = "DROPPED".equals(old.status());
        if (dropped != restore) throw ApiException.conflict("INVALID_TARGET_STATUS",
                restore ? "이미 진행 중인 대상자입니다." : "탈락한 대상자는 먼저 복귀해 주세요.");
        boolean stageChange = !blank(input.stageCode());
        boolean drop = !blank(input.dropReason());
        if (restore ? stageChange || drop : stageChange==drop)
            throw ApiException.badRequest("INVALID_TARGET_CHANGE","변경할 단계를 선택하거나 탈락 사유를 입력해 주세요.");
        String stage = stageChange ? DailyEvangelismRules.stage(input.stageCode(),daily.reportStages()) : old.stageCode();
        String teacher = DailyEvangelismRules.stageTeacher(input.teacher(),stageChange ? stage : null,daily.reportStages());
        if (stageChange && stage.equals(old.stageCode())) return old;
        String reason = drop ? DailyEvangelismRules.dropReason(input.dropReason(),true) : "";
        var before=stageChange ? readForm(grant,scope,old,edits) : Map.<String,Object>of();
        var cleared=stageChange ? daily.rollbackFields(scope.district(),scope.day(),id,old.stageCode(),stage,before,false) : Map.<String,String>of();
        var action = restore ? DraftAction.RETURN : drop ? DraftAction.DROP : DraftAction.STAGE;
        var projected = new Target(old.personId(),old.name(),stage,DailyEvangelismRules.displayStage(stage,daily.reportStages()),
                drop ? "DROPPED" : "ACTIVE",safe(reason),old.source(),
                old.findDate()==null && DailyEvangelismRules.findingStage(stage) ? scope.day() : old.findDate(),
                UUID.randomUUID().toString(),old.introducer(),drop ? "DROP" : stageChange ? StageRollback.projectedGroup(old.stageCode(),stage,before,scope.day()) : "KEEP",
                teacher==null ? old.teacher() : safe(teacher));
        var values = new LinkedHashMap<String,String>();
        values.put("stageCode",stageChange ? stage : ""); values.put("dropReason",reason);
        values.putAll(cleared);
        if (teacher!=null) values.put("teacher",teacher);
        return append(grant,scope,edits,new DraftEdit(id,action,Map.copyOf(values),
                baseRevision(edits,id,old),projected));
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public Target assign(AccessGrant grant,String rawId,AssignIntakeRequest input) {
        if (grant.scope().type()!=ScopeType.ALL)
            throw ApiException.forbidden("INTAKE_SCOPE_DENIED","전체 구역 범위에서만 미배정 접수를 확인하고 배정할 수 있습니다.");
        var scope = editable(grant,input.date(),input.regionCode(),input.districtCode());
        var edits = records.draft(scope.district(),scope.day());
        long id = DailyEvangelismRules.id(rawId);
        var old = target(current(grant,scope,edits).pendingIntake(),id);
        if (!Objects.equals(old.revision(),input.revision())) throw stale();
        var employee = daily.introducer(scope.district(),scope.day(),input.employeeId());
        var projected = new Target(rawId,old.name(),old.stageCode(),old.stageName(),"ACTIVE",null,old.source(),old.findDate(),
                UUID.randomUUID().toString(),safe(employee.name()),"KEEP",old.teacher());
        return append(grant,scope,edits,new DraftEdit(id,DraftAction.ASSIGN,Map.of("employeeId",input.employeeId()),old.revision(),projected));
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public void discard(AccessGrant grant,String rawId,ConfirmRequest input) {
        var scope = editable(grant,input.date(),input.regionCode(),input.districtCode());
        if (records.draft(scope.district(),scope.day()).stream().anyMatch(edit -> edit.target().personId().equals(rawId)
                && edit.id()<0))
            throw ApiException.conflict("DELETE_APPROVAL_REQUIRED","찾B 신규 건은 삭제 상신 후 admin 승인으로 취소할 수 있습니다.");
        var edits = records.draft(scope.district(),scope.day()).stream()
                .filter(edit -> !edit.target().personId().equals(rawId)).toList();
        records.saveDraft(scope.district(),scope.day(),edits,AuditStamp.current());
    }

    public record Correction(String date,String regionCode,String districtCode,String revision,
            String source,String action,String newDate) {}

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public void correctStage(AccessGrant grant,String rawId,Correction input) {
        var scope=editable(grant,input.date(),input.regionCode(),input.districtCode());
        var key=scope.district();
        if(!DailyEvangelismService.writable(grant,key))
            throw ApiException.forbidden("REPORT_SCOPE_DENIED","해당 구역의 전도일보를 정정할 권한이 없습니다.");
        var day=scope.day();
        long id=DailyEvangelismRules.id(rawId);
        if(blank(input.revision()) || !Long.toString(id).equals(rawId)) throw stale();
        boolean move="MOVE".equals(input.action());
        if(!move && (!"UNDO".equals(input.action()) || !blank(input.newDate())))
            throw ApiException.badRequest("INVALID_CORRECTION","되돌리기 또는 날짜 변경을 선택해 주세요.");
        LocalDate next=move ? DailyEvangelismRules.date(input.newDate(),false) : null;
        if(move && (next.equals(day) || next.isAfter(LocalDate.now(java.time.ZoneId.of("Asia/Seoul")))))
            throw ApiException.badRequest("INVALID_CORRECTION_DATE","기존 날짜와 다른 오늘까지의 날짜를 선택해 주세요.");
        if(records.deletionRequests().stream().anyMatch(r->"PENDING".equals(r.status()) && r.personId().equals(rawId)
                && r.regionCode().equals(key.regionCode()) && r.districtCode().equals(key.districtCode())))
            throw ApiException.conflict("DELETE_REQUEST_PENDING","삭제 검토 중인 대상자는 정정할 수 없습니다.");
        if(move) {
            daily.requireEditable(grant,key,next);
            if(records.draft(key,next).stream().anyMatch(e->e.id()==id))
                throw ApiException.conflict("DESTINATION_DRAFT","변경할 날짜에 이 대상자의 임시 변경이 있습니다. 해당 일보를 먼저 확인해 주세요.");
        }
        var edits=records.draft(key,day);
        var mine=edits.stream().filter(e->e.id()==id).toList();
        if("DRAFT".equals(input.source())) {
            if(mine.isEmpty() || !input.revision().equals(mine.getLast().target().revision())
                    || mine.stream().anyMatch(e->e.action()==DraftAction.ASSIGN))throw stale();
            if(move) {
                if(mine.size()!=1 || mine.getFirst().action()!=DraftAction.STAGE)
                    throw ApiException.conflict("NOT_SINGLE_STAGE","여러 항목을 수정한 건은 임시 변경을 되돌린 뒤 원하는 날짜에 다시 입력해 주세요.");
                var edit=mine.getFirst();
                var dest=target(daily.context(grant,next.toString(),key.regionCode(),key.districtCode()).targets(),id);
                if(!Objects.equals(dest.revision(),edit.baseRevision()))throw stale();
                var original=target(daily.context(grant,input.date(),key.regionCode(),key.districtCode()).targets(),id);
                if(!Objects.equals(original.stageCode(),dest.stageCode()) || dest.findDate()!=null && dest.findDate().isAfter(next)
                        || StageRollback.rank(dest.stageCode())>=StageRollback.rank(edit.target().stageCode()))
                    throw ApiException.conflict("INVALID_STAGE_ORDER","변경할 날짜의 기존 단계와 순서를 확인해 주세요.");
                change(grant,rawId,new UpdateTargetRequest(next.toString(),key.regionCode(),key.districtCode(),
                        edit.target().stageCode(),null,dest.revision(),edit.values().get("teacher")),false);
            }
            records.saveDraft(key,day,edits.stream().filter(e->e.id()!=id).toList(),AuditStamp.current());
            return;
        }
        if(!"STAGE".equals(input.source()) || !mine.isEmpty())throw stale();
        var person=records.lockTarget(key,day,id);
        if(person==null || !input.revision().equals(person.revision()))throw stale();
        var last=records.lastPromotion(key,id);
        if(!promotionOn(last,day,person.stageCode()) || person.failDate()!=null || records.firstDropDate(id)!=null)
            throw ApiException.conflict("NOT_LAST_PROMOTION","해당 일자의 마지막 단계 상신만 정정할 수 있습니다. 이후 이력을 확인해 주세요.");
        if(move && (person.findDate()!=null && next.isBefore(person.findDate())
                || last.previous()!=null && next.isBefore(last.previous())))
            throw ApiException.badRequest("INVALID_STAGE_ORDER","찾기일이나 이전 단계보다 앞선 날짜로 옮길 수 없습니다.");
        var fields=records.targetFormOn(key,id,day);
        if(fields==null)throw stale();
        var toField=DailyTargetHistory.milestoneField(last.to());
        boolean adjust=!Objects.equals(toField,DailyTargetHistory.milestoneField(last.from()));
        if(toField==null || adjust && !day.equals(StageRollback.arrival(last.to(),fields)))
            throw ApiException.conflict("INVALID_STAGE_DATES","대상자 관리의 단계 도달일과 상신 이력을 확인해 주세요.");
        // 이관 자료에는 상신 로그 없이 도달일만 남은 단계도 있다.
        for(var milestone:StageRollback.DATES.entrySet()) {
            if(adjust && milestone.getKey().equals(toField))continue;
            var date=DailyEvangelismRules.storedDate(Objects.toString(fields.get(milestone.getKey()),"").replace("-",""));
            if(date!=null && (milestone.getValue()>StageRollback.rank(last.from()) || date.isAfter(move?next:day)))
                throw ApiException.conflict("INVALID_STAGE_ORDER","다른 단계 도달일과 순서가 맞지 않습니다. 대상자 관리에서 날짜를 확인해 주세요.");
        }
        if(move && records.lockTarget(key,next,id)==null)throw stale();
        var latest=daily.latestConfirmedDate(key,true);
        var pending=records.draftDays(key,id,latest==null ? LocalDate.of(1000,1,1) : latest);
        if(!pending.isEmpty())throw ApiException.conflict("OTHER_DRAFT",pending.getFirst()+" 일보에 이 대상자의 임시 변경이 있습니다. 먼저 해당 일보에서 되돌려 주세요.");
        records.correctPromotion(key,person,last,next,adjust,AuditStamp.current());
        daily.refreshConfirmed(grant,key,day);
        if(grant.superAdmin() && records.isConfirmed(key,day))rememberConfirmedFingerprints(grant,scope,rawId);
        if(move) daily.refreshConfirmed(grant,key,next);
        if(move && grant.superAdmin() && records.isConfirmed(key,next))rememberConfirmedFingerprints(grant,new ReportScope(key,next),rawId);
    }

    /** Called inside DailyHoldService's transaction after the common business lock. */
    record HoldSnapshot(Target target,Map<String,String> form,Map<String,String> originalForm) {
        @Override public String toString() { return "HoldSnapshot[protected]"; }
    }

    HoldSnapshot snapshotForHold(AccessGrant grant,String rawId,DailyHoldData.Submit input) {
        var scope=editable(grant,input.date(),input.regionCode(),input.districtCode());
        long id=Long.parseLong(rawId);
        var edits=records.draft(scope.district(),scope.day());
        var projected=target(current(grant,scope,edits).targets(),id);
        if (!Objects.equals(projected.revision(),input.revision())) throw stale();
        if (!"CB".equals(projected.stageCode()) || !"NEW".equals(projected.reportGroup())
                || !"ACTIVE".equals(projected.status()) || !scope.day().equals(projected.findDate()))
            throw ApiException.conflict("ONLY_NEW_FIND_B","선택 일자에 새로 등록한 활성 찾B만 보류할 수 있습니다.");
        Map<String,Object> original=Map.of();
        if (id>0) {
            var live=records.lockTarget(scope.district(),scope.day(),id);
            var dated=daily.context(grant,scope.day().toString(),scope.district().regionCode(),scope.district().districtCode())
                    .targets().stream().filter(row -> row.personId().equals(rawId)).findFirst().orElseThrow(DailyEvangelismService::stale);
            if (live==null || !"CB".equals(live.stageCode()) || live.failDate()!=null
                    || !scope.day().equals(live.findDate()) || !"CB".equals(dated.stageCode()) || !"NEW".equals(dated.reportGroup()))
                throw ApiException.conflict("ONLY_NEW_FIND_B","기존 유지 건이나 진행 이력이 있는 대상자는 보류할 수 없습니다.");
            if (edits.stream().anyMatch(edit -> edit.id()==id && !Objects.equals(edit.baseRevision(),live.revision()))) throw stale();
            original=editor.readOn(grant,scope.district(),id,scope.day());
            for (String field : DailyTargetHistory.DATE_FIELDS.subList(1,DailyTargetHistory.DATE_FIELDS.size()))
                if (!Objects.toString(original.get(field),"").isBlank())
                    throw ApiException.conflict("HOLD_TARGET_PROGRESS","다음 단계 이력이 있는 대상자는 신규 보류할 수 없습니다.");
        }
        var form=readForm(grant,scope,projected,edits);
        return new HoldSnapshot(projected,holdStrings(form),holdStrings(original));
    }

    void removeForHold(AccessGrant grant,String rawId,DailyHoldData.Submit input) {
        var scope=editable(grant,input.date(),input.regionCode(),input.districtCode());
        records.saveDraft(scope.district(),scope.day(),records.draft(scope.district(),scope.day()).stream()
                .filter(edit -> !edit.target().personId().equals(rawId)).toList(),AuditStamp.current());
    }

    private static Map<String,String> holdStrings(Map<String,Object> input) {
        var result=new LinkedHashMap<String,String>();
        input.forEach((key,value) -> result.put(key,Objects.toString(value,"")));
        return Map.copyOf(result);
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public Context confirm(AccessGrant grant,ConfirmRequest input) {
        return applyConfirmation(grant,input,false);
    }

    /** Finalization freezes the currently saved data; pending deletion decisions are left for their separate approval flow. */
    Context confirmForFinalization(AccessGrant grant,ConfirmRequest input) {
        DailyEvangelismService.requireReportAdmin(grant);
        return applyConfirmation(grant,input,true);
    }

    private Context applyConfirmation(AccessGrant grant,ConfirmRequest input,boolean finalizing) {
        DailyEvangelismService.require(grant,ProgramAction.WRITE);
        var scope = scope(grant,input.date(),input.regionCode(),input.districtCode());
        records.lockDistrict(scope.district());
        daily.requireCurrentReport(scope.district(),scope.day());
        if (!finalizing && !grant.superAdmin() && records.pendingDeletion(scope.district(),scope.day()))
            throw ApiException.conflict("DELETE_REQUEST_PENDING","삭제 상신을 승인 또는 반려한 뒤 일보를 확정해 주세요.");
        var editedForms = new java.util.LinkedHashSet<String>();
        boolean writesConfirmation=!records.isConfirmed(scope.district(),scope.day()) || grant.superAdmin();
        if (writesConfirmation) {
            daily.requireEditable(grant,scope.district(),scope.day());
            var allEdits = records.draft(scope.district(),scope.day());
            // A deletion request may refer to a negative draft ID. Do not materialize or rewrite its protected candidate.
            var pendingIds = records.deletionRequests().stream().filter(request -> "PENDING".equals(request.status())
                    && request.date().equals(scope.day()) && request.regionCode().equals(scope.district().regionCode())
                    && request.districtCode().equals(scope.district().districtCode()))
                    .map(DailyDeletionData.Request::personId).collect(java.util.stream.Collectors.toSet());
            var edits = allEdits.stream().filter(edit -> !pendingIds.contains(edit.target().personId())).toList();
            edits=applicableEdits(scope.day(),edits);
            var master = daily.context(grant,input.date(),input.regionCode(),input.districtCode());
            var live = new HashMap<String,String>();
            var projected = new HashMap<Long,Target>();
            master.targets().forEach(row -> {
                live.put(row.personId(),row.revision());
                projected.put(Long.parseLong(row.personId()),row);
            });
            master.pendingIntake().forEach(row -> live.put(row.personId(),row.revision()));
            for (var edit : edits) {
                if (edit.id()>0 && !live.containsKey(edit.target().personId()))
                    throw ApiException.conflict("TARGET_CHANGED","임시 변경한 대상자의 소속 또는 상태가 달라졌습니다. 원본과 소속을 확인한 후 다시 확정해 주세요.");
                if (edit.id()>0 && !Objects.equals(edit.baseRevision(),live.get(edit.target().personId())))
                    throw ApiException.conflict("TARGET_CHANGED",scope.day()+" 일보에서 "+edit.target().name()+" 님의 원본이 변경되었습니다. 대상자 탭에서 되돌리기를 눌러 임시 변경을 취소한 뒤 다시 확인해 주세요.");
            }
            // Legacy drafts also capture their original comparison before any master write.
            var baselines=new LinkedHashMap<>(records.baselines(scope.district(),scope.day()));
            boolean addedBaseline=false;
            for(var edit:edits) if(!baselines.containsKey(edit.target().personId())) {
                baselines.put(edit.target().personId(),baseline(grant,scope,edit.id(),master));addedBaseline=true;
            }
            if(addedBaseline)records.saveBaselines(scope.district(),scope.day(),baselines,AuditStamp.current());
            var finalTargets=overlay(master,edits).targets().stream().collect(java.util.stream.Collectors.toMap(Target::personId,java.util.function.Function.identity()));
            var unchanged=new java.util.HashSet<Long>();
            for(var edit:edits) {
                var stored=master.targets().stream().filter(t->t.personId().equals(edit.target().personId())).findFirst().orElse(null);
                if(stored!=null && sameAsMaster(grant,scope,edit.id(),stored,finalTargets.get(edit.target().personId()),edits))unchanged.add(edit.id());
            }
            edits=edits.stream().filter(edit->!unchanged.contains(edit.id())).toList();
            var assigned = new HashMap<Long,Long>();
            var latest = new HashMap<>(live);
            for (var edit : edits) {
                long id = assigned.getOrDefault(edit.id(),edit.id());
                var so = scope.inputs();
                var key = scope.district();
                var day = scope.day();
                if (edit.action()==DraftAction.FORM) {
                    var previous=projected.get(edit.id());
                    long formPersonId=id;
                    DatedTarget beforeForm=id>0 && previous!=null && !Objects.equals(previous.stageCode(),edit.target().stageCode())
                            ? records.reportTargets(key,day).stream().filter(row->row.person().id()==formPersonId).findFirst()
                                .orElseThrow(DailyEvangelismService::stale) : null;
                    var values = openValues(scope,edit);
                    values.putAll(so);
                    if (id>0) {
                        var currentForm=records.targetFormOn(key,id,day);
                        if(currentForm==null)throw stale();
                        if(values.containsKey("stageCode"))daily.rollbackFields(key,day,id,Objects.toString(currentForm.get("stageCode"),""),
                                edit.target().stageCode(),currentForm,false);
                        values.put("revision",latest.get(Long.toString(id)));
                        values.remove("stageCode");
                    }
                    values.remove("failDate");
                    values.remove("returnDate");
                    String dropReason = values.remove("dropReason");
                    values.remove("stageApplyDate");
                    id = Long.parseLong(editor.save(grant,PROGRAM,id<0 ? null : id,values));
                    assigned.put(edit.id(),id);
                    editedForms.add(Long.toString(id));
                    persistFormChanges(grant,scope,id,previous,edit.target(),dropReason,beforeForm);
                    latest.put(Long.toString(id),persistedRevision(scope,id));
                } else if (edit.action()==DraftAction.ASSIGN) {
                    var changed = daily.assignIntake(grant,Long.toString(id),new AssignIntakeRequest(day.toString(),
                            key.regionCode(),key.districtCode(),edit.values().get("employeeId"),latest.get(Long.toString(id))));
                    latest.put(Long.toString(id),changed.revision());
                } else {
                    var change = new UpdateTargetRequest(day.toString(),key.regionCode(),key.districtCode(),
                            edit.values().get("stageCode"),edit.values().get("dropReason"),latest.get(Long.toString(id)),edit.values().get("teacher"));
                    var changed = edit.action()==DraftAction.RETURN ? daily.restore(grant,Long.toString(id),change)
                            : daily.update(grant,Long.toString(id),change);
                    latest.put(Long.toString(id),changed.revision());
                }
                projected.put(edit.id(),edit.target());
            }
            boolean remapped=false;
            for(var entry:assigned.entrySet()) if(entry.getKey()<0 && !entry.getKey().equals(entry.getValue())) {
                var original=baselines.remove(Long.toString(entry.getKey()));
                if(original!=null) { baselines.putIfAbsent(Long.toString(entry.getValue()),original);remapped=true; }
            }
            if(remapped)records.saveBaselines(scope.district(),scope.day(),baselines,AuditStamp.current());
            if (!allEdits.isEmpty()) records.saveDraft(scope.district(),scope.day(),allEdits.stream()
                    .filter(edit -> pendingIds.contains(edit.target().personId())).toList(),AuditStamp.current());
        }
        daily.confirm(grant,input,editedForms);
        if(writesConfirmation)rememberConfirmedFingerprints(grant,scope,null);
        return context(grant,input.date(),input.regionCode(),input.districtCode());
    }

    private void rememberConfirmedFingerprints(AccessGrant grant,ReportScope scope,String onlyId) {
        var baselines=new LinkedHashMap<>(records.baselines(scope.district(),scope.day()));
        if(baselines.isEmpty())return;
        var confirmed=daily.context(grant,scope.day().toString(),scope.district().regionCode(),scope.district().districtCode());
        boolean changed=false;
        for(var row:confirmed.targets()) {
            if(onlyId!=null && !onlyId.equals(row.personId()))continue;
            var original=baselines.get(row.personId());
            if(original==null || !original.existed())continue;
            String applied=fingerprint(readForm(grant,scope,row,List.of(),true));
            if(!applied.equals(original.confirmedFingerprint())) {
                baselines.put(row.personId(),new DraftBaseline(true,original.fingerprint(),applied));changed=true;
            }
        }
        if(changed)records.saveBaselines(scope.district(),scope.day(),baselines,AuditStamp.current());
    }

    private void persistFormChanges(AccessGrant grant,ReportScope scope,long id,Target before,Target after,String reason,DatedTarget beforeForm) {
        String personId = Long.toString(id);
        boolean wasDropped = before!=null && "DROPPED".equals(before.status());
        boolean dropped = "DROPPED".equals(after.status());
        if (wasDropped && !dropped) {
            throw DailyEvangelismRules.newSubmissionRequired();
        }
        if (before!=null && !Objects.equals(before.stageCode(),after.stageCode())) {
            daily.updateAfterForm(grant,scope.district(),scope.day(),id,change(scope,id,after.stageCode(),null),beforeForm);
        }
        if (dropped && !wasDropped) {
            daily.update(grant,personId,change(scope,id,null,reason));
        } else if (dropped && reason!=null && !Objects.equals(before.dropReason(),safe(reason))) {
            daily.correctReportDropReason(grant,scope.district(),scope.day(),id,reason);
        }
    }

    private UpdateTargetRequest change(ReportScope scope,long id,String stage,String reason) {
        return new UpdateTargetRequest(scope.day().toString(),scope.district().regionCode(),scope.district().districtCode(),
                stage,reason,persistedRevision(scope,id));
    }

    private String persistedRevision(ReportScope scope,long id) {
        var stored=records.lockTarget(scope.district(),scope.day(),id);
        if (stored==null) throw stale();
        return stored.revision();
    }

    private Context current(AccessGrant grant,ReportScope scope,List<DraftEdit> edits) {
        return overlay(daily.context(grant,scope.day().toString(),scope.district().regionCode(),scope.district().districtCode()),edits);
    }

    private ReportScope scope(AccessGrant grant,String date,String region,String district) {
        var day=DailyEvangelismRules.date(date,false);
        var key = DailyEvangelismService.key(DailyEvangelismService.district(daily.districts(grant,day),region,district));
        return new ReportScope(key,day);
    }

    private ReportScope editable(AccessGrant grant,String date,String region,String district) {
        DailyEvangelismService.require(grant,ProgramAction.WRITE);
        var scope = scope(grant,date,region,district);
        daily.requireEditable(grant,scope.district(),scope.day());
        return scope;
    }

    private static Target target(List<Target> rows,long id) {
        return rows.stream().filter(row -> row.personId().equals(Long.toString(id))).findFirst()
                .orElseThrow(() -> ApiException.notFound("선택한 일보의 대상자를 찾을 수 없습니다."));
    }

    private static String baseRevision(List<DraftEdit> edits,long id,Target old) {
        if (id<0) return null;
        return edits.stream().filter(edit -> edit.id()==id).findFirst().map(DraftEdit::baseRevision)
                .orElse(old==null ? null : old.revision());
    }

    private Map<String,String> openValues(ReportScope scope,DraftEdit edit) {
        var values = new HashMap<>(edit.values());
        values.remove(CREATE_MARKER);
        if (!blank(values.get("phone"))) values.put("phone",vault.openText(values.get("phone"),scope.aad(edit.id())));
        return values;
    }

    private Target append(AccessGrant grant,ReportScope scope,List<DraftEdit> edits,DraftEdit next) {
        if (edits.size()>=5_000) throw ApiException.badRequest("REPORT_TOO_LARGE","해당 일보의 변경 건수를 줄여 주세요.");
        var all = new ArrayList<>(edits);
        all.add(next);
        var master=daily.context(grant,scope.day().toString(),scope.district().regionCode(),scope.district().districtCode());
        var original=new LinkedHashMap<>(records.baselines(scope.district(),scope.day()));
        if(!original.containsKey(next.target().personId())) {
            original.put(next.target().personId(),baseline(grant,scope,next.id(),master));
            records.saveBaselines(scope.district(),scope.day(),original,AuditStamp.current());
        }
        var stored=master.targets().stream().filter(t->t.personId().equals(next.target().personId())).findFirst().orElse(null);
        if(stored!=null && sameAsMaster(grant,scope,next.id(),stored,next.target(),all)) {
            all.removeIf(edit->edit.id()==next.id());
            records.saveDraft(scope.district(),scope.day(),all,AuditStamp.current());
            return stored;
        }
        records.saveDraft(scope.district(),scope.day(),all,AuditStamp.current());
        return next.target();
    }

    private DraftBaseline baseline(AccessGrant grant,ReportScope scope,long id,Context master) {
        var stored=master.targets().stream().filter(t->t.personId().equals(Long.toString(id))).findFirst().orElse(null);
        return stored==null || id<0 ? new DraftBaseline(false,"")
                : new DraftBaseline(true,fingerprint(readForm(grant,scope,stored,List.of(),true)));
    }

    private boolean sameAsMaster(AccessGrant grant,ReportScope scope,long id,Target stored,Target projected,List<DraftEdit> edits) {
        return id>0 && edits.stream().noneMatch(e->e.id()==id && e.action()==DraftAction.ASSIGN)
                && fingerprint(readForm(grant,scope,stored,List.of(),true)).equals(fingerprint(readForm(grant,scope,projected,edits,true)));
    }

    private static String fingerprint(Map<String,?> values) {
        var fields=new java.util.TreeMap<String,String>();
        for(var field:COMPARED_FIELDS) {
            String value=Objects.toString(values.get(field),"").strip();
            if(field.equals("phone"))value=value.replaceAll("\\D","");
            if(field.equals("foundTime") && value.matches("[0-9]{4}"))value=value.substring(0,2)+":"+value.substring(2);
            if((field.endsWith("Date") || field.equals("findDate")) && value.matches("[0-9]{8}"))
                value=value.substring(0,4)+"-"+value.substring(4,6)+"-"+value.substring(6);
            fields.put(field,value);
        }
        return "v1:"+org.apache.commons.codec.digest.DigestUtils.sha256Hex(createJson(fields));
    }
}
