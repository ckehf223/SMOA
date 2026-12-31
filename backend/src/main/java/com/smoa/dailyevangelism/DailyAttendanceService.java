package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Collectors;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.access.AccessGrant;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.dailyevangelism.DailyEvangelismData.Employee;
import com.smoa.permission.DistrictKey;
import com.smoa.program.ProgramAction;

/** The date selects a roster. Exclusions belong to the district and employee across report dates. */
@Service
public class DailyAttendanceService {
    public record Member(String regionCode, String districtCode, String employeeId, String name,
            String className, boolean excluded) {}
    public record Change(String regionCode, String districtCode, String employeeId, Boolean excluded) {}
    public record Request(String date, List<Change> changes) {}

    private final DailyEvangelismService daily;
    private final DailyEvangelismRepository records;

    DailyAttendanceService(DailyEvangelismService daily, DailyEvangelismRepository records) {
        this.daily = daily;
        this.records = records;
    }

    private List<DailyEvangelismData.DistrictOption> districts(AccessGrant grant,LocalDate day) {
        DailyEvangelismService.require(grant, ProgramAction.WRITE);
        if (!grant.superAdmin()) {
            throw ApiException.forbidden("ATTENDANCE_ADMIN_REQUIRED", "관리자만 출결 제외 명단을 관리할 수 있습니다.");
        }
        return daily.districts(grant,day).stream()
                .filter(area -> DailyEvangelismService.writable(grant, DailyEvangelismService.key(area))).toList();
    }

    private List<Employee> roster(DistrictKey key, LocalDate day) {
        return records.roster(key, day).stream().filter(member -> !"지역장".equals(member.titleName())).toList();
    }

    @Transactional(readOnly = true)
    public List<Member> list(AccessGrant grant, String date) {
        var day = DailyEvangelismRules.date(date, false);
        var areas = districts(grant,day);
        var result = new ArrayList<Member>();
        for (var area : areas) {
            var key = DailyEvangelismService.key(area);
            var excluded = records.attendanceExclusions(key);
            for (var member : roster(key, day)) {
                result.add(new Member(key.regionCode(), key.districtCode(), Long.toString(member.id()),
                        member.name(), member.className(), excluded.contains(member.id())));
            }
        }
        return List.copyOf(result);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void save(AccessGrant grant, Request input) {
        var day = DailyEvangelismRules.date(input.date(), false);
        var areas = districts(grant,day);
        if (input.changes() == null || input.changes().isEmpty() || input.changes().size() > 2_000) throw invalid();
        var byDistrict = new TreeMap<DistrictKey, Map<Long, Boolean>>();
        for (var change : input.changes()) {
            if (change == null || change.excluded() == null) throw invalid();
            var key = DailyEvangelismService.key(DailyEvangelismService.district(areas, change.regionCode(), change.districtCode()));
            var id = DailyEvangelismRules.id(change.employeeId());
            if (byDistrict.computeIfAbsent(key, ignored -> new LinkedHashMap<>()).put(id, change.excluded()) != null) throw invalid();
        }
        // Lock in a stable order and merge only changed IDs. Validate all districts before persisting any.
        var updates = new LinkedHashMap<DistrictKey, Set<Long>>();
        byDistrict.forEach((key, changes) -> {
            records.lockDistrict(key);
            var roster = roster(key, day).stream().map(Employee::id).collect(Collectors.toSet());
            if (!roster.containsAll(changes.keySet())) throw invalid();
            var prior = records.attendanceExclusions(key);
            var next = new HashSet<>(prior);
            changes.forEach((id, excluded) -> {
                if (excluded) next.add(id);
                else next.remove(id);
            });
            if (!prior.equals(next)) updates.put(key, next);
        });
        var stamp = AuditStamp.current();
        updates.forEach((key, ids) -> records.saveAttendanceExclusions(key, ids, stamp));
    }

    private static ApiException invalid() {
        return ApiException.badRequest("INVALID_ATTENDANCE_EXCLUSION", "출결 제외 명단의 일자와 구역, 구성원을 확인해 주세요.");
    }
}
