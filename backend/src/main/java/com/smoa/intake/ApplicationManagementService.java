package com.smoa.intake;

import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.smoa.access.AccessGrant;
import com.smoa.account.UnitOfWork;
import com.smoa.audit.AuditStamp;
import com.smoa.callingsheet.PhoneMasker;
import com.smoa.callingsheet.CallingSheetService;
import com.smoa.dailyevangelism.PersonDeletionService;
import com.smoa.callingsheet.ScopeSpec;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.crypto.ContactVault;
import com.smoa.dailyevangelism.DailyEvangelismService;
import com.smoa.intake.persistence.*;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.permission.DistrictKey;
import com.smoa.program.ProgramAction;
import com.smoa.reference.ReferenceRepository;

/** Draft receipts have no target, calling sheet or daily finding until explicitly published. */
@Service @Profile({"local","prod"})
public class ApplicationManagementService {
    private static final ZoneId KOREA=ZoneId.of("Asia/Seoul");
    private final ApplicationManagementMapper store;
    private final YeobeakApplicationService applications;
    private final YeobeakIntakeService intake;
    private final YeobeakIntakeMapper roster;
    private final ReferenceRepository reference;
    private final RecordsMapper locks;
    private final DailyEvangelismService daily;
    private final ContactVault vault;
    private final ObjectMapper json;
    private final UnitOfWork tx;
    private final String library;
    private final CallingSheetService sheets;
    private final PersonDeletionService people;

    public ApplicationManagementService(ApplicationManagementMapper store,YeobeakApplicationService applications,
            YeobeakIntakeService intake,YeobeakIntakeMapper roster,ReferenceRepository reference,RecordsMapper locks,
            DailyEvangelismService daily,ContactVault vault,ObjectMapper json,UnitOfWork tx,LibraryContext library,CallingSheetService sheets,PersonDeletionService people){
        this.sheets=sheets;this.people=people;
        this.store=store;this.applications=applications;this.intake=intake;this.roster=roster;this.reference=reference;
        this.locks=locks;this.daily=daily;this.vault=vault;this.json=json;this.tx=tx;this.library=library.id();
    }
    public record Create(String applicationId,Instant submittedAt,YeobeakIntakeRequest.Answers answers,boolean consented,
            String consentVersion,Instant consentedAt,String regionCode,String districtCode){
        @Override public String toString(){return "Create[redacted]";}
    }
    public enum Destination { CALLING, DAILY, ALL }
    public record Publish(String revision,String date,String regionCode,String districtCode,String employeeId,String destination){}
    public record Delete(String revision){}
    public record State(String applicationId,String revision,boolean manual,boolean applied,boolean canApply,String personId,String destination,Repair repair){}
    public record Repair(String calling,String daily,String blocked){}
    public record District(String regionCode,String districtCode,String name){}
    public record Employee(String id,String name,String className){}
    public record Options(List<District> districts,List<Employee> employees,boolean unassignedAllowed,String consentVersion){}

    public Options options(AccessGrant grant,String program,String rawDate,String region,String district){
        requireEntry(grant,program);var scope=ScopeSpec.of(grant.forProgram(program,ProgramAction.WRITE),reference);
        var choices=reference.districts().stream().filter(d->scope.covers(d.key().regionCode(),d.key().districtCode()))
                .map(d->new District(d.key().regionCode(),d.key().districtCode(),d.name())).toList();
        List<Employee> employees=List.of();
        if(region!=null||district!=null){
            allowed(scope,region,district,false);LocalDate day=day(rawDate);
            employees=roster.members(day.format(DateTimeFormatter.BASIC_ISO_DATE)).stream()
                    .filter(m->assignable(m,region,district)).map(m->new Employee(text(m,"memberId"),text(m,"name"),text(m,"className"))).toList();
        }
        return new Options(choices,employees,scope.unassigned(),store.consentVersion());
    }
    public State create(AccessGrant grant,String program,Create input){
        requireEntry(grant,program);if(input==null)throw invalid();String id=uuid(input.applicationId());
        var scope=ScopeSpec.of(grant.forProgram(program,ProgramAction.WRITE),reference);allowed(scope,input.regionCode(),input.districtCode(),true);
        if(input.submittedAt()==null||input.submittedAt().isAfter(Instant.now().plusSeconds(60)))throw invalid();
        if(input.consented()&&(input.consentedAt()==null||input.consentedAt().isAfter(input.submittedAt())))throw invalid();
        var request=new YeobeakIntakeRequest(id,input.submittedAt(),new YeobeakIntakeRequest.Consent(input.consentVersion(),
                input.consented()?input.consentedAt():input.submittedAt()),input.answers());
        YeobeakIntakeService.validate(request);
        String fingerprint=digest(encode(input));
        return tx.execute(()->{
            lock();if(store.read(library,"YAD1_"+id)!=null)throw deleted();
            var prior=manual(id);if(prior!=null){
                if(!fingerprint.equals(text(prior,"fingerprint")))throw stale();
                applications.detail(grant,program,id);return managed(grant,program,id,prior);
            }
            if(store.archivedPerson(id)!=null)throw stale();
            var answers=input.answers();var original=json.valueToTree(answers);
            ((com.fasterxml.jackson.databind.node.ObjectNode)original).remove("phone");
            ((com.fasterxml.jackson.databind.node.ObjectNode)original).set("source",json.valueToTree(ApplicationSource.MANUAL));
            var row=new LinkedHashMap<String,Object>();
            row.put("applicationId",id);row.put("revision",UUID.randomUUID().toString());row.put("state","DRAFT");row.put("fingerprint",fingerprint);
            row.put("submittedAt",timestamp(input.submittedAt()));row.put("name",PhoneMasker.maskForDisplay(answers.name()));
            row.put("gender","남".equals(answers.gender())?"MM":"FM");row.put("birthDate",YeobeakAge.parse(answers.birthDate(),input.submittedAt()).birthDate());
            row.put("location",answers.location());String digits=answers.phone().replaceAll("\\D","");
            row.put("phoneLast4",digits.length()>=7&&digits.length()<=15?digits.substring(digits.length()-4):null);
            row.put("regionCode",input.regionCode());row.put("districtCode",input.districtCode());row.put("consented",input.consented());
            row.put("consentVersion",input.consentVersion());row.put("consentedAt",input.consented()?timestamp(input.consentedAt()):null);
            row.put("phoneEnvelope",vault.sealText(answers.phone(),YeobeakIntakeService.aad(id,"PHONE_ENC")));
            row.put("applicationDetail",vault.sealText(encode(original),YeobeakIntakeService.aad(id,"APPLICATION_DETAIL_ENC")));
            save("YAM1_"+id,row);return state(id,row);
        });
    }
    public State state(AccessGrant grant,String program,String rawId){
        require(grant,program);String id=uuid(rawId);applications.detail(grant,program,id);
        return managed(grant,program,id,manual(id));
    }
    public State publish(AccessGrant grant,String program,String rawId,Publish input){
        requireEntry(grant,program);String id=uuid(rawId);if(input==null||input.destination()==null)throw invalid();
        Destination destination;
        try{destination=Destination.valueOf(input.destination());}catch(IllegalArgumentException error){throw invalid();}
        String fingerprint=digest(encode(input));
        return tx.execute(()->{
            lock();
            var detail=applications.detail(grant,program,id);
            var row=manual(id);
            if(row==null||"APPLIED".equals(text(row,"state"))){
                if(row!=null&&fingerprint.equals(text(row,"publishFingerprint")))return managed(grant,program,id,row);
                var business=store.business(library,id);
                var current=existing(id,row,business);
                if(!current.revision().equals(input.revision()))throw stale();
                if(!current.canApply())throw ApiException.conflict("APPLICATION_BLOCKED",current.repair().blocked());
                boolean calling=destination!=Destination.DAILY;
                boolean dailyRequested=destination!=Destination.CALLING;
                var plan=current.repair();
                if(!dailyRequested&&"TRASHED".equals(plan.daily()))
                    throw ApiException.conflict("PERSON_DELETED","대상자 삭제로 연결된 시트도 숨겨져 있습니다. 전체 배정을 선택해 주세요.");
                if(dailyRequested&&"TRASHED".equals(plan.daily())){
                    var version=people.preview(grant,current.personId()).revision();
                    people.change(grant,current.personId(),new PersonDeletionService.Request(version,"신청서 업무배정에서 삭제한 대상자 복구"),true);
                }
                if(calling&&"TRASHED".equals(plan.calling())){
                    sheets.undelete(grant,((Number)business.get("sheetId")).longValue(),((Number)business.get("sheetVersion")).longValue());
                }
                if(calling&&"MISSING".equals(plan.calling())){
                    var values=new HashMap<String,Object>();
                    values.put("id",id);values.put("personId",current.personId());values.put("stamp",AuditStamp.current());
                    values.put("referral",detail.referral());values.put("topic",detail.directing());values.put("notes",detail.notes());
                    values.put("last4",detail.summary().phoneLast4());
                    if(store.addSheet(values)!=1)throw stale();
                    if(row!=null){
                        row.put("destination","ALL");row.put("revision",UUID.randomUUID().toString());row.put("publishFingerprint",fingerprint);
                        save("YAM1_"+id,row);
                    }
                }
                if(dailyRequested&&"MISSING".equals(plan.daily())) {
                    return register(grant,id,row,input,Destination.DAILY,fingerprint,true);
                }
                return managed(grant,program,id,row);
            }
            if(!"DRAFT".equals(text(row,"state"))||!Objects.equals(input.revision(),text(row,"revision")))throw stale();
            return register(grant,id,row,input,destination,fingerprint,false);
        });
    }

    private State register(AccessGrant grant,String id,Map<String,Object> row,Publish input,Destination destination,
            String fingerprint,boolean attach){
            boolean withDaily=destination!=Destination.CALLING;
            LocalDate date=day(input.date());
            var scope=ScopeSpec.of(grant.forProgram("yeobeakApplications",ProgramAction.WRITE),reference);
            allowed(scope,input.regionCode(),input.districtCode(),false);
            if(!Boolean.TRUE.equals(row.get("consented")))throw ApiException.conflict("APPLICATION_CONSENT_REQUIRED","동의가 확인된 신청서만 업무에 반영할 수 있습니다.");
            LocalDate submittedDay=LocalDate.ofInstant(Instant.parse(text(row,"submittedAt")),KOREA);if(date.isBefore(submittedDay))throw invalid();
            var employee=roster.members(date.format(DateTimeFormatter.BASIC_ISO_DATE)).stream()
                    .filter(m->assignable(m,input.regionCode(),input.districtCode())&&Objects.equals(input.employeeId(),text(m,"memberId")))
                    .findFirst().orElseThrow(()->ApiException.badRequest("INVALID_INTRODUCER","선택한 일자의 구역 명부에서 인도자를 선택해 주세요."));
            var pair=new DistrictKey(input.regionCode(),input.districtCode());
            if(withDaily&&!daily.lockUnconfirmedDay(grant,pair,date))throw ApiException.conflict("REPORT_CONFIRMED","선택한 일자의 전도일보가 확정되어 반영할 수 없습니다.");
            try{
                var original=(com.fasterxml.jackson.databind.node.ObjectNode)json.readTree(vault.openText(text(row,"applicationDetail"),YeobeakIntakeService.aad(id,"APPLICATION_DETAIL_ENC")));
                original.put("phone",vault.openText(text(row,"phoneEnvelope"),YeobeakIntakeService.aad(id,"PHONE_ENC")));
                var answers=json.readerFor(YeobeakIntakeRequest.Answers.class).without(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).<YeobeakIntakeRequest.Answers>readValue(original);
                var request=new YeobeakIntakeRequest(id,Instant.parse(text(row,"submittedAt")),new YeobeakIntakeRequest.Consent(text(row,"consentVersion"),Instant.parse(text(row,"consentedAt"))),answers);
                var accepted=attach?intake.attachDaily(request,AuditStamp.current().ip(),employee,date)
                        :intake.publishManual(request,AuditStamp.current().ip(),employee,date,destination);
                if(!accepted.created())throw alreadyApplied();
            }catch(java.io.IOException error){throw unavailable();}
            String person=withDaily?store.archivedPerson(id):null;
            if(withDaily&&person==null)throw unavailable();
            // Only a receipt with a person can live in YEOBEAK_APPLICATION. Keep the sealed
            // original and consent on the existing receipt for a stand-alone sheet.
            var applied=new LinkedHashMap<String,Object>();
            if(!withDaily)applied.putAll(row);
            else for(String key:List.of("applicationId","fingerprint","submittedAt","phoneLast4"))applied.put(key,row.get(key));
            applied.put("regionCode",pair.regionCode());applied.put("districtCode",pair.districtCode());
            applied.put("state","APPLIED");applied.put("destination",attach?"ALL":destination.name());
            applied.put("revision",UUID.randomUUID().toString());applied.put("personId",person);applied.put("publishFingerprint",fingerprint);
            save("YAM1_"+id,applied);
            if(withDaily)daily.refreshConfirmed(grant,pair,date);
            return managed(grant,"yeobeakApplications",id,applied);
    }
    public void delete(AccessGrant grant,String program,String rawId,Delete input){
        require(grant,program);String id=uuid(rawId);if(input==null)throw invalid();
        tx.execute(()->{
            lock();if(store.read(library,"YAD1_"+id)!=null)return null;
            applications.detail(grant,program,id);var row=manual(id);var current=managed(grant,program,id,row);
            if(!Objects.equals(input.revision(),current.revision()))throw stale();
            save("YAD1_"+id,Map.of("deletedAt",Instant.now().toString(),"actor",AuditStamp.current().userId()));
            if(row!=null)save("YAM1_"+id,Map.of("applicationId",id,"state","DELETED","revision",UUID.randomUUID().toString()));
            return null;
        });
    }
    private State managed(AccessGrant grant,String program,String id,Map<String,Object> row){
        if(grant.superAdmin()&&"yeobeakApplications".equals(program)&&(row==null||"APPLIED".equals(text(row,"state"))))
            return existing(id,row,store.business(library,id));
        var base=state(id,row);
        if(!grant.superAdmin()||!"yeobeakApplications".equals(program))
            return new State(id,base.revision(),base.manual(),base.applied(),false,base.personId(),base.destination(),null);
        return base;
    }

    private State existing(String id,Map<String,Object> row,Map<String,Object> data){
        if(data==null||data.get("cycleId")==null)throw stale();
        boolean standalone=row!=null&&"CALLING".equals(text(row,"destination"));
        boolean sheet=data.get("sheetId")!=null;
        String person=text(data,"personId");
        String blocked=null;
        if(!(standalone?Boolean.TRUE.equals(row.get("consented")):"Y".equals(text(data,"consentInd"))))
            blocked="개인정보 동의를 확인할 수 없습니다.";
        else if("APPROVED".equals(text(data,"sheetDeletion")) || (!standalone&&person==null)
                || List.of("CANCELLED","PENDING","HELD").contains(Objects.toString(data.get("qualification"),""))
                || List.of("HELD","DELETED","RESUBMITTED").contains(Objects.toString(data.get("holdState"),""))
                || "NEW".equals(text(data,"stage")))
            blocked="검토·보류·신규 취소 건은 기존 검토 또는 재상신 절차를 이용해 주세요.";
        else if(data.get("failDate")!=null)blocked="탈락한 대상자는 같은 ID로 다시 배정할 수 없습니다.";
        else if((standalone&&(!sheet||person!=null||data.get("targetId")!=null))
                ||(sheet&&!Objects.equals(person,text(data,"sheetPerson")))||(!sheet&&!id.equals(text(data,"cycleId"))))
            blocked="신청서와 업무 자료의 연결을 확인해 주세요.";
        var plan=new Repair(!sheet?"MISSING":"TRASHED".equals(text(data,"sheetDeletion"))?"TRASHED":"ACTIVE",
                person==null?"MISSING":"DELETED".equals(text(data,"personDeletion"))?"TRASHED":"ACTIVE",blocked);
        String version=digest(encode(new TreeMap<>(data))+(row==null?id:text(row,"revision")));
        return new State(id,version,row!=null,true,blocked==null,person,row==null?null:text(row,"destination"),plan);
    }

    private State state(String id,Map<String,Object> row){
        boolean manual=row!=null,applied=!manual||"APPLIED".equals(text(row,"state"));
        return new State(id,manual?text(row,"revision"):"archive:"+id,manual,applied,manual&&"DRAFT".equals(text(row,"state"))&&Boolean.TRUE.equals(row.get("consented")),manual?text(row,"personId"):store.archivedPerson(id),
                manual&&applied?Objects.toString(row.get("destination"),"ALL"):null,null);
    }
    private Map<String,Object> manual(String id){String raw=store.read(library,"YAM1_"+id);try{return raw==null?null:json.readValue(raw,new com.fasterxml.jackson.core.type.TypeReference<LinkedHashMap<String,Object>>(){});}catch(java.io.IOException e){throw unavailable();}}
    private void save(String code,Object row){if(store.save(library,code,encode(row),AuditStamp.current())<1)throw unavailable();}
    private String encode(Object value){try{return json.writeValueAsString(value);}catch(java.io.IOException e){throw unavailable();}}
    private void lock(){locks.lockBusinessWrites(library,AuditStamp.current());}
    private static String text(Map<String,Object> row,String key){return Objects.toString(row.get(key),null);}
    private static String timestamp(Instant value){return new java.time.format.DateTimeFormatterBuilder().appendInstant(6).toFormatter().format(value);}
    private static boolean assignable(Map<String,Object> row,String region,String district){return row.get("memberId") instanceof Number n&&n.longValue()>0&&"Y".equals(row.get("assignable"))&&region.equals(row.get("regionCode"))&&district.equals(row.get("districtCode"));}
    private static void allowed(ScopeSpec scope,String region,String district,boolean blankAllowed){
        if(blankAllowed&&region==null&&district==null&&scope.unassigned())return;
        if(!DistrictKey.valid(region,district)||!scope.covers(region,district))throw ApiException.forbidden("OUT_OF_SCOPE","권한이 있는 구역을 선택해 주세요.");
    }
    private static void requireEntry(AccessGrant grant,String program){
        require(grant,program);
        if(!grant.superAdmin()||!"yeobeakApplications".equals(program))throw ApiException.forbidden("APPLICATION_ENTRY_DENIED","총관리자만 신청서 메뉴에서 신규 등록과 업무배정을 할 수 있습니다.");
    }
    private static void require(AccessGrant grant,String program){if(!Set.of("yeobeakApplications","applicationReview").contains(program)||!grant.canAll(program,ProgramAction.ACCESS,ProgramAction.READ,ProgramAction.WRITE))throw ApiException.forbidden("APPLICATION_WRITE_DENIED","신청서 수정 권한이 필요합니다.");}
    private static LocalDate day(String raw){try{var day=LocalDate.parse(raw);if(day.getYear()<1900||day.isAfter(LocalDate.now(KOREA)))throw invalid();return day;}catch(java.time.DateTimeException|NullPointerException e){throw invalid();}}
    private static String uuid(String raw){try{var id=UUID.fromString(raw).toString();if(!id.equalsIgnoreCase(raw))throw invalid();return id;}catch(IllegalArgumentException|NullPointerException e){throw invalid();}}
    private static String digest(String text){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));}catch(java.security.GeneralSecurityException e){throw unavailable();}}
    private static ApiException invalid(){return ApiException.badRequest("INVALID_APPLICATION_ENTRY","신청서 입력과 반영 정보를 확인해 주세요.");}
    private static ApiException deleted(){return ApiException.conflict("APPLICATION_DELETED","삭제된 접수번호로 다시 등록할 수 없습니다.");}
    private static ApiException stale(){return ApiException.conflict("APPLICATION_CHANGED","신청서 상태가 변경되었습니다. 다시 조회해 주세요.");}
    private static ApiException alreadyApplied(){return ApiException.conflict("APPLICATION_ALREADY_APPLIED","이미 업무에 반영된 신청서입니다.");}
    private static ApiException unavailable(){return new ApiException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE,"APPLICATION_ENTRY_UNAVAILABLE","신청서를 처리하지 못했습니다.");}
}
