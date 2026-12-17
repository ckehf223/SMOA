package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.crypto.ContactCrypto.ContactCryptoException;
import com.smoa.crypto.ContactVault;
import com.smoa.permission.DistrictKey;
import com.smoa.program.ProgramAction;
import com.smoa.dailyevangelism.DailyHoldData.*;

/** Keeps the original finding intact. A held original remains suppressed after a separate resubmission. */
@Service
@Profile({"local","prod"})
public class DailyHoldService {
    private final DailyHoldMapper mapper;
    private final DailyEvangelismRepository records;
    private final DailyEvangelismService daily;
    private final DailyReportDraftService drafts;
    private final ObjectMapper json;
    private final ContactVault vault;
    private final String library;

    public DailyHoldService(DailyHoldMapper mapper,DailyEvangelismRepository records,DailyEvangelismService daily,
            DailyReportDraftService drafts,ObjectMapper json,ContactVault vault,LibraryContext library) {
        this.mapper=mapper;this.records=records;this.daily=daily;this.drafts=drafts;
        this.json=json;this.vault=vault;this.library=library.id();
    }

    /** Server-only source. Never return this record from an API or include it in logs. */
    public record Source(String holdId,String key,Header header,Map<String,String> form) {
        public Source { form=Map.copyOf(form); }
        @Override public String toString() { return "DailyHoldSource[protected]"; }
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public Item hold(AccessGrant grant,String personId,Submit input) {
        DailyEvangelismService.require(grant,ProgramAction.WRITE);
        if (input==null || personId==null || !personId.matches("-?[1-9][0-9]{0,17}")) throw invalid();
        var day=DailyEvangelismRules.date(input.date(),false);
        var pair=allowed(grant,input.regionCode(),input.districtCode());
        String requestId=uuid(input.requestId());
        String reason=reason(input.reason());
        long id=Long.parseLong(personId);
        String key=id>0 ? "HLD1_"+personId : "HLD1_DRAFT_"+requestId;
        records.lockDeletionWrites();
        records.lockDistrict(pair);
        String existing=mapper.lock(query(key));
        if (existing!=null) {
            var header=header(key,existing);
            var detail=open(key,header);
            if ("HELD".equals(header.state()) && Objects.equals(detail.requestId(),requestId) && header.personId().equals(personId)
                    && header.holdDate().equals(day.toString()) && pair.equals(pair(header))) return item(key,header,detail,grant);
            throw ApiException.conflict("TARGET_ALREADY_HELD","이미 보류 처리한 신규 건입니다. 보류 목록을 확인해 주세요.");
        }
        daily.requireEditable(grant,pair,day);
        if (records.deletionRequests().stream().anyMatch(r -> r.personId().equals(personId) && pair.equals(new DistrictKey(r.regionCode(),r.districtCode()))
                && (id>0 || r.date().equals(day)) && "PENDING".equals(r.status())))
            throw ApiException.conflict("DELETE_REQUEST_PENDING","삭제 검토 중인 대상자는 보류할 수 없습니다.");
        var snapshot=drafts.snapshotForHold(grant,personId,input);
        String applicationId=null;
        List<String> sheetIds=List.of();
        var form=new HashMap<>(snapshot.form());
        if (id>0) {
            sheetIds=records.verifiedUnlinkedSheetIds(id).stream().map(Object::toString).distinct().sorted().toList();
            var params=query(key);params.put("personId",id);params.put("draftCode",draftCode(pair,day));
            params.put("confirmedCode","DR1_"+draftCode(pair,day).substring(4));
            var conflicts=mapper.conflicts(params);
            if (conflicts==null) throw unavailable();
            if (count(conflicts,"progressions")>0 || count(conflicts,"calls")>0 || count(conflicts,"sheetProgress")>0)
                throw ApiException.conflict("HOLD_TARGET_PROGRESS","단계 진행이나 통화 이력이 있는 대상자는 신규 보류할 수 없습니다.");
            if (count(conflicts,"otherDrafts")>0)
                throw ApiException.conflict("HOLD_OTHER_DRAFT","다른 일보에 작성 중인 변경이 있습니다. 해당 변경을 정리한 뒤 보류해 주세요.");
            if (count(conflicts,"otherConfirmedReports")>0)
                throw ApiException.conflict("HOLD_OTHER_CONFIRMED_REPORT","이 대상자가 포함된 다른 확정 일보가 있습니다. 해당 일보의 확정을 먼저 취소한 뒤 보류해 주세요.");
            var lineage=applicationLineage(params);
            applicationId=lineage.applicationId();
            if (lineage.source()!=null) form.put("_resubmissionSource",lineage.source());
        }
        var stamp=AuditStamp.current();
        var history=List.of(event(grant,stamp,"HOLD",reason,null,null));
        var detail=new Detail(snapshot.target().name(),reason,requestId,input.revision(),Map.copyOf(form),snapshot.originalForm(),history);
        var head=new Header("HELD",personId,day.toString(),pair.regionCode(),pair.districtCode(),applicationId,
                UUID.randomUUID().toString(),true,null,sheetIds);
        head=sealed(key,head,detail);
        var params=query(key);params.put("value",encode(head));params.put("stamp",stamp);
        if (mapper.insert(params)!=1) throw unavailable();
        // Both removal and the sealed snapshot are committed together; original PERSON/SHEET/log rows are untouched.
        drafts.removeForHold(grant,personId,input);
        daily.refreshConfirmed(grant,pair,day);
        return item(key,head,detail,grant);
    }

    @Transactional(readOnly=true)
    public ListView list(AccessGrant grant,String region,String district) {
        DailyEvangelismService.require(grant,ProgramAction.READ);
        var pair=allowed(grant,region,district);
        var params=query(null);params.put("regionCode",pair.regionCode());params.put("districtCode",pair.districtCode());
        var items=new ArrayList<Item>();
        for (var row:mapper.list(params)) {
            String key=Objects.toString(row.get("code"),"");
            var head=header(key,Objects.toString(row.get("value"),""));
            if (!pair.equals(pair(head)) || !head.state().equals("HELD")) throw unavailable();
            items.add(item(key,head,open(key,head),grant));
        }
        for (var row:mapper.pendingApplications(params)) {
            String applicationId=uuid(Objects.toString(row.get("applicationId"),""));
            items.add(new Item("QAPP_"+applicationId,Objects.toString(row.get("personId"),""),applicationId,
                    DailyEvangelismService.safe(Objects.toString(row.get("name"),"")),Objects.toString(row.get("date"),""),
                    "관리자승인 대기중",Objects.toString(row.get("revision"),""),false,"QUALIFICATION_PENDING"));
        }
        return new ListView(List.copyOf(items));
    }

    @Transactional(readOnly=true)
    public Source sourceForResubmit(AccessGrant grant,String holdId) {
        requireResubmit(grant);
        var head=read(holdId,false);
        if ("DELETED".equals(head.state())) throw stale();
        allowed(grant,head.regionCode(),head.districtCode());
        requireResubmit(grant,head);
        return new Source(holdId,holdId,head,open(holdId,head).form());
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public void delete(AccessGrant grant,String holdId,Delete input) {
        DailyEvangelismService.require(grant,ProgramAction.WRITE);
        if (input==null || input.revision()==null) throw invalid();
        var write=grant.forProgram("dailyEvangelism",ProgramAction.WRITE);
        var head=read(holdId,false);
        if (!write.scope().allows(pair(head))) throw ApiException.forbidden("OUT_OF_SCOPE","해당 구역의 보류 건을 삭제할 수 없습니다.");
        var source=lockForResubmit(write,holdId,input.revision());
        var stamp=AuditStamp.current();
        close(source,"DELETED",event(grant,stamp,"DELETE","",null,null),stamp);
    }

    /** Caller must create the new target and mark this hold in the same transaction. */
    @Transactional(propagation=Propagation.MANDATORY)
    public Source lockForResubmit(AccessGrant grant,String holdId,String expectedRevision) {
        requireResubmit(grant);
        records.lockDeletionWrites();
        var before=read(holdId,false);
        var pair=allowed(grant,before.regionCode(),before.districtCode());
        requireResubmit(grant,before);
        records.lockDistrict(pair);
        var head=read(holdId,true);
        if (!pair.equals(pair(head)) || !Objects.equals(head.revision(),expectedRevision)) throw stale();
        requireResubmit(grant,head);
        if (!"HELD".equals(head.state())) throw ApiException.conflict("HOLD_ALREADY_RESUBMITTED","이미 재상신한 보류 건입니다.");
        return new Source(holdId,holdId,head,open(holdId,head).form());
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public void markResubmitted(Source source,String cycleId,String newPersonId,String why,AuditStamp stamp) {
        if (source==null || cycleId==null || newPersonId==null || !newPersonId.matches("[1-9][0-9]{0,17}")) throw invalid();
        close(source,"RESUBMITTED",new Event(stamp.utcNow().toInstant(ZoneOffset.UTC).toString(),stamp.userId(),stamp.userName(),
                "RESUBMIT",reason(why,1000),cycleId,newPersonId),stamp);
    }

    private void close(Source source,String state,Event event,AuditStamp stamp) {
        var head=read(source.key(),true);
        if (!Objects.equals(head.revision(),source.header().revision()) || !"HELD".equals(head.state())) throw stale();
        var detail=open(source.key(),head);
        var history=new ArrayList<>(detail.history());
        history.add(event);
        var nextDetail=new Detail(detail.name(),detail.reason(),detail.requestId(),detail.sourceRevision(),
                detail.form(),detail.originalForm(),List.copyOf(history));
        var next=new Header(state,head.personId(),head.holdDate(),head.regionCode(),head.districtCode(),
                head.applicationId(),UUID.randomUUID().toString(),true,null,head.sheetIds());
        next=sealed(source.key(),next,nextDetail);
        var params=query(source.key());params.put("revision",head.revision());params.put("value",encode(next));params.put("stamp",stamp);
        if (mapper.update(params)!=1) throw stale();
    }

    private Header read(String key,boolean lock) {
        if (!validKey(key)) throw ApiException.notFound("보류 건을 찾을 수 없습니다.");
        String value=lock?mapper.lock(query(key)):mapper.read(query(key));
        if (value==null) throw ApiException.notFound("보류 건을 찾을 수 없습니다.");
        return header(key,value);
    }
    private Header header(String key,String value) {
        try {
            var h=json.readValue(value,Header.class);
            if (!validKey(key) || h.personId()==null || !h.personId().matches("-?[1-9][0-9]{0,17}")
                    || h.state()==null || !List.of("HELD","RESUBMITTED","DELETED").contains(h.state()) || !h.suppressOriginalFinding()
                    || h.sheetIds().stream().anyMatch(id->!id.matches("[1-9][0-9]{0,18}"))
                    || !DistrictKey.valid(h.regionCode(),h.districtCode()) || h.revision()==null || h.detail()==null
                    || (Long.parseLong(h.personId())>0 && !key.equals("HLD1_"+h.personId()))
                    || (Long.parseLong(h.personId())<0 && !key.startsWith("HLD1_DRAFT_"))) throw unavailable();
            LocalDate.parse(h.holdDate());
            return h;
        } catch (JsonProcessingException|java.time.DateTimeException|IllegalArgumentException invalid) { throw unavailable(); }
    }
    private Detail open(String key,Header header) {
        try {
            var detail=json.readValue(vault.openText(header.detail(),aad(key,header)),Detail.class);
            if (detail.form()==null || detail.originalForm()==null || detail.history()==null || detail.requestId()==null) throw unavailable();
            return detail;
        } catch (JsonProcessingException|ContactCryptoException invalid) { throw unavailable(); }
    }
    private Header sealed(String key,Header h,Detail detail) {
        return new Header(h.state(),h.personId(),h.holdDate(),h.regionCode(),h.districtCode(),h.applicationId(),
                h.revision(),true,vault.sealText(encode(detail),aad(key,h)),h.sheetIds());
    }
    private Item item(String key,Header h,Detail detail,AccessGrant grant) {
        return new Item(key,h.personId(),h.applicationId(),DailyEvangelismService.safe(detail.name()),h.holdDate(),
                DailyEvangelismService.safe(detail.reason()),h.revision(),"HELD".equals(h.state()) && canResubmit(grant,h));
    }
    private DistrictKey allowed(AccessGrant grant,String region,String district) {
        return DailyEvangelismService.key(DailyEvangelismService.district(daily.districts(grant),region,district));
    }
    private static DistrictKey pair(Header h) { return new DistrictKey(h.regionCode(),h.districtCode()); }
    private Map<String,Object> query(String key) {
        var result=new HashMap<String,Object>();result.put("storageKey",library);if (key!=null) result.put("code",key);return result;
    }
    private String aad(String key,Header h) {
        return "SMOA:v1:DAILY_HOLD:"+library.length()+":"+library+":"+key+":"+h.regionCode().length()+":"
                +h.regionCode()+h.districtCode()+":"+h.holdDate()+":"+h.personId()+":DETAIL";
    }
    private String encode(Object value) {
        try { return json.writeValueAsString(value); }
        catch (JsonProcessingException invalid) { throw unavailable(); }
    }
    private record Lineage(String applicationId,String source) {}
    private Lineage applicationLineage(Map<String,Object> params) {
        var applications=mapper.applications(params);
        if (applications.size()>1) throw ambiguous();
        if (!applications.isEmpty()) return new Lineage(uuid(applications.getFirst()),null);
        var sheets=mapper.applicationSheets(params);
        if (sheets.size()>1) throw ambiguous();
        if (sheets.isEmpty()) return new Lineage(null,null);
        var sheet=sheets.getFirst();String cycleId=uuid(Objects.toString(sheet.get("applicationId"),""));
        try {
            String clear=vault.openText(Objects.toString(sheet.get("detail"),""),
                    "SMOA:v1:CALLING_SHEET:application:"+cycleId+":APPLICATION_DETAIL_ENC");
            var answers=json.readTree(clear);var provenance=answers.path("_resubmission");
            if (!provenance.isObject()) throw unavailable();
            var origin=provenance.path("originApplicationId");
            if (!origin.isNull() && !origin.isMissingNode()) {
                String id=uuid(origin.asText());var check=query(null);check.put("applicationId",id);
                if (!mapper.applicationExists(check)) throw unavailable();
                return new Lineage(id,null);
            }
            String source=provenance.path("source").asText("");
            if (!source.startsWith("HOLD_") || !validKey(source.substring(5))) throw unavailable();
            return new Lineage(null,source);
        } catch (JsonProcessingException|ContactCryptoException invalid) { throw unavailable(); }
    }
    private static String draftCode(DistrictKey pair,LocalDate day) {
        String identity=pair.regionCode().length()+":"+pair.regionCode()+pair.districtCode();
        return "DD1_"+org.apache.commons.codec.digest.DigestUtils.sha256Hex(identity)+"_"+day.toString().replace("-","");
    }
    private static long count(Map<String,Object> values,String key) {
        Object value=values.get(key);return value instanceof Number n?n.longValue():Long.parseLong(Objects.toString(value,"0"));
    }
    private static String uuid(String raw) {
        try { if (raw!=null && UUID.fromString(raw).toString().equals(raw)) return raw; }
        catch (IllegalArgumentException invalid) { /* Return the same non-sensitive validation message. */ }
        throw invalid();
    }
    private static String reason(String raw) {
        return reason(raw,500);
    }
    private static String reason(String raw,int max) {
        String value=raw==null?"":raw.strip();
        if (value.length()>max) throw invalid();return value;
    }
    private static boolean validKey(String key) {
        if (key==null) return false;
        if (key.matches("HLD1_[1-9][0-9]{0,17}")) return true;
        if (!key.startsWith("HLD1_DRAFT_")) return false;
        try { return uuid(key.substring("HLD1_DRAFT_".length())).equals(key.substring("HLD1_DRAFT_".length())); }
        catch (ApiException invalid) { return false; }
    }
    private static Event event(AccessGrant grant,AuditStamp stamp,String action,String reason,String cycleId,String personId) {
        return new Event(stamp.utcNow().toInstant(ZoneOffset.UTC).toString(),grant.accountId(),
                grant.account()==null?"":grant.account().displayName(),action,reason,cycleId,personId);
    }
    private static boolean canResubmit(AccessGrant grant) {
        return grant.canAll("dailyEvangelism",ProgramAction.ACCESS,ProgramAction.READ,ProgramAction.WRITE)
                || grant.canAll("applicationReview",ProgramAction.ACCESS,ProgramAction.READ,ProgramAction.WRITE);
    }
    private static boolean canResubmit(AccessGrant grant,Header head) {
        boolean dailyWrite=grant.canAll("dailyEvangelism",ProgramAction.ACCESS,ProgramAction.READ,ProgramAction.WRITE)
                && grant.scopeFor("dailyEvangelism",ProgramAction.WRITE).allows(pair(head));
        return head.applicationId()==null || head.applicationId().isBlank()
                ? dailyWrite
                : dailyWrite || grant.canAll("applicationReview",ProgramAction.ACCESS,ProgramAction.READ,ProgramAction.WRITE)
                    && grant.scopeFor("applicationReview",ProgramAction.WRITE).allows(pair(head));
    }
    private static void requireResubmit(AccessGrant grant,Header head) {
        if (!canResubmit(grant,head)) throw ApiException.forbidden("RESUBMIT_ACCESS_DENIED","수동 보류 건은 전도일보 수정 권한이 필요합니다.");
    }
    private static void requireResubmit(AccessGrant grant) {
        if (!canResubmit(grant)) throw ApiException.forbidden("RESUBMIT_ACCESS_DENIED","재상신 권한을 확인해 주세요.");
    }
    private static ApiException invalid() { return ApiException.badRequest("INVALID_HOLD_REQUEST","보류 일자·대상자·사유·요청 정보를 확인해 주세요."); }
    private static ApiException ambiguous() { return ApiException.conflict("HOLD_SOURCE_AMBIGUOUS","연결된 신청서가 여러 건입니다. 관리자가 원본 연결을 확인해 주세요."); }
    private static ApiException stale() { return ApiException.conflict("HOLD_CHANGED","보류 상태가 변경되었습니다. 다시 조회해 주세요."); }
    private static ApiException unavailable() { return new ApiException(HttpStatus.SERVICE_UNAVAILABLE,"HOLD_UNAVAILABLE","보류 원본을 안전하게 확인할 수 없습니다."); }
}
