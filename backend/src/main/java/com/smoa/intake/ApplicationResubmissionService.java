package com.smoa.intake;

import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import org.apache.commons.codec.digest.DigestUtils;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.account.UnitOfWork;
import com.smoa.audit.AuditStamp;
import com.smoa.callingsheet.PhoneMasker;
import com.smoa.callingsheet.ScopeSpec;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.crypto.ContactVault;
import com.smoa.dailyevangelism.DailyEvangelismService;
import com.smoa.dailyevangelism.DailyHoldService;
import com.smoa.intake.persistence.ApplicationResubmissionMapper;
import com.smoa.intake.persistence.YeobeakIntakeMapper;
import com.smoa.intake.qualification.QualificationService.AssignmentOptions;
import com.smoa.intake.qualification.QualificationService.AssignmentOption;
import com.smoa.intake.qualification.QualificationService.EmployeeOption;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.permission.DistrictKey;
import com.smoa.program.ProgramAction;
import com.smoa.reference.ReferenceRepository;

/** New work cycle, preserving every original application, consent, person and report row. */
@Service @Profile({"local","prod"})
public class ApplicationResubmissionService {
    private static final String PROGRAM="applicationReview";
    private static final ZoneId KOREA=ZoneId.of("Asia/Seoul");
    private final ApplicationResubmissionMapper store;
    private final YeobeakIntakeMapper intake;
    private final RecordsMapper locks;
    private final YeobeakApplicationService applications;
    private final DailyEvangelismService daily;
    private final DailyHoldService holds;
    private final ReferenceRepository reference;
    private final ContactVault vault;
    private final ObjectMapper json;
    private final UnitOfWork tx;
    private final String library;

    public ApplicationResubmissionService(ApplicationResubmissionMapper store,YeobeakIntakeMapper intake,
            RecordsMapper locks,YeobeakApplicationService applications,DailyEvangelismService daily,DailyHoldService holds,
            ReferenceRepository reference,ContactVault vault,ObjectMapper json,UnitOfWork tx,LibraryContext library) {
        this.store=store;this.intake=intake;this.locks=locks;this.applications=applications;this.daily=daily;this.holds=holds;
        this.reference=reference;this.vault=vault;this.json=json;this.tx=tx;this.library=library.id();
    }
    public record Request(String requestId,String revision,String date,String regionCode,String districtCode,String employeeId,String reason,Map<String,String> form) {
        public Request(String requestId,String revision,String date,String regionCode,String districtCode,String employeeId,String reason){
            this(requestId,revision,date,regionCode,districtCode,employeeId,reason,Map.of());
        }
        @Override public String toString(){return "ResubmissionRequest[protected]";}
    }
    public record Result(String personId,String cycleId,String date,String regionCode,String districtCode,String applicationId) {}
    public record Event(String at,String actor,String reason,String personId,String cycleId,String date,String regionCode,String districtCode) {}
    public record View(String revision,boolean canResubmit,String reason,String originPersonId,String latestPersonId,String latestCycleId,List<Event> history,
            Map<String,String> form,Map<String,Object> options) {
        @Override public String toString(){return "ResubmissionView[protected]";}
    }
    public record Restore(String requestId,String revision) {}
    public record Ledger(String revision,String latestPersonId,String latestCycleId,String latestDate,String latestRegionCode,String latestDistrictCode,String detail) {}
    public record Receipt(String source,String fingerprint,Result result) {}
    private record Projection(Map<String,String> form,LocalDate day) {
        @Override public String toString(){return "Projection[redacted]";}
    }
    private record Material(Map<String,Object> row,Map<String,Object> answers,String phone,LocalDate originalDay,String originId,Projection projected) {
        Material(Map<String,Object> row,Map<String,Object> answers,String phone,LocalDate originalDay,String originId){this(row,answers,phone,originalDay,originId,null);}
        @Override public String toString(){return "Material[redacted]";}
    }
    private record Lineage(String originId,String sourceId) {}

    public View view(AccessGrant grant,String applicationId) {
        require(grant);String id=uuid(applicationId);
        applications.detail(grant,PROGRAM,id);
        var source=source(id);var ledger=ledger(store.read(library,ledgerKey(id)));
        var original=person(source.get("originPersonId"),false);
        var latest=ledger==null?null:person(ledger.latestPersonId(),false);
        String why=unavailableReason(original,latest,ledger);
        return new View(revision(id,original,latest,ledger),why==null,why,text(source,"originPersonId"),
                ledger==null?null:ledger.latestPersonId(),ledger==null?null:ledger.latestCycleId(),history(id,ledger),
                initialForm(material(source,id)),Map.of("stages",stageOptions(),"type1",codeOptions("AT03"),"type2",codeOptions("AT02"),"genders",codeOptions("PS04")));
    }

    /** The district hold tray restores its saved snapshot, with today's finding-B date. */
    public Result restoreHold(AccessGrant grant,String holdId,Restore input) {
        if(!grant.canAll("dailyEvangelism",ProgramAction.ACCESS,ProgramAction.READ,ProgramAction.WRITE))
            throw ApiException.forbidden("HOLD_RESTORE_DENIED","구역 보류함 복귀에는 전도일보 수정 권한이 필요합니다.");
        if(input==null)throw invalid();
        var source=holds.sourceForResubmit(grant,holdId);
        var head=source.header();
        return resubmitHold(grant,holdId,new Request(input.requestId(),input.revision(),LocalDate.now(KOREA).toString(),
                head.regionCode(),head.districtCode(),source.form().get("employeeId"),"구역 보류함에서 복귀",Map.of("stageCode","CB")));
    }

    private List<Map<String,String>> codeOptions(String group){return reference.displayCodes(group).entrySet().stream()
            .map(e->Map.of("code",e.getKey(),"name",e.getValue())).toList();}
    private List<Map<String,String>> stageOptions(){
        var configured=codeOptions("JD01").stream().filter(e->!"NEW".equals(e.get("code"))).toList();
        return configured.isEmpty()?List.of(Map.of("code","CB","name","찾B"),Map.of("code","MP","name","만픽"),
                Map.of("code","CA","name","찾A"),Map.of("code","HB","name","합B"),Map.of("code","HA","name","합A"),
                Map.of("code","YD","name","영따"),Map.of("code","BC","name","복C"),Map.of("code","BB","name","복B"),Map.of("code","BA","name","복A"),
                Map.of("code","SC","name","신카접수"),Map.of("code","SD","name","센터등록")):configured;
    }
    private Map<String,String> initialForm(Material source){
        var row=businessRow(source,null,new Request(UUID.randomUUID().toString(),"initial",LocalDate.now(KOREA).toString(),"", "", "", "미리보기"),
                Map.of(),UUID.randomUUID().toString(),source.originId(),AuditStamp.current());
        var form=new HashMap<String,String>();
        for(String key:List.of("name","age","residence","gender","foundTime","type1","type2","tool","teacher","notes"))
            form.put(key,Objects.toString(row.get(key),""));
        form.put("place",Objects.toString(row.get("foundPlace"),""));form.put("phone",Objects.toString(source.phone(),""));form.put("stageCode","CB");
        return Map.copyOf(form);
    }

    public Result resubmit(AccessGrant grant,String applicationId,Request input) {
        require(grant);String id=uuid(applicationId);validate(input);
        return tx.execute(()->{
            locks.lockBusinessWrites(library,AuditStamp.current());
            applications.detail(grant,PROGRAM,id);
            String fingerprint=fingerprint("APPLICATION:"+id,input);
            var previous=receipt(input.requestId(),"APPLICATION:"+id,fingerprint);
            if(previous!=null){allowed(grant,previous.regionCode(),previous.districtCode());return previous;}
            return create(grant,id,id,null,input,fingerprint,"APPLICATION:"+id);
        });
    }

    public Result resubmitHold(AccessGrant grant,String holdId,Request input) {
        validate(input);
        return tx.execute(()->{
            locks.lockBusinessWrites(library,AuditStamp.current());
            // Access is checked even for an idempotent replay; no submitted raw form is accepted.
            holds.sourceForResubmit(grant,holdId);
            String fingerprint=fingerprint("HOLD:"+holdId,input);
            var previous=receipt(input.requestId(),"HOLD:"+holdId,fingerprint);
            if(previous!=null){allowed(grant,previous.regionCode(),previous.districtCode());return previous;}
            var held=holds.lockForResubmit(grant,holdId,input.revision());
            var lineage=lineage(held);
            return create(grant,lineage.originId(),lineage.sourceId(),held,input,fingerprint,"HOLD:"+holdId);
        });
    }

    public AssignmentOptions holdOptions(AccessGrant grant,String holdId,String rawDate,String region,String district) {
        holds.sourceForResubmit(grant,holdId);
        LocalDate day=day(rawDate);
        var visible=ScopeSpec.of(grant,reference);
        var choices=reference.districts().stream().filter(d->visible.covers(d.key().regionCode(),d.key().districtCode()))
                .map(d->new AssignmentOption(d.key().regionCode(),d.key().districtCode(),d.name())).toList();
        if(region==null&&district==null)return new AssignmentOptions(choices,List.of(),null,null);
        var pair=allowed(grant,region,district);
        var employees=intake.members(day.format(DateTimeFormatter.BASIC_ISO_DATE)).stream()
                .filter(m->"Y".equals(m.get("assignable"))&&pair.regionCode().equals(m.get("regionCode"))&&pair.districtCode().equals(m.get("districtCode")))
                .map(m->new EmployeeOption(text(m,"memberId"),text(m,"name"),text(m,"className"))).toList();
        return new AssignmentOptions(choices,employees,null,null);
    }

    private Result create(AccessGrant grant,String origin,String sourceId,DailyHoldService.Source held,Request input,String fingerprint,String requestSource) {
        var before=ledger(store.lock(library,ledgerKey(sourceId)));
        var raw=origin==null?null:source(origin);
        Map<String,Object> original=raw==null?null:person(raw.get("originPersonId"),false);
        Map<String,Object> latest=before==null?null:person(before.latestPersonId(),false);
        var destination=allowed(grant,input.regionCode(),input.districtCode());
        var districts=new TreeSet<DistrictKey>();districts.add(destination);
        addDistrict(districts,original);addDistrict(districts,latest);
        for(var pair:districts)daily.lockUnconfirmedDay(grant,pair,day(input.date()));
        original=raw==null?null:person(raw.get("originPersonId"),true);
        latest=before==null?null:person(before.latestPersonId(),true);
        if(held==null&&!Objects.equals(input.revision(),revision(origin,original,latest,before)))throw stale();
        String why=origin==null?latestReason(latest,before,false):unavailableReason(original,latest,before);
        if(why!=null)throw ApiException.conflict("APPLICATION_NOT_RESUBMITTABLE",why);
        if(held==null){
            var inactive=before==null?original:latest;
            if(inactive!=null&&"HELD".equals(text(inactive,"holdState")))
                held=holds.lockForResubmit(grant,"HLD1_"+text(inactive,"personId"),text(inactive,"holdRevision"));
        }
        if(held!=null&&Long.parseLong(held.header().personId())>0){
            var heldPerson=person(held.header().personId(),true);
            if(heldPerson==null)throw ApiException.conflict("APPLICATION_NOT_RESUBMITTABLE","보류한 원대상자가 삭제되어 관리자 확인이 필요합니다.");
            if(truth(heldPerson,"deletionPending"))throw ApiException.conflict("DELETE_REQUEST_PENDING","삭제 검토 중인 대상자는 재상신할 수 없습니다.");
        }
        LocalDate date=day(input.date());
        if(held!=null) daily.requireCurrentReport(destination,date);
        if(!daily.lockUnconfirmedDay(grant,destination,date))throw ApiException.conflict("REPORT_CONFIRMED","재상신 일자의 전도일보가 확정되어 등록할 수 없습니다.");
        var employee=intake.members(date.format(DateTimeFormatter.BASIC_ISO_DATE)).stream()
                .filter(m->Objects.equals(input.employeeId(),text(m,"memberId"))&&"Y".equals(m.get("assignable"))
                        &&destination.regionCode().equals(m.get("regionCode"))&&destination.districtCode().equals(m.get("districtCode")))
                .findFirst().orElseThrow(()->ApiException.badRequest("INVALID_INTRODUCER","재상신 일자의 구역 명부에서 인도자를 선택해 주세요."));
        var material=origin==null?material(held):material(raw,origin);
        if(held!=null)material=projected(material,held);
        var submitted=validatedForm(input);
        LocalDate found=submitted.containsKey("findDate")?day(submitted.get("findDate")):date;
        if(!found.equals(date)) {
            if(held!=null) daily.requireCurrentReport(destination,found);
            if(!daily.lockUnconfirmedDay(grant,destination,found))
                throw ApiException.conflict("REPORT_CONFIRMED","찾은 날짜의 전도일보가 확정되어 등록할 수 없습니다.");
        }
        if(!submitted.isEmpty()) {
            var fields=new HashMap<String,String>();
            if(material.projected()!=null)fields.putAll(material.projected().form());
            fields.putAll(submitted);
            material=new Material(material.row(),material.answers(),submitted.containsKey("phone")?submitted.get("phone"):material.phone(),
                    material.originalDay(),material.originId(),new Projection(Map.copyOf(fields),date));
        }
        if(date.isBefore(material.originalDay()) || before!=null&&date.isBefore(LocalDate.parse(before.latestDate())))throw invalid();
        if(held!=null&&date.isBefore(LocalDate.parse(held.header().holdDate())))throw invalid();
        var prior=before==null?original:latest;
        if(prior!=null)for(String key:List.of("failDate","holdDate")){
            String rawDay=text(prior,key);
            if(rawDay!=null){LocalDate earliest=rawDay.matches("[0-9]{8}")?LocalDate.parse(rawDay,DateTimeFormatter.BASIC_ISO_DATE):LocalDate.parse(rawDay);
                if(date.isBefore(earliest))throw invalid();}
        }
        String cycleId=UUID.randomUUID().toString();var stamp=AuditStamp.current();
        var values=businessRow(material,held,input,employee,cycleId,sourceId,stamp);
        if(store.insertPerson(values)!=1 || !(values.get("personId") instanceof Number n)||n.longValue()<1)throw stale();
        String personId=values.get("personId").toString();
        if(material.phone()!=null&&!material.phone().isBlank()){
            values.put("personPhoneEnvelope",vault.sealText(material.phone(),"SMOA:v1:PERSON_MSTR:"+personId+":PHONE_ENC"));
            if(store.setPersonPhone(values)!=1)throw stale();
        }
        if(store.insertSheet(values)!=1 || store.insertFinding(values)!=1)throw stale();
        if(values.get("failDate")!=null&&store.insertDrop(values)!=1)throw stale();
        var result=new Result(personId,cycleId,date.toString(),destination.regionCode(),destination.districtCode(),origin);
        var events=new ArrayList<>(history(sourceId,before));
        events.add(new Event(Instant.now().toString(),stamp.userId(),reason(input.reason()),personId,cycleId,date.toString(),destination.regionCode(),destination.districtCode()));
        var next=new Ledger(UUID.randomUUID().toString(),personId,cycleId,date.toString(),destination.regionCode(),destination.districtCode(),
                vault.sealText(encode(events),ledgerAad(sourceId)));
        save(ledgerKey(sourceId),next,stamp);
        if(held!=null)holds.markResubmitted(held,cycleId,personId,reason(input.reason()),stamp);
        save("YRR1_"+uuid(input.requestId()),new Receipt(requestSource,fingerprint,result),stamp);
        daily.refreshConfirmed(grant,destination,date);
        if(!found.equals(date))daily.refreshConfirmed(grant,destination,found);
        return result;
    }

    private Map<String,Object> businessRow(Material source,DailyHoldService.Source held,Request input,Map<String,Object> employee,
            String cycleId,String sourceId,AuditStamp stamp) {
        var answers=new LinkedHashMap<>(source.answers());var original=source.row();var row=new HashMap<String,Object>();
        LocalDate selected=day(input.date());
        boolean heldAge=source.projected()!=null&&source.projected().form().containsKey("age");
        LocalDate ageDay=heldAge?source.projected().day():source.originalDay();
        var age=AgeAnswer.parse(heldAge?source.projected().form().get("age"):text(answers,"birthDate"),ageDay);
        Integer normalizedAge=age.koreanAge()==null?null:age.koreanAge()+selected.getYear()-ageDay.getYear();
        if(normalizedAge!=null&&(normalizedAge<1||normalizedAge>120))normalizedAge=null;
        row.put("name",safe(current(source,"name",text(answers,"name"))));row.put("residence",safe(current(source,"residence",text(answers,"residence"))));
        row.put("age",normalizedAge==null?null:normalizedAge.toString());row.put("birthDate",age.birthDate()==null?null:age.birthDate().format(DateTimeFormatter.BASIC_ISO_DATE));
        row.put("gender",current(source,"gender",text(original,"gender")));
        row.put("foundTime",Objects.toString(current(source,"foundTime",Objects.toString(original.get("foundTime"),"")),"").replace(":",""));
        row.put("type1",current(source,"type1",Objects.toString(original.get("type1"),"GC")));row.put("type2",current(source,"type2",Objects.toString(original.get("type2"),"노방")));
        row.put("tool",current(source,"tool",text(original,"tool")));row.put("foundPlace",current(source,"place",text(original,"foundPlace")));
        row.put("teacher",safe(current(source,"teacher",text(original,"teacher"))));
        row.put("notes",safe(current(source,"notes",text(answers,"notes"))));row.put("referral",safe(text(answers,"referral")));
        row.put("place",original.get("place"));row.put("consultTopic",safe(text(answers,"directing")));
        row.put("consentInd",original.get("consentInd"));row.put("consentVersion",original.get("consentVersion"));
        String agreed=text(original,"consentedAt");row.put("consentedAt",agreed==null?null:LocalDateTime.ofInstant(Instant.parse(agreed),ZoneOffset.UTC));
        row.put("appliedAt",stamp.utcNow());row.put("cycleId",cycleId);
        row.put("date",selected.format(DateTimeFormatter.BASIC_ISO_DATE));row.put("regionCode",input.regionCode());row.put("districtCode",input.districtCode());
        row.put("employeeId",employee.get("memberId"));row.put("employeeName",employee.get("name"));
        for(String key:List.of("regionName","districtName","className"))row.put(key,employee.get(key));
        row.put("stamp",stamp);
        var entered=validatedForm(input);
        if(entered.containsKey("age"))row.put("age",safe(entered.get("age")));
        row.put("stageCode",entered.getOrDefault("stageCode","CB"));
        row.put("findDate",entered.getOrDefault("findDate",selected.toString()).replace("-",""));
        var stageMilestones=Map.ofEntries(Map.entry("MP","manpikDate"),Map.entry("CA","findADate"),Map.entry("HB","habBDate"),Map.entry("HA","habADate"),Map.entry("YD","youngTtaDate"),
                Map.entry("BS","bokshinDate"),Map.entry("BC","bokshinDate"),Map.entry("BB","bokshinDate"),Map.entry("BA","bokshinDate"),Map.entry("SC","cardReceivedDate"),Map.entry("SD","centerRegisteredDate"));
        for(String key:stageMilestones.values()) row.put(key,entered.getOrDefault(key,"").isBlank()?null:entered.get(key).replace("-",""));
        String milestone=stageMilestones.get(row.get("stageCode"));if(milestone!=null&&row.get(milestone)==null)row.put(milestone,row.get("date"));
        row.put("failDate",entered.getOrDefault("failDate","").isBlank()?null:entered.get("failDate").replace("-",""));
        row.put("dropReason",safe(entered.getOrDefault("dropReason","")));
        String phone=source.phone();row.put("phoneEnvelope",phone==null||phone.isBlank()?null:vault.sealText(phone,YeobeakIntakeService.aad(cycleId,"PHONE_ENC")));
        String digits=phone==null?"":phone.replaceAll("\\D","");row.put("phoneLast4",digits.length()<7||digits.length()>15?null:digits.substring(digits.length()-4));
        var provenance=new LinkedHashMap<String,Object>();provenance.put("originApplicationId",source.originId());provenance.put("source",sourceId);
        provenance.put("originalSubmittedAt",source.originalDay().toString());provenance.put("originalConsentCopied",source.originId()!=null);
        if(held!=null)provenance.put("holdId",held.holdId());answers.put("_resubmission",provenance);
        row.put("applicationDetail",vault.sealText(encode(answers),YeobeakIntakeService.aad(cycleId,"APPLICATION_DETAIL_ENC")));
        return row;
    }

    private Material material(Map<String,Object> raw,String origin) {
        if(!"Y".equals(text(raw,"consentInd"))||text(raw,"consentedAt")==null)throw unavailable();
        String phone=open(text(raw,"phone"),YeobeakIntakeService.aad(origin,"PHONE_ENC"));
        var answers=decodeMap(open(text(raw,"detail"),YeobeakIntakeService.aad(origin,"APPLICATION_DETAIL_ENC")));
        LocalDate submitted=LocalDate.ofInstant(Instant.parse(text(raw,"submittedAt")),KOREA);
        return new Material(raw,answers,phone,submitted,origin);
    }
    /** Current held work fields affect only the new cycle; archived application answers and consent stay intact. */
    private Material projected(Material original,DailyHoldService.Source held) {
        var form=held.form();String phone=form.containsKey("phone")?form.get("phone"):original.phone();
        return new Material(original.row(),original.answers(),phone,original.originalDay(),original.originId(),
                new Projection(form,LocalDate.parse(held.header().holdDate())));
    }
    private static String current(Material source,String field,String fallback) {
        return source.projected()!=null&&source.projected().form().containsKey(field)?source.projected().form().get(field):fallback;
    }
    private Material material(DailyHoldService.Source held) {
        var form=held.form();var answers=new LinkedHashMap<String,Object>();
        for(String k:List.of("name","residence","notes"))answers.put(k,form.get(k));
        answers.put("birthDate",form.get("age"));
        var row=new HashMap<String,Object>();
        for(String k:List.of("gender","foundTime","tool","teacher"))row.put(k,form.get(k));
        row.put("foundPlace",form.get("place"));row.put("type1",form.get("type1"));row.put("type2",form.get("type2"));
        row.put("consentInd","N");row.put("place","");
        return new Material(row,answers,form.get("phone"),LocalDate.parse(held.header().holdDate()),null);
    }
    private Lineage lineage(DailyHoldService.Source held) {
        String applicationId=held.header().applicationId(),holdId=held.holdId();
        if(applicationId==null||applicationId.isBlank()){
            String prior=held.form().get("_resubmissionSource");
            if(prior!=null){validateManualSource(prior);return new Lineage(null,prior);}
            return new Lineage(null,"HOLD_"+holdId);
        }
        String id=uuid(applicationId);if(store.application(id)!=null)return new Lineage(id,id);
        var sheet=store.sheet(id);if(sheet==null)throw unavailable();
        var answers=decodeMap(open(text(sheet,"detail"),YeobeakIntakeService.aad(id,"APPLICATION_DETAIL_ENC")));
        var provenance=answers.get("_resubmission");
        if(!(provenance instanceof Map<?,?> p))throw unavailable();
        if(p.get("originApplicationId")!=null){String origin=uuid(p.get("originApplicationId").toString());return new Lineage(origin,origin);}
        String source=Objects.toString(p.get("source"),"");
        validateManualSource(source);
        return new Lineage(null,source);
    }
    private static void validateManualSource(String source){if(!source.matches("HOLD_HLD1_(?:[1-9][0-9]{0,17}|DRAFT_[a-f0-9-]{36})"))throw unavailable();}
    private Map<String,Object> source(String id){var row=store.application(id);if(row==null)throw ApiException.notFound("원신청서를 찾을 수 없습니다.");return row;}
    private Map<String,Object> person(Object id,boolean lock){if(id==null)return null;try{return store.person(Long.parseLong(id.toString()),library,lock);}catch(NumberFormatException e){throw unavailable();}}
    private String unavailableReason(Map<String,Object> original,Map<String,Object> latest,Ledger ledger) {
        if(truth(original,"deletionPending"))return "삭제 검토 중인 대상자는 재상신할 수 없습니다.";
        // An application can start another work cycle regardless of its current assignment or stage.
        return latestReason(latest,ledger,true);
    }
    private String latestReason(Map<String,Object> latest,Ledger ledger,boolean allowActive){
        if(ledger==null)return null;
        if(latest==null)return allowActive?null:"직전 재상신 대상자가 삭제되어 관리자 확인이 필요합니다.";
        if(truth(latest,"deletionPending"))return "직전 재상신 대상자가 삭제 검토 중입니다.";
        return allowActive||inactive(latest)?null:"직전 재상신 대상자가 진행 중이므로 다시 등록할 수 없습니다.";
    }
    private static boolean inactive(Map<String,Object> p){return text(p,"failDate")!=null||Set.of("HELD","RESUBMITTED","DELETED").contains(Objects.toString(p.get("holdState"),""))
            ||Set.of("PENDING","CANCELLED").contains(Objects.toString(p.get("qualificationStatus"),""))
            ||p.get("employeeId")==null&&"NEW".equals(text(p,"stageCode"));}
    private String revision(String origin,Map<String,Object> original,Map<String,Object> latest,Ledger ledger){
        var parts=new ArrayList<Object>();parts.add(ledger==null?"none":ledger.revision());
        for(var p:Arrays.asList(original,latest)){parts.add(p==null?"missing":List.of(Objects.toString(p.get("revision"),""),Objects.toString(p.get("holdRevision"),""),truth(p,"deletionPending")));}
        parts.add(Objects.toString(store.read(library,"QAPP_"+origin),"none"));
        return DigestUtils.sha256Hex(encode(parts));
    }
    private Result receipt(String requestId,String source,String fingerprint){
        String raw=store.lock(library,"YRR1_"+uuid(requestId));if(raw==null)return null;
        var value=decode(raw,Receipt.class);
        if(!source.equals(value.source())||!fingerprint.equals(value.fingerprint()))throw ApiException.conflict("RESUBMIT_REQUEST_REUSED","이미 사용한 요청번호입니다. 내용을 확인한 뒤 새로 요청해 주세요.");
        return value.result();
    }
    private Ledger ledger(String raw){return raw==null?null:decode(raw,Ledger.class);}
    private List<Event> history(String source,Ledger ledger){if(ledger==null)return List.of();try{return json.readValue(open(ledger.detail(),ledgerAad(source)),new TypeReference<List<Event>>(){});}catch(com.fasterxml.jackson.core.JsonProcessingException e){throw unavailable();}}
    private void save(String key,Object value,AuditStamp stamp){if(store.save(library,key,encode(value),stamp)<1)throw unavailable();}
    private String fingerprint(String source,Request input){return DigestUtils.sha256Hex(encode(List.of(source,input)));}
    private String encode(Object value){try{return json.writeValueAsString(value);}catch(com.fasterxml.jackson.core.JsonProcessingException e){throw unavailable();}}
    private <T>T decode(String value,Class<T> type){try{return json.readValue(value,type);}catch(com.fasterxml.jackson.core.JsonProcessingException e){throw unavailable();}}
    private Map<String,Object> decodeMap(String value){try{return json.readValue(value,new TypeReference<LinkedHashMap<String,Object>>(){});}catch(com.fasterxml.jackson.core.JsonProcessingException e){throw unavailable();}}
    private String open(String envelope,String aad){if(envelope==null)throw unavailable();try{return vault.openText(envelope,aad);}catch(com.smoa.crypto.ContactCrypto.ContactCryptoException e){throw unavailable();}}
    private DistrictKey allowed(AccessGrant grant,String r,String d){if(!DistrictKey.valid(r,d))throw invalid();if(!ScopeSpec.of(grant,reference).covers(r,d))throw ApiException.forbidden("OUT_OF_SCOPE","권한 범위의 구역을 선택해 주세요.");return new DistrictKey(r,d);}
    private static void addDistrict(Set<DistrictKey> values,Map<String,Object> p){if(p!=null&&DistrictKey.valid(text(p,"regionCode"),text(p,"districtCode")))values.add(new DistrictKey(text(p,"regionCode"),text(p,"districtCode")));}
    private static boolean truth(Map<String,Object> p,String key){return p!=null&&Set.of("true","1").contains(Objects.toString(p.get(key),""));}
    private static String text(Map<String,?> p,String key){if(p==null||p.get(key)==null)return null;String s=p.get(key).toString();return s.isBlank()?null:s;}
    private static String safe(String s){return PhoneMasker.mask(s).text();}
    private static String ledgerKey(String source){return "YRS1_"+source;}
    private static String ledgerAad(String source){return "SMOA:v1:APPLICATION_RESUBMISSION:"+source;}
    private static String uuid(String raw){try{String id=UUID.fromString(raw).toString();if(!id.equals(raw))throw invalid();return id;}catch(IllegalArgumentException|NullPointerException e){throw invalid();}}
    private static LocalDate day(String raw){try{var d=LocalDate.parse(raw);if(d.getYear()<2000||d.isAfter(LocalDate.now(KOREA)))throw invalid();return d;}catch(java.time.DateTimeException|NullPointerException e){throw invalid();}}
    private static String reason(String raw){if(raw==null||raw.isBlank()||raw.length()>1000)throw ApiException.badRequest("RESUBMIT_REASON_REQUIRED","재상신 사유를 1~1000자로 입력해 주세요.");return PhoneMasker.mask(raw.strip()).text();}
    private Map<String,String> validatedForm(Request request){
        if(request.form()==null||request.form().isEmpty())return Map.of();
        var limits=Map.ofEntries(Map.entry("name",100),Map.entry("age",50),Map.entry("residence",120),Map.entry("gender",20),
                Map.entry("foundTime",5),Map.entry("type1",20),Map.entry("type2",20),Map.entry("tool",100),Map.entry("place",80),
                Map.entry("teacher",100),Map.entry("notes",250),Map.entry("phone",30),Map.entry("dropReason",255));
        var dates=Set.of("findDate","manpikDate","findADate","habBDate","habADate","youngTtaDate","bokshinDate","cardReceivedDate","centerRegisteredDate","failDate");
        var result=new HashMap<String,String>();
        for(var entry:request.form().entrySet()) {
            String key=entry.getKey(),value=Objects.toString(entry.getValue(),"").strip();
            if(limits.containsKey(key)){if(value.length()>limits.get(key)||value.indexOf('\0')>=0)throw invalid();}
            else if(dates.contains(key)){if(!value.isBlank()&&day(value).isAfter(day(request.date())))throw invalid();}
            else if(!"stageCode".equals(key))throw invalid();
            result.put(key,value);
        }
        if(result.containsKey("name")&&result.get("name").isBlank())throw invalid();
        String stage=result.getOrDefault("stageCode","CB");
        if(stageOptions().stream().noneMatch(s->s.get("code").equals(stage)))throw invalid();
        LocalDate found=result.getOrDefault("findDate","").isBlank()?day(request.date()):day(result.get("findDate"));
        result.put("findDate",found.toString());
        for(String field:dates)if(!result.getOrDefault(field,"").isBlank()&&day(result.get(field)).isBefore(found))throw invalid();
        String time=result.getOrDefault("foundTime","");if(!time.isBlank()&&!time.matches("([01][0-9]|2[0-3]):[0-5][0-9]"))throw invalid();
        if(!result.getOrDefault("phone","").isBlank())ContactVault.digitsOf(result.get("phone"));
        if(!result.getOrDefault("failDate","").isBlank()&&result.getOrDefault("dropReason","").isBlank())throw invalid();
        return Map.copyOf(result);
    }
    private static void validate(Request input){if(input==null)throw invalid();uuid(input.requestId());day(input.date());reason(input.reason());if(input.revision()==null||input.revision().isBlank()||input.revision().length()>200)throw invalid();}
    private static void require(AccessGrant grant){if(!grant.canAll(PROGRAM,ProgramAction.ACCESS,ProgramAction.READ,ProgramAction.WRITE))throw ApiException.forbidden("RESUBMISSION_DENIED","신청서 검토·배정 권한이 필요합니다.");}
    private static ApiException invalid(){return ApiException.badRequest("INVALID_RESUBMISSION","재상신 일자와 배정 정보를 확인해 주세요.");}
    private static ApiException stale(){return ApiException.conflict("RESUBMISSION_CHANGED","원본이나 재상신 상태가 변경되었습니다. 다시 조회해 주세요.");}
    private static ApiException unavailable(){return new ApiException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE,"RESUBMISSION_UNAVAILABLE","재상신 원본 정보를 확인할 수 없습니다.");}
}
