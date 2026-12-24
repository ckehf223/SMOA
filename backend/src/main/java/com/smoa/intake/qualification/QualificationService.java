package com.smoa.intake.qualification;

import java.net.URI;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.account.UnitOfWork;
import com.smoa.audit.AuditStamp;
import com.smoa.callingsheet.ScopeSpec;
import com.smoa.callingsheet.PhoneMasker;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.crypto.ContactVault;
import com.smoa.dailyevangelism.DailyEvangelismService;
import com.smoa.dailyevangelism.DailyReportDraftService;
import com.smoa.intake.YeobeakApplicationService;
import com.smoa.intake.AgeAnswer;
import com.smoa.intake.persistence.QualificationMapper;
import com.smoa.intake.persistence.YeobeakIntakeMapper;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.ScopeType;
import com.smoa.program.ProgramAction;
import com.smoa.reference.ReferenceRepository;
import com.smoa.reference.MemberNames;
import com.smoa.intake.qualification.QualificationRules.*;

@Service @Profile({"local","prod"})
public class QualificationService {
    public static final String REVIEW_PROGRAM="applicationReview",CONFIG="APPLICATION_RULES_V1";
    private static final ZoneId KOREA=ZoneId.of("Asia/Seoul");
    private final QualificationMapper store;private final RecordsMapper locks;private final String library;
    private final ObjectMapper json;private final ContactVault vault;private final UnitOfWork tx;
    private final YeobeakApplicationService applications;private final ReferenceRepository reference;
    private final DailyEvangelismService daily;private final YeobeakIntakeMapper intake;
    private final DailyReportDraftService drafts;
    public QualificationService(QualificationMapper store,RecordsMapper locks,LibraryContext library,ObjectMapper json,
            ContactVault vault,UnitOfWork tx,YeobeakApplicationService applications,ReferenceRepository reference,
            DailyEvangelismService daily,YeobeakIntakeMapper intake,DailyReportDraftService drafts) {
        this.drafts=drafts;
        this.store=store;this.locks=locks;this.library=library.id();this.json=json;this.vault=vault;this.tx=tx;
        this.applications=applications;this.reference=reference;this.daily=daily;this.intake=intake;
    }
    public record Settings(QualificationRules rules,boolean writable,String engine) {}
    public record Assessment(boolean enabled,Result result) {}
    public record Event(String at,String actor,String action,String reason) {}
    public record PendingDistrict(String regionCode,String districtCode,String employeeId,String date) {}
    public record Stored(String status,Result automatic,Facts evidence,String finalDecision,List<Event> history,PendingDistrict pendingDistrict) {
        public Stored(String status,Result automatic,Facts evidence,String finalDecision,List<Event> history){this(status,automatic,evidence,finalDecision,history,null);}
    }
    public record Envelope(String status,String automaticDecision,String finalDecision,String revision,String detail,String regionCode,String districtCode) {
        public Envelope(String status,String automaticDecision,String finalDecision,String revision,String detail){this(status,automaticDecision,finalDecision,revision,detail,null,null);}
    }
    public record View(String status,String revision,Result automatic,Facts evidence,String finalDecision,List<Event> history,
            List<TravelProfile> travelProfiles,boolean writable,Result currentAssessment) {}
    public record EvaluateRequest(Facts facts,String revision,String reason) {}
    public record ReviewRequest(String action,String revision,String reason,String date,String regionCode,String districtCode,String employeeId) {}
    public record AssignmentOption(String regionCode,String districtCode,String name) {}
    public record EmployeeOption(String id,String name,String className) {}
    public record RecommendedAssignment(String regionCode,String districtCode,String employeeId,String reason) {}
    public record AssignmentOptions(List<AssignmentOption> districts,List<EmployeeOption> employees,
            RecommendedAssignment recommended,String recommendationMessage) {}
    public Settings settings(AccessGrant grant) {require(grant,"settings",ProgramAction.READ);return new Settings(rules(),writableSettings(grant),"RULES_NO_API");}
    public Settings saveSettings(AccessGrant grant,QualificationRules input) {
        if(!writableSettings(grant))throw ApiException.forbidden("QUALIFICATION_SETTINGS_DENIED","전체 구역 범위와 설정 편집 권한이 필요합니다.");
        validate(input);
        return tx.execute(()->{lockWrites();var before=rules();if(!before.revision().equals(input.revision()))throw stale();
            var next=new QualificationRules(input.enabled(),List.copyOf(input.ages()),input.maxTravelMinutes(),input.travelValidityDays(),
                List.copyOf(input.blockedStudentFields()),List.copyOf(input.blockedJobs()),List.copyOf(input.allowedStudentFields()),
                List.copyOf(input.allowedJobs()),List.copyOf(input.travelProfiles()),UUID.randomUUID().toString(),List.copyOf(input.fieldProfiles()));
            if(store.save(library,CONFIG,encode(next),AuditStamp.current())<1)throw unavailable();return new Settings(next,true,"RULES_NO_API");});
    }
    public QualificationRules rules() {
        String raw=store.read(library,CONFIG);if(raw==null)return QualificationRules.defaults();
        try{var value=decode(raw,QualificationRules.class);validate(value);return value;}catch(RuntimeException failure){throw unavailable();}
    }
    public void lockWrites(){locks.lockBusinessWrites(library,AuditStamp.current());}
    public Assessment assess(Facts facts,LocalDate day) {
        try{var r=rules();return new Assessment(r.enabled(),r.enabled()?QualificationEngine.evaluate(r,facts,day,LocalDate.now(KOREA)):
                new Result("REVIEW",QualificationEngine.koreanAge(facts.birthAnswer(),day),List.of(new Check("DISABLED","UNKNOWN","자동 판별 중지",
                    "참고 판별이 중지되어 결과를 표시하지 않습니다. 추천인 기준 배정에는 영향을 주지 않습니다.")),List.of(),r.revision(),day));}
        catch(ApiException failure){return new Assessment(true,new Result("REVIEW",null,List.of(new Check("CONFIG","UNKNOWN","설정 확인",
                "판별 설정을 확인할 수 없어 참고 결과 확인이 필요합니다. 추천인 기준 배정에는 영향을 주지 않습니다.")),List.of(),"unavailable",day));}
    }
    public void saveInitial(String id,Facts facts,Assessment assessment,boolean assigned) {
        saveInitial(id,facts,assessment,assigned,null);
    }
    public void saveManualInitial(String id,Facts facts,Assessment assessment){
        save(id,new Stored("ASSIGNED",assessment.result(),facts,null,
                List.of(event("MANUAL_ASSIGN","신청서 업무 반영 버튼으로 구역·인도자 지정")),null),AuditStamp.current());
    }
    public void saveInitial(String id,Facts facts,Assessment assessment,boolean assigned,PendingDistrict pending) {
        save(id,new Stored(assigned?"ASSIGNED":"PENDING",assessment.result(),facts,null,
                List.of(event(assigned?"AUTO_ASSIGN":"AUTO_EVALUATE",assigned?
                        "추천인 매칭에 따라 자동 배정 · 합자 판별은 참고용":"신청서 접수 · 참고 판별 결과 보관")),assigned?null:pending),AuditStamp.current());
    }
    public record DailyCheck(String code,String verdict,String detail) {}
    public record DailyOpinion(String decision,String automaticDecision,String finalDecision,LocalDate referenceDate,
                               Integer koreanAge,List<DailyCheck> checks) {}
    private static final Set<String> DAILY_CHECKS=Set.of("AGE","TRAVEL","TRAVEL_SOURCE","FIELD","CONFIG","DISABLED");

    /** 일보에는 판별 당시의 항목별 근거만 제공하고 신청 원문·검토 이력·설정은 보내지 않는다. */
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public DailyOpinion dailyOpinion(AccessGrant grant,String date,String region,String district,String personId) {
        String id=drafts.qualificationApplicationId(grant,date,region,district,personId);
        var envelope=envelope(store.read(library,key(id)));
        if(envelope==null)throw ApiException.notFound("저장된 합자 판별 정보가 없습니다.");
        var stored=open(id,envelope);
        var result=stored.automatic();
        String decision=stored.finalDecision()!=null?stored.finalDecision():result==null?null:result.decision();
        if(!Set.of("O","X","REVIEW").contains(Objects.toString(decision,"")))throw unavailable();
        var checks=result==null||result.checks()==null?List.<DailyCheck>of():result.checks().stream()
                .filter(c->c!=null && c.code()!=null && DAILY_CHECKS.contains(c.code()))
                .map(c->new DailyCheck(c.code(),c.verdict(),PhoneMasker.maskForDisplay(c.detail()))).toList();
        return new DailyOpinion(decision,result==null?null:result.decision(),stored.finalDecision(),
                result==null?null:result.referenceDate(),result==null?null:result.koreanAge(),checks);
    }

    public View view(AccessGrant grant,String program,String id) {
        var data=applications.detail(grant,program,id);var envelope=envelope(store.read(library,key(id)));
        Stored current=envelope==null?new Stored(data.summary().findingCancelled()?"LEGACY_CANCELLED":data.summary().assigned()?"LEGACY_ASSIGNED":"UNASSESSED",null,original(data),null,List.of()):open(id,envelope);
        if(store.read(library,"YRS1_"+id)!=null)current=new Stored("RESUBMITTED",current.automatic(),current.evidence(),current.finalDecision(),current.history());
        else if("HELD".equals(data.summary().qualificationStatus()))current=new Stored("HELD",current.automatic(),current.evidence(),current.finalDecision(),current.history());
        return view(current,envelope==null?"none":envelope.revision(),grant,
                LocalDate.ofInstant(Instant.parse(data.summary().submittedAt()),KOREA));
    }
    public View evaluate(AccessGrant grant,String id,EvaluateRequest request) {
        require(grant,REVIEW_PROGRAM,ProgramAction.WRITE);validateFacts(request.facts());reason(request.reason());
        return tx.execute(()->{lockWrites();var data=applications.detail(grant,REVIEW_PROGRAM,id);var entry=locked(id,request.revision());
            requireNotResubmitted(id);
            Stored before=entry==null?new Stored("PENDING",null,original(data),null,List.of()):open(id,entry);
            if(data.summary().assigned()||data.summary().findingCancelled()||Set.of("ASSIGNED","LEGACY_ASSIGNED","CANCELLED").contains(before.status()))
                throw ApiException.conflict("APPLICATION_NOT_PENDING","배정되었거나 취소된 신청서는 재판별할 수 없습니다.");
            var result=assess(request.facts(),LocalDate.ofInstant(Instant.parse(data.summary().submittedAt()),KOREA));
            var next=new Stored("PENDING",result.result(),request.facts(),null,history(before,"EVALUATE",request.reason()),before.pendingDistrict());
            String version=save(id,next,AuditStamp.current());return view(next,version,grant);});
    }
    public View review(AccessGrant grant,String id,ReviewRequest request) {
        require(grant,REVIEW_PROGRAM,ProgramAction.WRITE);String why=reason(request.reason());
        if(!Set.of("ASSIGN","CANCEL","RESTORE","HOLD").contains(Objects.toString(request.action(),"")))throw invalid();
        return tx.execute(()->{lockWrites();var data=applications.detail(grant,REVIEW_PROGRAM,id);var entry=locked(id,request.revision());
            requireNotResubmitted(id);
            Stored before=entry==null?new Stored("PENDING",null,original(data),null,List.of()):open(id,entry);
            if(data.summary().assigned()||(data.summary().findingCancelled()&&entry==null)||Set.of("ASSIGNED","LEGACY_ASSIGNED").contains(before.status()))
                throw ApiException.conflict("APPLICATION_ALREADY_ASSIGNED","이미 배정된 신청서는 이 화면에서 변경할 수 없습니다.");
            if(request.action().equals("RESTORE")) {
                if(!before.status().equals("CANCELLED"))throw stale();
                var assessment=assess(before.evidence(),LocalDate.ofInstant(Instant.parse(data.summary().submittedAt()),KOREA));
                var next=new Stored("PENDING",assessment.result(),before.evidence(),null,history(before,"RESTORE",why),before.pendingDistrict());
                return view(next,save(id,next,AuditStamp.current()),grant);
            }
            if(before.status().equals("CANCELLED"))throw ApiException.conflict("APPLICATION_CANCELLED","취소된 신청서는 먼저 검토 상태로 복원해 주세요.");
            var pending=store.lockPending(id);if(pending==null)throw ApiException.conflict("APPLICATION_NOT_PENDING","미배정 신청서 상태가 변경되었습니다.");
            if(request.action().equals("HOLD")) {
                var pair=allowed(grant,request.regionCode(),request.districtCode());
                LocalDate placed=day(request.date());
                var next=new Stored("PENDING",before.automatic(),before.evidence(),null,history(before,"HOLD",why),
                        new PendingDistrict(pair.regionCode(),pair.districtCode(),null,placed.toString()));
                return view(next,save(id,next,AuditStamp.current()),grant);
            }
            if(request.action().equals("ASSIGN"))assign(grant,id,request,pending,before.evidence(),
                    LocalDate.ofInstant(Instant.parse(data.summary().submittedAt()),KOREA));
            var next=new Stored(request.action().equals("ASSIGN")?"ASSIGNED":"CANCELLED",before.automatic(),before.evidence(),
                    request.action().equals("ASSIGN")?"O":"X",history(before,request.action(),why),request.action().equals("ASSIGN")?null:before.pendingDistrict());
            var result=view(next,save(id,next,AuditStamp.current()),grant);
            if(request.action().equals("ASSIGN")) daily.refreshConfirmed(grant,
                    new DistrictKey(request.regionCode(),request.districtCode()),day(request.date()));
            return result;
        });
    }
    public AssignmentOptions options(AccessGrant grant,String region,String district,String rawDate) {
        return options(grant,region,district,rawDate,null);
    }
    public AssignmentOptions options(AccessGrant grant,String region,String district,String rawDate,String applicationId) {
        require(grant,REVIEW_PROGRAM,ProgramAction.WRITE);var visible=ScopeSpec.of(grant,reference);
        var choices=reference.districts().stream().filter(d->visible.covers(d.key().regionCode(),d.key().districtCode()))
                .map(d->new AssignmentOption(d.key().regionCode(),d.key().districtCode(),d.name())).toList();
        if(region==null&&district==null&&applicationId==null)return new AssignmentOptions(choices,List.of(),null,null);
        LocalDate day=rawDate==null?LocalDate.now(KOREA):day(rawDate);
        var application=applicationId==null?null:applications.detail(grant,REVIEW_PROGRAM,applicationId);
        var roster=intake.members(day.format(DateTimeFormatter.BASIC_ISO_DATE));
        RecommendedAssignment recommended=null;String message=null;
        if(applicationId!=null) {
            // Resolving a default is a read, with the same application and district scope as review.
            var matches=MemberNames.matching(roster,application.referral(),m->Objects.toString(m.get("name"),""));
            if(matches.isEmpty())message="추천인을 선택한 일자의 명부에서 확인할 수 없어 직접 선택해 주세요.";
            else if(matches.size()!=1)message="추천인 이름이 여러 명과 일치하여 구역과 인도자를 직접 선택해 주세요.";
            else {
                var member=matches.getFirst();String r=Objects.toString(member.get("regionCode"),""),d=Objects.toString(member.get("districtCode"),"");
                if(!"Y".equals(member.get("assignable"))||!DistrictKey.valid(r,d)||!(member.get("memberId") instanceof Number memberId)||memberId.longValue()<1)
                    message="추천인이 선택한 일자의 배정 가능 명부에 없어 직접 선택해 주세요.";
                else if(!visible.covers(r,d))message="추천인의 구역이 배정 권한 범위에 없어 허용 구역에서 직접 선택해 주세요.";
                else {recommended=new RecommendedAssignment(r,d,Objects.toString(member.get("memberId")),"신청서 추천인과 선택 일자의 명부가 한 명으로 일치합니다.");message="추천인의 구역·인도자를 기본 선택합니다. 필요하면 변경할 수 있습니다.";}
            }
        }
        DistrictKey pair=region==null&&district==null?(recommended==null?null:new DistrictKey(recommended.regionCode(),recommended.districtCode())):allowed(grant,region,district);
        if(pair==null)return new AssignmentOptions(choices,List.of(),recommended,message);
        var employees=roster.stream()
                .filter(m->"Y".equals(m.get("assignable"))&&pair.regionCode().equals(m.get("regionCode"))&&pair.districtCode().equals(m.get("districtCode")))
                .map(m->new EmployeeOption(Objects.toString(m.get("memberId")),Objects.toString(m.get("name"),""),Objects.toString(m.get("className"),""))).toList();
        return new AssignmentOptions(choices,employees,recommended,message);
    }
    private void assign(AccessGrant grant,String id,ReviewRequest input,Map<String,Object> pending,Facts evidence,LocalDate submittedDay) {
        var pair=allowed(grant,input.regionCode(),input.districtCode());LocalDate day=day(input.date());
        var employee=intake.members(day.format(DateTimeFormatter.BASIC_ISO_DATE)).stream()
                .filter(m->Objects.toString(m.get("memberId"),"").equals(input.employeeId())&&"Y".equals(m.get("assignable"))
                    &&pair.regionCode().equals(m.get("regionCode"))&&pair.districtCode().equals(m.get("districtCode"))).findFirst()
                .orElseThrow(()->ApiException.badRequest("INVALID_INTRODUCER","선택한 일자의 구역 명부에서 인도자를 선택해 주세요."));
        if(!daily.lockUnconfirmedDay(grant,pair,day))throw ApiException.conflict("REPORT_CONFIRMED","선택한 일자의 전도일보가 확정되어 배정할 수 없습니다.");
        var values=new HashMap<String,Object>(pending);values.put("id",id);values.put("date",day.format(DateTimeFormatter.BASIC_ISO_DATE));
        values.put("regionCode",pair.regionCode());values.put("districtCode",pair.districtCode());values.put("employeeId",employee.get("memberId"));
        values.put("employeeName",employee.get("name"));for(String k:List.of("regionName","districtName","className"))values.put(k,employee.get(k));
        Integer age=AgeAnswer.parse(evidence==null?null:evidence.birthAnswer(),submittedDay).koreanAge();
        values.put("age",age==null?null:age.toString());
        values.put("stamp",AuditStamp.current());
        if(store.assignPerson(values)!=1||store.assignSheet(values)!=1||store.insertFinding(values)!=1)throw stale();
    }
    private DistrictKey allowed(AccessGrant grant,String region,String district) {
        if(!DistrictKey.valid(region,district))throw invalid();var key=new DistrictKey(region,district);
        if(!ScopeSpec.of(grant,reference).covers(region,district))throw ApiException.forbidden("OUT_OF_SCOPE","배정 권한이 있는 구역을 선택해 주세요.");return key;
    }
    private View view(Stored stored,String revision,AccessGrant grant) {
        return view(stored,revision,grant,stored.automatic()!=null?stored.automatic().referenceDate():LocalDate.now(KOREA));
    }
    private View view(Stored stored,String revision,AccessGrant grant,LocalDate referenceDay) {
        Result preview=Set.of("PENDING","UNASSESSED").contains(stored.status())?assess(stored.evidence(),referenceDay).result():null;
        List<TravelProfile> profiles;
        try{profiles=rules().travelProfiles();}catch(ApiException unavailable){profiles=List.of();}
        return new View(stored.status(),revision,stored.automatic(),stored.evidence(),stored.finalDecision(),stored.history(),
                profiles,grant.canAll(REVIEW_PROGRAM,ProgramAction.ACCESS,ProgramAction.READ,ProgramAction.WRITE),preview);
    }
    private static Facts original(YeobeakApplicationService.Detail data) {
        return new Facts(data.originalBirthDate(),data.occupation(),data.field(),data.availability(),data.residence(),Map.of(),null);
    }
    private Envelope locked(String id,String revision) {
        var e=envelope(store.lock(library,key(id)));if(!Objects.equals(e==null?"none":e.revision(),revision))throw stale();return e;
    }
    private void requireNotResubmitted(String id){if(store.read(library,"YRS1_"+id)!=null)throw ApiException.conflict("APPLICATION_RESUBMITTED","재상신한 신청서는 기존 원본을 배정하거나 변경할 수 없습니다. 새 대상자를 확인해 주세요.");}
    private Envelope envelope(String raw){return raw==null?null:decode(raw,Envelope.class);}
    private Stored open(String id,Envelope envelope) {
        try{return decode(vault.openText(envelope.detail(),aad(id)),Stored.class);}catch(RuntimeException e){throw unavailable();}
    }
    private String save(String id,Stored value,AuditStamp stamp) {
        String version=UUID.randomUUID().toString();String encrypted=vault.sealText(encode(value),aad(id));
        if(store.save(library,key(id),encode(new Envelope(value.status(),value.automatic()==null?null:value.automatic().decision(),
                value.finalDecision(),version,encrypted,value.pendingDistrict()==null?null:value.pendingDistrict().regionCode(),
                value.pendingDistrict()==null?null:value.pendingDistrict().districtCode())),stamp)<1)throw unavailable();return version;
    }
    private static String key(String id){try{if(!UUID.fromString(id).toString().equals(id))throw invalid();return "QAPP_"+id;}catch(IllegalArgumentException e){throw invalid();}}
    private static String aad(String id){return "SMOA:v1:APPLICATION_QUALIFICATION:"+id;}
    private String encode(Object value){try{return json.writeValueAsString(value);}catch(Exception e){throw unavailable();}}
    private <T>T decode(String raw,Class<T> type){try{return json.readValue(raw,type);}catch(Exception e){throw unavailable();}}
    private static List<Event> history(Stored before,String action,String reason){var result=new ArrayList<>(before.history());result.add(event(action,reason));return List.copyOf(result);}
    private static Event event(String action,String reason){return new Event(Instant.now().toString(),AuditStamp.current().userId(),action,reason);}
    private static LocalDate day(String raw){try{var d=LocalDate.parse(raw);if(d.isAfter(LocalDate.now(KOREA))||d.getYear()<2000)throw invalid();return d;}catch(RuntimeException e){throw invalid();}}
    private static boolean writableSettings(AccessGrant grant){return grant.scopeFor("settings",ProgramAction.WRITE).type()==ScopeType.ALL&&grant.canAll("settings",ProgramAction.ACCESS,ProgramAction.READ,ProgramAction.WRITE);}
    private static void require(AccessGrant grant,String program,ProgramAction action){if(!grant.canAll(program,ProgramAction.ACCESS,ProgramAction.READ,action))throw ApiException.forbidden("QUALIFICATION_DENIED","신청서 검토 권한을 확인해 주세요.");}
    private static String reason(String value){if(value==null||value.isBlank()||value.length()>1000)throw ApiException.badRequest("REVIEW_REASON_REQUIRED","검토 사유를 1~1000자로 입력해 주세요.");return value.strip();}
    private static void validateFacts(Facts f){if(f==null)throw invalid();for(String s:List.of(Objects.toString(f.birthAnswer(),""),Objects.toString(f.occupation(),""),Objects.toString(f.field(),""),Objects.toString(f.availability(),""),Objects.toString(f.residence(),"")))if(s.length()>1000)throw invalid();if(f.slots()!=null&&(f.slots().size()>6||!QualificationRules.SLOTS.containsAll(f.slots().keySet())))throw invalid();}
    private static void validate(QualificationRules r) {
        if(r==null||r.revision()==null||r.ages()==null||r.ages().isEmpty()||r.ages().size()>20||r.maxTravelMinutes()<1||r.maxTravelMinutes()>180||r.travelValidityDays()<1||r.travelValidityDays()>365)throw invalid();
        var years=new HashSet<Integer>();for(var age:r.ages())if(age==null||age.year()<2000||age.year()>2200||age.minimum()<0||age.maximum()>120||age.minimum()>age.maximum()||!years.add(age.year()))throw invalid();
        for(var words:Arrays.asList(r.blockedStudentFields(),r.blockedJobs(),r.allowedStudentFields(),r.allowedJobs())) {
            if(words==null||words.size()>200)throw invalid();for(String word:words)if(word==null||word.isBlank()||word.length()>60)throw invalid();
        }
        if(r.fieldProfiles()==null||r.fieldProfiles().size()>1000)throw invalid();var fieldIds=new HashSet<String>();
        for(var p:r.fieldProfiles()){
            if(p==null||p.id()==null||p.id().isBlank()||p.id().length()>60||!fieldIds.add(p.id())
                ||!Set.of("ANY","STUDENT","WORKER").contains(Objects.toString(p.kind(),""))
                ||!Set.of("MORNING","EVENING","FLEXIBLE","DIFFICULT","REVIEW","EXCLUDE").contains(Objects.toString(p.tendency(),""))
                ||p.label()==null||p.label().isBlank()||p.label().length()>120||p.priority()<0||p.priority()>1000
                ||p.reason()==null||p.reason().isBlank()||p.reason().length()>1000||p.aliases()==null||p.aliases().isEmpty()||p.aliases().size()>50
                ||p.sourceUrls()==null||p.sourceUrls().size()>10)throw invalid();
            for(String alias:p.aliases())if(alias==null||QualificationEngine.normalize(alias).length()<2||alias.length()>120)throw invalid();
            for(String source:p.sourceUrls())try{var u=URI.create(source);if(!"https".equals(u.getScheme())||u.getHost()==null||u.getRawUserInfo()!=null)throw invalid();}catch(RuntimeException e){throw invalid();}
        }
        if(r.travelProfiles()==null||r.travelProfiles().size()>2000)throw invalid();var ids=new HashSet<String>();
        for(var profile:r.travelProfiles()) {
            if(profile==null||profile.id()==null||profile.id().isBlank()||profile.id().length()>60||!ids.add(profile.id())||profile.label()==null||profile.label().isBlank()||profile.label().length()>120
                ||profile.aliases()==null||profile.aliases().isEmpty()||profile.aliases().size()>50||profile.samples()==null||(!profile.approved()&&profile.samples().isEmpty())||(profile.approved()&&!profile.samples().isEmpty())||profile.samples().size()>90||profile.checkedAt()==null||profile.checkedAt().isAfter(LocalDate.now(KOREA)))throw invalid();
            for(String alias:profile.aliases())if(alias==null||QualificationEngine.normalize(alias).length()<2||alias.length()>120)throw invalid();
            for(var sample:profile.samples())if(sample==null||sample.slot()==null||!QualificationRules.SLOTS.contains(sample.slot())||sample.minutes()<1||sample.minutes()>(profile.estimated()?1440:240))throw invalid();
            if(profile.basis()!=null){var b=profile.basis();if(!(profile.estimated()&&profile.id().startsWith("baseline-")||profile.approved()&&profile.id().startsWith("approved-"))||b.version()==null||b.version().isBlank()||b.version().length()>60||b.locality()==null||b.locality().length()>200||b.station()==null||b.station().length()>120||b.path()==null||b.path().length()>10000||b.notes()==null||b.notes().length()>1000||b.lowerMinutes()<0||b.upperMinutes()<b.lowerMinutes()||b.upperMinutes()>1440||!("STATION".equals(b.scope())||"DONG".equals(b.scope())||"AREA".equals(b.scope())))throw invalid();}
            if(profile.approved()){if(!"".equals(profile.sourceUrl())||profile.basis().lowerMinutes()!=0||profile.basis().upperMinutes()!=0)throw invalid();continue;}
            try{var u=URI.create(profile.sourceUrl());String h=Objects.toString(u.getHost(),"").toLowerCase(Locale.ROOT);if(!"https".equals(u.getScheme())||u.getRawUserInfo()!=null||!(h.equals("naver.me")||h.equals("naver.com")||h.endsWith(".naver.com")||h.equals("kakao.com")||h.endsWith(".kakao.com")||(profile.estimated()&&h.equals("data.seoul.go.kr"))))throw invalid();}catch(RuntimeException e){throw invalid();}
        }
    }
    private static ApiException invalid(){return ApiException.badRequest("INVALID_QUALIFICATION","판별 기준과 입력 값을 확인해 주세요.");}
    private static ApiException stale(){return ApiException.conflict("QUALIFICATION_CHANGED","신청서 또는 판별 기준이 변경되었습니다. 다시 조회해 주세요.");}
    private static ApiException unavailable(){return new ApiException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE,"QUALIFICATION_UNAVAILABLE","보관된 판별 정보를 확인할 수 없습니다.");}
}
