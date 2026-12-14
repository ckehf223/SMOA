package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.stereotype.Service;
import org.springframework.http.HttpStatus;
import com.smoa.crypto.ContactCrypto.ContactCryptoException;
import org.springframework.transaction.annotation.Transactional;
import com.smoa.access.AccessGrant;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.crypto.ContactVault;
import com.smoa.dailyevangelism.DailyEvangelismData.NewPerson;
import com.smoa.permission.DistrictKey;
import com.smoa.program.ProgramAction;

@Service
public class TargetEditorService {
    private final DailyEvangelismService daily;
    private final DailyEvangelismRepository records;
    private final ContactVault vault;
    private static final List<String> MILESTONES = List.of("manpikDate", "findADate", "habBDate", "habADate", "youngTtaDate", "bokshinDate", "cardReceivedDate", "centerRegisteredDate");
    // Every configured stage, including card receipt and center registration, belongs to the daily report.
    private static final List<String> PEOPLE_MILESTONES = List.of();
    private static final Map<String,Integer> TEXT = Map.of("gender",20,"age",50,"residence",120,"tool",100,
            "place",80,"foundTime",5,"teacher",100,"notes",250);
    TargetEditorService(DailyEvangelismService daily, DailyEvangelismRepository records, ContactVault vault) {
        this.daily = daily; this.records = records; this.vault = vault;
    }
    private static void require(AccessGrant grant, String program) {
        if (!List.of("people","dailyEvangelism").contains(program) ||
                !grant.canAll(program, ProgramAction.ACCESS, ProgramAction.READ, ProgramAction.WRITE))
            throw ApiException.forbidden("TARGET_EDIT_DENIED", "대상자 편집 권한이 필요합니다.");
    }
    private DistrictKey district(AccessGrant grant, String region, String district) {
        var row = DailyEvangelismService.district(daily.districts(grant), region, district);
        return new DistrictKey(row.regionCode(),row.districtCode());
    }
    @Transactional(readOnly = true)
    public Map<String,Object> options(AccessGrant grant, String program, String date, String region, String district) {
        require(grant,program);
        var day = DailyEvangelismRules.date(date,false);
        var stages = DailyEvangelismRules.PROGRAM.equals(program) ? daily.reportStages() : records.codes("JD01");
        return Map.of("districts",daily.districts(grant),"stages",stages,"type1",records.codes("AT03"),
                "type2",records.codes("AT02"),"genders",records.codes("PS04"),"members",
                DailyEvangelismRules.blank(district) ? List.of() : records.roster(district(grant,region,district),day).stream()
                    .map(row -> Map.of("id", Long.toString(row.id()), "name",row.name(),"className",Objects.toString(row.className(),""))).toList());
    }

    Map<String,String> validateDailyDraft(AccessGrant grant,DistrictKey district,LocalDate day,DailyEvangelismData.Target old,
            Map<String,Object> before,Map<String,String> input) {
        var values = new HashMap<String,String>();
        values.put("name",DailyEvangelismRules.field(input.get("name"),100,"대상자 이름",true));
        values.put("type1",DailyEvangelismRules.field(input.get("type1"),20,"분류1",false));
        values.put("type2",DailyEvangelismRules.field(input.get("type2"),20,"분류2",false));
        TEXT.forEach((key,limit) -> values.put(key,DailyEvangelismRules.field(input.get(key),limit,key,false)));
        String time = values.get("foundTime");
        if (!time.isEmpty() && !time.matches("([01][0-9]|2[0-3]):[0-5][0-9]"))
            throw ApiException.badRequest("INVALID_FIND_TIME","찾은 시간을 확인해 주세요.");
        var found = input.get("findDate");
        LocalDate foundDay = DailyEvangelismRules.blank(found) ? null : DailyEvangelismRules.date(found,false);
        if (old == null && foundDay == null || foundDay != null && foundDay.isAfter(day))
            throw ApiException.badRequest("INVALID_FIND_DATE","찾B 날짜를 확인해 주세요.");
        if (old != null && !Objects.equals(old.findDate(),foundDay))
            throw ApiException.badRequest("INVALID_FIND_DATE","기존 찾B 날짜는 대상자 관리에서 수정해 주세요.");
        if (old == null && !day.equals(foundDay)) daily.requireEditable(grant,district,foundDay);
        values.put("findDate",Objects.toString(foundDay,""));
        var employeeId = Objects.toString(input.get("employeeId"),"");
        if (old == null || !employeeId.equals(Objects.toString(before.get("employeeId"),""))) daily.introducer(district,day,employeeId);
        values.put("employeeId",employeeId);
        String nextStage = input.get("stageCode");
        if (!DailyEvangelismRules.blank(nextStage) && (old == null || !nextStage.equals(old.stageCode()))) {
            values.put("stageCode",DailyEvangelismRules.stage(nextStage,daily.reportStages()));
        } else if (old == null) throw ApiException.badRequest("INVALID_REPORT_CODE","전도 단계를 선택해 주세요.");
        for (String field : MILESTONES) {
            if (!input.containsKey(field)) continue;
            var prior = Objects.toString(before.get(field),"");
            var next = Objects.toString(input.get(field),"");
            if (!prior.isEmpty() && !prior.equals(day.toString()) || !next.isEmpty() && !next.equals(day.toString()))
                throw ApiException.badRequest("INVALID_REPORT_DATE","선택한 일보 날짜의 단계 도달일만 수정할 수 있습니다.");
            values.put(field,next);
        }
        for (String field : List.of("stageApplyDate","returnDate","failDate")) {
            if (!input.containsKey(field)) continue;
            var next = Objects.toString(input.get(field),"");
            if (!next.isEmpty() && !next.equals(day.toString()))
                throw ApiException.badRequest("INVALID_REPORT_DATE","단계 변경과 탈락·복귀는 선택한 일보 날짜에 기록해 주세요.");
            values.put(field,next);
        }
        boolean wasDropped = old != null && "DROPPED".equals(old.status());
        boolean isDropped = values.containsKey("failDate") ? !values.get("failDate").isEmpty() : wasDropped;
        if (isDropped && values.containsKey("stageCode") && old != null)
            throw ApiException.badRequest("INVALID_TARGET_CHANGE","탈락한 대상자는 복귀 후 단계를 변경해 주세요.");
        if (input.containsKey("dropReason"))
            values.put("dropReason",DailyEvangelismRules.dropReason(input.get("dropReason"),isDropped));
        if (isDropped && !wasDropped && DailyEvangelismRules.blank(values.get("dropReason")))
            throw ApiException.badRequest("INVALID_REPORT_FIELD","탈락 사유를 한 줄로 입력해 주세요.");
        if (input.containsKey("phone")) {
            var phone = Objects.toString(input.get("phone"),"");
            if (!DailyEvangelismRules.blank(phone)) ContactVault.digitsOf(phone);
            values.put("phone",phone);
        }
        return values;
    }
    private Map<String,Object> form(DistrictKey district, long id) {
        var row = records.targetForm(district,id);
        if (row == null) throw ApiException.notFound("구역에서 대상자를 찾을 수 없습니다.");
        return new HashMap<>(row);
    }
    private static String aad(long id) { return "SMOA:v1:PERSON_MSTR:" + id + ":PHONE_ENC"; }
    @Transactional(readOnly=true)
    public Map<String,Object> read(AccessGrant grant, String program, String region, String districtCode, long id) {
        require(grant,program);
        return readFields(district(grant,region,districtCode),id,"people".equals(program));
    }
    /** Internal comparison only: the caller has already checked report read access and district scope. */
    Map<String,Object> readForDailyComparison(DistrictKey district,long id) {
        return readFields(district,id,false);
    }
    private Map<String,Object> readFields(DistrictKey district,long id,boolean maskPhone) {
        var found = records.readTargetForm(district,id);
        if(found==null) throw ApiException.notFound("구역에서 대상자를 찾을 수 없습니다.");
        var row = new HashMap<>(found);
        var encrypted = Objects.toString(row.remove("phoneEnc"),"");
        var migrated = Objects.toString(row.remove("migKey"),"");
        String legacy = Objects.toString(row.remove("legacyPhone"),"");
        var accepted = new ArrayList<>(List.of(aad(id)));
        if (!migrated.isBlank()) accepted.add("SMOA:PERSON_MSTR:MIG:" + migrated);
        String application = Objects.toString(row.remove("applicationId"),"");
        String intakePhone = Objects.toString(row.remove("intakePhone"),"");
        try {
            if (!encrypted.isBlank()) row.put("phone",vault.openForVerification(encrypted,accepted));
            else if (!legacy.isBlank()) row.put("phone",legacy);
            else if (!intakePhone.isBlank() && !application.isBlank())
                row.put("phone",vault.openText(intakePhone,"SMOA:v1:CALLING_SHEET:application:" + application + ":PHONE_ENC"));
            else row.put("phone","");
        } catch (ContactCryptoException invalid) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE,"CONTACT_UNAVAILABLE","저장된 연락처를 열 수 없습니다.");
        }
        if(maskPhone) {
            String phone=Objects.toString(row.remove("phone"),"").replaceAll("\\D","");
            row.put("phoneLast4",phone.length()<4?"":phone.substring(phone.length()-4));
        }
        for (String key : MILESTONES) {
            var milestone = DailyEvangelismRules.storedDate(row.get(key));
            row.put(key,milestone == null ? "" : milestone.toString());
        }
        var dropout = DailyEvangelismRules.storedDate(row.get("failDate"));
        row.put("failDate",dropout == null ? "" : dropout.toString());
        row.computeIfPresent("employeeId",(k,v)->v.toString());
        var date = DailyEvangelismRules.storedDate(row.get("findDate"));
        row.put("findDate",date == null ? "" : date.toString());
        String time = Objects.toString(row.get("foundTime"), "");
        if (time.matches("[0-9]{4}")) row.put("foundTime",time.substring(0,2) + ":" + time.substring(2));
        return row;
    }
    @Transactional
    public String save(AccessGrant grant, String program, Long id, Map<String,String> input) {
        require(grant,program);
        var day = DailyEvangelismRules.date(input.get("date"),false);
        var key = district(grant,input.get("regionCode"),input.get("districtCode"));
        boolean peopleEdit = "people".equals(program) && id!=null;
        if (peopleEdit) daily.requireNotFinalized(grant,key,day);
        else daily.requireEditable(grant,key,day);
        var before = id == null ? Map.<String,Object>of() : form(key,id);
        if (id != null && !Objects.equals(before.get("revision"),input.get("revision"))) throw DailyEvangelismService.stale();
        var name = DailyEvangelismRules.field(input.get("name"),100,"대상자 이름",true);
        LocalDate found = DailyEvangelismRules.blank(input.get("findDate")) ? null : DailyEvangelismRules.date(input.get("findDate"),false);
        if (id == null && found == null || found != null && found.isAfter(day)) throw ApiException.badRequest("INVALID_FIND_DATE","찾B 날짜를 확인해 주세요.");
        var type1 = DailyEvangelismRules.field(input.get("type1"),20,"분류1",false);
        var type2 = DailyEvangelismRules.field(input.get("type2"),20,"분류2",false);
        var fields = new HashMap<String,String>();
        TEXT.forEach((field,limit)->fields.put(field,DailyEvangelismRules.field(input.get(field),limit,field,false)));
        for (String milestone : MILESTONES) {
            if (input.containsKey(milestone)) {
                String value = Objects.toString(input.get(milestone),"").strip();
                if (!value.isEmpty() || id != null) fields.put(milestone,value.isEmpty() ? "" :
                        DailyEvangelismRules.databaseDate(DailyEvangelismRules.date(value,false)));
            }
        }
        if (!fields.get("foundTime").isEmpty() && !fields.get("foundTime").matches("([01][0-9]|2[0-3]):[0-5][0-9]"))
            throw ApiException.badRequest("INVALID_FIND_TIME","찾은 시간을 확인해 주세요.");
        fields.computeIfPresent("foundTime",(k,v)->v.replace(":",""));
        String employeeId = Objects.toString(input.get("employeeId"),"");
        var employee = id == null || !employeeId.equals(Objects.toString(before.get("employeeId"),""))
                ? daily.introducer(key,day,employeeId) : null;
        String employeeName = employee == null ? Objects.toString(before.get("employeeName"),"") : employee.name();
        String className = employee == null ? Objects.toString(before.get("className"),"") : Objects.toString(employee.className(),"");
        if (className.matches("[123](반)?")) className = className.substring(0,1) + "B";
        if (input.containsKey("phone") && !DailyEvangelismRules.blank(input.get("phone"))) ContactVault.digitsOf(input.get("phone"));
        String requestedStage = input.get("stageCode");
        boolean changeStage = id != null && !DailyEvangelismRules.blank(requestedStage)
                && !requestedStage.equals(before.get("stageCode"));
        if (changeStage) requestedStage = DailyEvangelismRules.stage(requestedStage,records.codes("JD01"));
        boolean peopleOnlyStage = peopleEdit && changeStage && !DailyEvangelismRules.isReportStage(requestedStage,records.codes("JD01"));
        LocalDate stageDay = changeStage && !DailyEvangelismRules.blank(input.get("stageApplyDate"))
                ? DailyEvangelismRules.date(input.get("stageApplyDate"),false) : day;
        if (changeStage && (stageDay.isAfter(day) || found != null && stageDay.isBefore(found)))
            throw ApiException.badRequest("INVALID_TARGET_DATE","단계 상신일은 찾B 날짜부터 보고일까지여야 합니다.");
        if(changeStage)fields.putAll(daily.rollbackFields(key,stageDay,id,java.util.Objects.toString(before.get("stageCode"),""),requestedStage,before,false));
        if(peopleOnlyStage) daily.requireNotFinalized(grant,key,stageDay);
        LocalDate priorDrop = DailyEvangelismRules.storedDate(before.get("failDate"));
        LocalDate nextDrop = !input.containsKey("failDate") ? priorDrop : DailyEvangelismRules.blank(input.get("failDate")) ? null :
                DailyEvangelismRules.date(input.get("failDate"),false);
        LocalDate returnDay = null;
        if (priorDrop != null && nextDrop == null) {
            returnDay = DailyEvangelismRules.blank(input.get("returnDate")) ? day : DailyEvangelismRules.date(input.get("returnDate"),false);
            if (returnDay.isBefore(priorDrop) || returnDay.isAfter(day))
                throw ApiException.badRequest("INVALID_RETURN_DATE","복귀일은 탈락일부터 보고일까지여야 합니다.");
            if (changeStage && stageDay.isBefore(returnDay))
                throw ApiException.badRequest("INVALID_TARGET_DATE","단계 상신일은 복귀일부터 보고일까지여야 합니다.");
        }
        boolean dateChanged = !Objects.equals(priorDrop,nextDrop);
        if (id != null && dateChanged && nextDrop != null) daily.requireAfterReturn(id,nextDrop);
        if (id != null && changeStage && returnDay == null) daily.requireAfterReturn(id,stageDay);
        String priorReason = Objects.toString(before.get("dropReason"),"");
        String nextReason = !input.containsKey("dropReason") ? priorReason :
                DailyEvangelismRules.dropReason(input.get("dropReason"),false);
        boolean reasonChanged = !Objects.equals(priorReason,nextReason);
        if (dateChanged && nextDrop != null && (nextDrop.isAfter(day) || found != null && nextDrop.isBefore(found)))
            throw ApiException.badRequest("INVALID_DROPOUT_DATE","탈락일은 찾B 날짜부터 보고일까지여야 합니다.");
        if (changeStage && priorDrop != null && nextDrop != null)
            throw ApiException.conflict("TARGET_ALREADY_DROPPED","탈락한 대상자는 진행으로 복귀한 뒤 단계를 변경할 수 있습니다.");
        var changedDays = new java.util.TreeSet<LocalDate>();
        LocalDate oldFound=DailyEvangelismRules.storedDate(before.get("findDate"));
        boolean peopleOnlyMilestones = peopleEdit && fields.keySet().stream().anyMatch(PEOPLE_MILESTONES::contains);
        var original = before;
        boolean touchesReport = !peopleEdit || changeStage && !peopleOnlyStage || dateChanged || reasonChanged || input.containsKey("phone")
                || !Objects.equals(oldFound,found) || employee!=null || !Objects.equals(before.get("name"),name)
                || !Objects.equals(Objects.toString(before.get("type1"),""),type1)
                || !Objects.equals(Objects.toString(before.get("type2"),""),type2)
                || TEXT.keySet().stream().anyMatch(keyName -> !Objects.equals(Objects.toString(original.get(keyName),""),fields.get(keyName)))
                || MILESTONES.stream().anyMatch(milestone -> !PEOPLE_MILESTONES.contains(milestone) && fields.containsKey(milestone));
        if (peopleEdit && (touchesReport || !peopleOnlyStage && !peopleOnlyMilestones)) daily.requireEditable(grant,key,day);
        if (!Objects.equals(oldFound,found)) {
            if (oldFound!=null) changedDays.add(oldFound);
            if (found!=null) changedDays.add(found);
        }
        for (String milestone : MILESTONES) {
            if (!fields.containsKey(milestone)) continue;
            var oldDate=DailyEvangelismRules.storedDate(before.get(milestone));
            var newDate=DailyEvangelismRules.storedDate(fields.get(milestone));
            if (peopleEdit && PEOPLE_MILESTONES.contains(milestone)) {
                if(!Objects.equals(oldDate,newDate)) {
                    if(oldDate!=null) daily.requireNotFinalized(grant,key,oldDate);
                    if(newDate!=null) daily.requireNotFinalized(grant,key,newDate);
                }
                continue;
            }
            if (!Objects.equals(oldDate,newDate)) {
                if (oldDate!=null) changedDays.add(oldDate);
                if (newDate!=null) changedDays.add(newDate);
            }
        }
        if (changeStage && !peopleOnlyStage) changedDays.add(stageDay);
        if (returnDay!=null) changedDays.add(returnDay);
        if (nextDrop!=null && (dateChanged||reasonChanged)) {
            changedDays.add(nextDrop);
            if (priorDrop!=null) changedDays.add(priorDrop);
        }
        changedDays.remove(day);
        for (var date : changedDays) daily.requireEditable(grant,key,date);
        var stamp = AuditStamp.current();
        if (id == null) {
            String stage = DailyEvangelismRules.stage(input.get("stageCode"),records.codes("JD01"));
            id = records.createTarget(new NewPerson(key,day,employee,name,stage,found,type1,type2),stamp).id();
            before = form(key,id);
        }
        var row = new HashMap<String,Object>();
        row.put("personId",id); row.put("revision",before.get("revision")); row.put("name",name);
        row.put("employeeId",employee == null ? before.get("employeeId") : Long.valueOf(employee.id()));
        row.put("employeeName",employeeName); row.put("className",className);
        row.put("regionCode",key.regionCode()); row.put("districtCode",key.districtCode());
        row.put("findDate",found == null ? null : DailyEvangelismRules.databaseDate(found));
        row.put("typeChanged",!Objects.equals(type1,Objects.toString(before.get("type1"),"")) || !Objects.equals(type2,Objects.toString(before.get("type2"),"")));
        row.put("type1",type1); row.put("type2",type2); row.put("fields",fields); row.put("stamp",stamp);
        row.put("phoneChanged",input.containsKey("phone"));
        if (input.containsKey("phone")) row.put("phoneLast4","");
        if (!DailyEvangelismRules.blank(input.get("phone"))) {
            var phone = vault.seal(input.get("phone"),aad(id));
            row.put("phoneEnc",phone.envelope()); row.put("phoneLast4",phone.last4());
        }
        records.saveTargetForm(row);
        row.put("priorDropDate",DailyEvangelismRules.databaseDate(priorDrop));
        row.put("dropDate",DailyEvangelismRules.databaseDate(nextDrop));
        row.put("returnDate",DailyEvangelismRules.databaseDate(returnDay));
        if (priorDrop != null) {
            var snapshot = new HashMap<String,Object>();
            for (String field : List.of("name","employeeName","className","findDate","type1","type2"))
                snapshot.put(field,before.get(field));
            snapshot.put("fromStage",before.get("stageCode"));
            row.put("priorDropSnapshot",snapshot);
        }
        row.put("priorReason",priorReason);
        row.put("dropReason",nextReason);
        row.put("fromStage",before.get("stageCode"));
        if ((dateChanged || reasonChanged) && nextDrop == null) records.saveDropout(row);
        if (changeStage) {
            String revision = form(key,id).get("revision").toString();
            var change = new DailyEvangelismData.UpdateTargetRequest(stageDay.toString(),key.regionCode(),
                    key.districtCode(),requestedStage,null,revision);
            if (peopleOnlyStage) daily.changeTarget(grant,key,stageDay,id,change,true);
            else daily.changeTarget(grant,key,stageDay,id,change);
        }
        if ((dateChanged || reasonChanged) && nextDrop != null) {
            if (changeStage) row.put("fromStage",requestedStage);
            records.saveDropout(row);
        }
        // Daily drafts are committed in one batch by DailyReportDraftService. Direct people corrections refresh closed reports here.
        if (peopleEdit && (touchesReport || !peopleOnlyStage && !peopleOnlyMilestones)) {
            changedDays.add(day);
            for (var changedDay:changedDays) daily.refreshConfirmed(grant,key,changedDay,java.util.Set.of(Long.toString(id)));
        }
        return Long.toString(id);
    }
}
