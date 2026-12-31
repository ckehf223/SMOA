package com.smoa.dailyevangelism;

import java.time.Instant;
import java.time.LocalDate;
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
import com.smoa.permission.DistrictKey;
import com.smoa.program.ProgramAction;

@Service
public class DailyDeletionService {
    private final DailyEvangelismRepository records;
    private final DailyEvangelismService daily;
    private final DailyReportDraftService drafts;

    DailyDeletionService(DailyEvangelismRepository records, DailyEvangelismService daily, DailyReportDraftService drafts) {
        this.records=records; this.daily=daily; this.drafts=drafts;
    }

    static boolean finalAdmin(AccessGrant grant) {
        return grant != null && grant.account().active() && grant.superAdmin() && grant.account().usernameKey().equals("admin");
    }

    /** District writers remove only a new, active finding-B in the selected report. */
    @Transactional(isolation=Isolation.READ_COMMITTED)
    public synchronized DailyDeletionData.View delete(AccessGrant grant,String personId,DailyDeletionData.Submit input) {
        DailyEvangelismService.require(grant,ProgramAction.WRITE);
        if(input==null) throw ApiException.badRequest("INVALID_DELETE_REQUEST","삭제할 대상자를 확인해 주세요.");
        var day=DailyEvangelismRules.date(input.date(),false);
        var selected=DailyEvangelismService.district(daily.districts(grant,day),input.regionCode(),input.districtCode());
        var district=DailyEvangelismService.key(selected);
        String reason=input.reason()==null?"":input.reason().strip();
        if(reason.length()>500) throw ApiException.badRequest("INVALID_DELETE_REASON","삭제 사유는 500자 이내로 입력해 주세요.");
        reason=com.smoa.callingsheet.PhoneMasker.mask(reason).text();
        records.lockDeletionWrites();records.lockDistrict(district);daily.requireEditable(grant,district,day);
        var target=candidate(grant,district,day,personId);
        if(input.revision()!=null&&!Objects.equals(input.revision(),target.revision())) throw DailyEvangelismService.stale();
        var request=new DailyDeletionData.Request(UUID.randomUUID().toString(),day,district.regionCode(),district.districtCode(),
                selected.regionName()+" / "+selected.name(),personId,target.name(),target.introducer(),reason,"APPROVED",
                grant.accountId(),grant.account().displayName(),Instant.now(),fingerprint(district,day,target),
                grant.accountId(),grant.account().displayName(),Instant.now(),"구역에서 직접 삭제");
        long id=Long.parseLong(personId);
        if(id<0) records.saveDraft(district,day,records.draft(district,day).stream().filter(e->e.id()!=id).toList(),AuditStamp.current());
        else records.deleteNewFinding(district,id,AuditStamp.current());
        for(var pending:records.deletionRequests()) if(pending.status().equals("PENDING")&&pending.personId().equals(personId)
                &&key(pending).equals(district)&&(id>0||pending.date().equals(day)))
            records.saveDeletionRequest(pending.reviewed("APPROVED","구역에서 직접 삭제",grant),false);
        records.saveDeletionRequest(request,true);
        daily.refreshConfirmed(grant,district,day);
        return request.view();
    }

    @Transactional(readOnly=true)
    public List<DailyDeletionData.View> list(AccessGrant grant, String status) {
        DailyEvangelismService.requireReportAdmin(grant);
        DailyEvangelismService.require(grant,ProgramAction.READ);
        if (status != null && !List.of("PENDING","APPROVED","REJECTED","ALL").contains(status))
            throw ApiException.badRequest("INVALID_DELETE_STATUS","삭제 상신 상태를 확인해 주세요.");
        var visible=daily.districts(grant).stream().map(DailyEvangelismService::key).collect(java.util.stream.Collectors.toSet());
        return records.deletionRequests().stream().filter(r -> visible.contains(key(r)))
                .filter(r -> status == null || status.equals("ALL") || status.equals(r.status()))
                .sorted(java.util.Comparator.comparing(DailyDeletionData.Request::requestedAt).reversed())
                .map(DailyDeletionData.Request::view).toList();
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public synchronized DailyDeletionData.View submit(AccessGrant grant, String personId, DailyDeletionData.Submit input) {
        DailyEvangelismService.requireReportAdmin(grant);
        DailyEvangelismService.require(grant,ProgramAction.WRITE);
        var day=DailyEvangelismRules.date(input.date(),false);
        var selected=DailyEvangelismService.district(daily.districts(grant,day),input.regionCode(),input.districtCode());
        var district=DailyEvangelismService.key(selected);
        var reason=text(input.reason(),500,"삭제 상신 사유");
        if (personId==null || !personId.matches("-?[1-9][0-9]{0,17}"))
            throw ApiException.badRequest("INVALID_TARGET_ID","대상자를 확인해 주세요.");
        records.lockDeletionWrites(); records.lockDistrict(district);
        daily.requireEditable(grant,district,day);
        if (records.deletionRequests().stream().anyMatch(r -> r.personId().equals(personId) && key(r).equals(district)
                && (Long.parseLong(personId)>0 || r.date().equals(day)) && r.status().equals("PENDING")))
            throw ApiException.conflict("DELETE_REQUEST_PENDING","이미 삭제 검토 중인 대상자입니다.");
        var target=candidate(grant,district,day,personId);
        var r=new DailyDeletionData.Request(UUID.randomUUID().toString(),day,district.regionCode(),district.districtCode(),
                selected.regionName()+" / "+selected.name(),personId,target.name(),target.introducer(),reason,"PENDING",
                grant.accountId(),grant.account().displayName(),Instant.now(),fingerprint(district,day,target),null,null,null,null);
        records.saveDeletionRequest(r,true);
        return r.view();
    }

    @Transactional(readOnly=true)
    public DailyDeletionData.Detail detail(AccessGrant grant,String id) {
        DailyEvangelismService.requireReportAdmin(grant);
        DailyEvangelismService.require(grant,ProgramAction.READ);
        var r=request(grant,id);
        boolean current=false; String message="이미 처리된 삭제 상신입니다.";
        var latest = daily.latestConfirmedDate(key(r),false);
        if (r.status().equals("PENDING") && DailyEvangelismService.beforeLatestConfirmation(r.date(),latest)) {
            message=DailyEvangelismService.historicalReportMessage(latest);
        } else if (r.status().equals("PENDING")) {
            try {
                var target=candidate(grant,key(r),r.date(),r.personId());
                current=r.fingerprint().equals(fingerprint(key(r),r.date(),target));
                message=current ? "승인하면 전도일보 신규 등록·대상자·콜링시트와 연결 콜링 기록을 제거하고 신청서 원본·동의는 보관합니다."
                        : "상신 후 대상자 또는 연결 기록이 변경됐습니다. 반려 후 다시 상신해 주세요.";
            } catch (ApiException e) { message=e.getMessage(); }
        }
        boolean canReview=finalAdmin(grant) && grant.can(DailyEvangelismRules.PROGRAM,ProgramAction.WRITE) && r.status().equals("PENDING");
        return new DailyDeletionData.Detail(r.view(),canReview,canReview&&current,message,
                records.deletionImpact(Long.parseLong(r.personId())));
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public synchronized DailyDeletionData.View review(AccessGrant grant,String id,DailyDeletionData.Review input) {
        DailyEvangelismService.require(grant,ProgramAction.WRITE);
        if (!finalAdmin(grant)) throw ApiException.forbidden("FINAL_ADMIN_REQUIRED","최종 관리자 admin만 승인하거나 반려할 수 있습니다.");
        if (!List.of("APPROVE","REJECT").contains(Objects.toString(input.decision(),"")))
            throw ApiException.badRequest("INVALID_DELETE_DECISION","승인 또는 반려를 선택해 주세요.");
        String note=input.decision().equals("REJECT") ? text(input.note(),500,"반려 사유")
                : input.note()==null||input.note().isBlank() ? "" : text(input.note(),500,"검토 의견");
        records.lockDeletionWrites();
        var r=request(grant,id); records.lockDistrict(key(r));
        if (!r.status().equals("PENDING")) throw ApiException.conflict("DELETE_REQUEST_PROCESSED","이미 처리된 삭제 상신입니다.");
        if (input.decision().equals("APPROVE")) {
            daily.requireEditable(grant,key(r),r.date());
            var target=candidate(grant,key(r),r.date(),r.personId());
            if (!r.fingerprint().equals(fingerprint(key(r),r.date(),target)))
                throw ApiException.conflict("DELETE_TARGET_CHANGED","상신 후 대상자 또는 연결 기록이 변경됐습니다. 반려 후 다시 상신해 주세요.");
            long targetId=Long.parseLong(r.personId());
            if (targetId<0) {
                var edits=records.draft(key(r),r.date()).stream().filter(e -> e.id()!=targetId).toList();
                records.saveDraft(key(r),r.date(),edits,AuditStamp.current());
            } else records.deleteNewFinding(key(r),targetId,AuditStamp.current());
        }
        var next=r.reviewed(input.decision().equals("APPROVE")?"APPROVED":"REJECTED",note,grant);
        records.saveDeletionRequest(next,false);
        if (input.decision().equals("APPROVE")) daily.refreshConfirmed(grant,key(r),r.date());
        return next.view();
    }

    private DailyDeletionData.Request request(AccessGrant grant,String id) {
        if (id==null || !id.matches("[a-f0-9-]{36}")) throw ApiException.notFound("삭제 상신을 찾을 수 없습니다.");
        var found=records.deletionRequests().stream().filter(r -> r.id().equals(id)).findFirst()
                .orElseThrow(() -> ApiException.notFound("삭제 상신을 찾을 수 없습니다."));
        DailyEvangelismService.district(daily.districts(grant),found.regionCode(),found.districtCode()); return found;
    }
    private DailyEvangelismData.Target candidate(AccessGrant grant,DistrictKey key,LocalDate day,String personId) {
        if (personId==null || !personId.matches("-?[1-9][0-9]{0,17}"))
            throw ApiException.badRequest("INVALID_TARGET_ID","대상자를 확인해 주세요.");
        var target=drafts.context(grant,day.toString(),key.regionCode(),key.districtCode()).targets().stream()
                .filter(t -> t.personId().equals(personId)).findFirst()
                .orElseThrow(() -> ApiException.notFound("해당 일보의 대상자를 찾을 수 없습니다."));
        if (!"CB".equals(target.stageCode()) || !"NEW".equals(target.reportGroup()) || !"ACTIVE".equals(target.status()))
            throw ApiException.conflict("ONLY_NEW_FIND_B","선택한 일보의 찾B 신규 건만 삭제할 수 있습니다.");
        long id=Long.parseLong(personId);
        if (id>0) {
            var original=daily.context(grant,day.toString(),key.regionCode(),key.districtCode()).targets().stream()
                    .filter(t -> t.personId().equals(personId)).findFirst().orElse(null);
            if (original==null || !"CB".equals(original.stageCode()) || !"NEW".equals(original.reportGroup()))
                throw ApiException.conflict("ONLY_NEW_FIND_B","기존 유지 대상자는 일보의 단계를 임시 변경해도 삭제할 수 없습니다.");
            var live=records.readTargetFormOn(key,id,day);
            if (live==null || !"CB".equals(live.get("stageCode")) || !Objects.toString(live.get("failDate"),"").isBlank())
                throw ApiException.conflict("DELETE_TARGET_CHANGED","현재 단계가 변경되었거나 탈락한 대상자는 삭제할 수 없습니다.");
            for (String milestone : List.of("manpikDate","findADate","habBDate","habADate","youngTtaDate","bokshinDate","cardReceivedDate","centerRegisteredDate"))
                if (!Objects.toString(live.get(milestone),"").isBlank())
                    throw ApiException.conflict("ONLY_NEW_FIND_B","다음 단계 이력이 있는 대상자는 찾B 신규 삭제를 할 수 없습니다.");
        }
        return target;
    }
    private String fingerprint(DistrictKey key,LocalDate day,DailyEvangelismData.Target target) {
        long id=Long.parseLong(target.personId());
        return DailyDeletionData.digest(List.of(target,records.draft(key,day).stream().filter(e -> e.id()==id).toList(),
                id>0 ? records.deletionFingerprint(key,id) : "draft"));
    }
    private static DistrictKey key(DailyDeletionData.Request r) { return new DistrictKey(r.regionCode(),r.districtCode()); }
    private static String text(String raw,int max,String label) {
        String value=raw==null?"":raw.strip();
        if (value.isBlank() || value.length()>max) throw ApiException.badRequest("INVALID_DELETE_REASON",label+"는 1~"+max+"자로 입력해 주세요.");
        return com.smoa.callingsheet.PhoneMasker.mask(value).text();
    }
}
