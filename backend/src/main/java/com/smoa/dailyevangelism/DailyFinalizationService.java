package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import com.smoa.access.AccessGrant;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.permission.ScopeType;
import com.smoa.program.ProgramAction;

@Service
public class DailyFinalizationService {
    public record District(String regionCode,String districtCode,String name,boolean confirmed,boolean writable,
            LocalDate latestConfirmedDate) {}
    public record Region(String regionCode,String name,boolean finalized,List<District> districts,boolean writable,
            LocalDate latestConfirmedDate) {}
    public record Status(LocalDate date,List<Region> regions) {}
    public record Request(String date,String regionCode) {}
    private final DailyEvangelismRepository records;
    private final DailyEvangelismService daily;
    private final DailyReportDraftService drafts;
    DailyFinalizationService(DailyEvangelismRepository records,DailyEvangelismService daily,DailyReportDraftService drafts) {
        this.records=records;this.daily=daily;this.drafts=drafts;
    }

    @Transactional(readOnly=true)
    public Status status(AccessGrant grant,String date) {
        DailyEvangelismService.require(grant,ProgramAction.READ);
        var day=DailyEvangelismRules.date(date,true);
        var writeScope=grant.scopeFor(DailyEvangelismRules.PROGRAM,ProgramAction.WRITE);
        var groups=new LinkedHashMap<String,java.util.ArrayList<DailyEvangelismData.DistrictOption>>();
        daily.districts(grant,day).forEach(d->groups.computeIfAbsent(d.regionCode(),k->new java.util.ArrayList<>()).add(d));
        return new Status(day,groups.entrySet().stream().map(g->{
            var region=g.getKey();
            var latestFinalization=records.latestRegionalFinalization(region,false);
            var districts=g.getValue().stream().map(d->{
                var key=DailyEvangelismService.key(d);
                var latest=DailyEvangelismService.laterDate(latestFinalization,records.latestDistrictConfirmation(key,false));
                return new District(d.regionCode(),d.districtCode(),d.name(),records.readConfirmation(key,day),
                        writeScope.allows(key) && !DailyEvangelismService.beforeLatestConfirmation(day,latest),latest);
            }).toList();
            var latest=districts.stream().map(District::latestConfirmedDate).filter(java.util.Objects::nonNull)
                    .max(LocalDate::compareTo).orElse(latestFinalization);
            return new Region(region,g.getValue().getFirst().regionName(),records.isFinalized(region,day),districts,
                    grant.superAdmin() && writeScope.type()==ScopeType.ALL && !DailyEvangelismService.beforeLatestConfirmation(day,latest),latest);
        }).toList());
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public synchronized Status cancelDistrict(AccessGrant grant,DailyEvangelismData.ConfirmRequest input) {
        DailyEvangelismService.require(grant,ProgramAction.WRITE);
        var writer=grant.forProgram(DailyEvangelismRules.PROGRAM,ProgramAction.WRITE);
        var day=DailyEvangelismRules.date(input.date(),false);
        var selected=DailyEvangelismService.district(daily.districts(writer,day),input.regionCode(),input.districtCode());
        var key=DailyEvangelismService.key(selected);records.lockDistrict(key);
        daily.requireCurrentReport(key,day);
        if(records.isFinalized(selected.regionCode(),day))
            throw ApiException.conflict("REPORT_FINALIZED","최종 확정된 일보입니다. 관리자가 최종 확정을 취소한 뒤 구역 확정을 취소할 수 있습니다.");
        records.cancelConfirmation(key,day,AuditStamp.current());
        return status(grant,input.date());
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public synchronized Status finalizeRegion(AccessGrant grant,Request input,boolean finalized) {
        DailyEvangelismService.requireReportAdmin(grant);
        DailyEvangelismService.require(grant,ProgramAction.WRITE);
        var writer=grant.forProgram(DailyEvangelismRules.PROGRAM,ProgramAction.WRITE);
        if(writer.scope().type()!=ScopeType.ALL) throw ApiException.forbidden("REPORT_REGION_SCOPE","전체 구역 권한이 필요합니다.");
        var day=DailyEvangelismRules.date(input.date(),false);
        var districts=daily.districts(writer,day).stream().filter(d->d.regionCode().equals(input.regionCode()))
            .sorted(Comparator.comparing(DailyEvangelismData.DistrictOption::districtCode)).toList();
        if(districts.isEmpty()) throw ApiException.badRequest("INVALID_REGION","최종 확정할 지역을 선택해 주세요.");
        // All district writers take these same locks; cancellation and finalization cannot pass each other.
        var keys=districts.stream().map(DailyEvangelismService::key).toList();
        keys.forEach(records::lockDistrict);
        var latest=records.latestRegionalFinalization(input.regionCode(),true);
        for(var key:keys) {
            latest=DailyEvangelismService.laterDate(latest,records.latestDistrictConfirmation(key,true));
        }
        DailyEvangelismService.requireCurrentReport(day,latest);
        if(finalized) for(var district:districts) {
            var key=DailyEvangelismService.key(district);
            if(!records.isConfirmed(key,day) || !records.draft(key,day).isEmpty())
                drafts.confirmForFinalization(writer,new DailyEvangelismData.ConfirmRequest(input.date(),district.regionCode(),district.districtCode()));
        }
        records.setFinalized(input.regionCode(),day,finalized,AuditStamp.current());
        return status(grant,input.date());
    }
}
