package com.smoa.analysis;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

import com.smoa.access.AccessGrant;
import com.smoa.analysis.AnalysisData.Activity;
import com.smoa.analysis.AnalysisData.Filter;
import com.smoa.analysis.AnalysisData.Finding;
import com.smoa.analysis.AnalysisData.Rows;
import com.smoa.common.ApiException;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.program.ProgramAction;
import com.smoa.records.ActivityField;
import com.smoa.records.PersonField;
import com.smoa.records.RecordRepository;
import com.smoa.records.RecordRepository.ActivityQuery;
import com.smoa.records.RecordRepository.PeopleQuery;
import com.smoa.reference.ReferenceRepository;
import com.smoa.scope.ScopeEnforcer;
import com.smoa.settings.SystemSettingsService;

@Service
class AnalysisService {
    static final String FINDINGS = "findingStats";
    static final String DIAGNOSTICS = "diagnostics";
    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final int MEMORY_PAGE_SIZE = 200;

    record DistrictOption(String regionCode, String districtCode, String name) {}

    private final ObjectProvider<DatabaseAnalysis> database;
    private final RecordRepository records;
    private final ScopeEnforcer enforcer;
    private final ReferenceRepository reference;
    private final ObjectProvider<SystemSettingsService> settings;

    AnalysisService(ObjectProvider<DatabaseAnalysis> database, RecordRepository records,
            ScopeEnforcer enforcer, ReferenceRepository reference, ObjectProvider<SystemSettingsService> settings) {
        this.database = database;
        this.records = records;
        this.enforcer = enforcer;
        this.reference = reference;
        this.settings = settings;
    }

    List<DistrictOption> diagnosticDistricts(AccessGrant grant, String anchor, String kind) {
        require(grant, DIAGNOSTICS, ProgramAction.READ);
        return districts(grant, DIAGNOSTICS, diagnosticPeriods(grant, anchor, kind, null, LocalDate.now(SEOUL)).getFirst().to());
    }

    List<DistrictOption> districts(AccessGrant grant, String program) { return districts(grant, program, null); }

    List<DistrictOption> districts(AccessGrant grant, String program, LocalDate asOf) {
        require(grant, program, ProgramAction.READ);
        return districtNames(enforcer.effectiveScope(grant, asOf), asOf).entrySet().stream()
                .map(e -> new DistrictOption(e.getKey().regionCode(), e.getKey().districtCode(), e.getValue())).toList();
    }

    FindingAnalysis.Summary finding(AccessGrant grant, String from, String to, String region, String district, String job) {
        require(grant, FINDINGS, ProgramAction.READ);
        Filter filter = filter(date(from), date(to), region, district, true);
        job = FindingAnalysis.clean(job);
        if (job != null && job.length() > 60) throw ApiException.badRequest("INVALID_JOB", "직업 구분을 확인하세요.");
        DataScope scope = enforcer.effectiveScope(grant,filter.to());
        var accessible = new Filter(filter.from(), filter.to(), null, null, true);
        return FindingAnalysis.summarize(filter, read(scope, accessible), districtNames(scope,filter.to()), job,
                currentMembers(scope, filter.to() == null ? LocalDate.now(SEOUL) : filter.to()), records.codes());
    }

    DiagnosticsAnalysis.Summary diagnostics(AccessGrant grant, String anchor, String kind, String region, String district,
            Integer weekday) {
        require(grant, DIAGNOSTICS, ProgramAction.READ);
        LocalDate today = LocalDate.now(SEOUL);
        List<DiagnosticsAnalysis.Period> periods = diagnosticPeriods(grant, anchor, kind, weekday, today);
        Filter filter = filter(periods.getLast().from(), periods.getFirst().to(), region, district, false);
        DataScope scope = enforcer.effectiveScope(grant,filter.to());
        var scopeRows = read(scope, new Filter(filter.from(), filter.to(), null, null, false));
        return DiagnosticsAnalysis.summarize(periods, scopeRows, filter, today, districtNames(scope,filter.to()), weekday, records.codes(), currentMembers(scope, filter.to() == null ? today : filter.to()));
    }

    private List<DiagnosticsAnalysis.Period> diagnosticPeriods(AccessGrant grant, String anchor, String kind, Integer weekday, LocalDate today) {
        LocalDate selected = date(anchor);
        if (selected == null) selected = today;
        if (selected.isAfter(today)) throw ApiException.badRequest("INVALID_PERIOD", "오늘까지의 기간을 선택하세요.");
        boolean monthly = "month".equals(kind);
        if (kind != null && !kind.equals("week") && !monthly) throw ApiException.badRequest("INVALID_PERIOD", "주 또는 월을 선택하세요.");
        if (weekday != null && (weekday < 0 || weekday > 6)) throw ApiException.badRequest("INVALID_WEEKDAY", "요일을 확인하세요.");
        var config = settings.getIfAvailable();
        int weekStart = config == null ? 0 : config.read(grant).weekStart();
        return DiagnosticsAnalysis.periods(selected, today, monthly, weekStart);
    }

    private List<AnalysisData.Member> currentMembers(DataScope scope, LocalDate today) {
        var db = database.getIfAvailable();
        return db == null ? records.searchEmployees(null, scope, MEMORY_PAGE_SIZE).items().stream()
                .filter(item -> item.districtKey() != null)
                .map(item -> new AnalysisData.Member(item.id(), item.name(), item.districtKey().regionCode(),
                        item.districtKey().districtCode())).toList()
                : db.districtMembers(scope, new Filter(null, null, null, null, false), today);
    }

    VenueActivityAnalysis.Result venue(AccessGrant grant, String anchor, String kind, String region, String district, Integer weekday) {
        require(grant, DIAGNOSTICS, ProgramAction.READ);
        var today = LocalDate.now(SEOUL);
        var period = diagnosticPeriods(grant, anchor, kind, weekday, today).getFirst();
        var filter = filter(period.from(), period.to(), region, district, false);
        var scope = enforcer.effectiveScope(grant,filter.to());
        var rows = read(scope, new Filter(period.from(), period.to(), null, null, false));
        return VenueActivityAnalysis.summarize(rows, filter, today, weekday, districtNames(scope,filter.to()), records.codes(), currentMembers(scope, filter.to() == null ? today : filter.to()));
    }

    private Map<DistrictKey, String> districtNames(DataScope scope) { return districtNames(scope,null); }

    private Map<DistrictKey, String> districtNames(DataScope scope, LocalDate asOf) {
        Map<String, String> regions = new LinkedHashMap<>();
        reference.regions().forEach(region -> regions.put(region.regionCode(), region.name()));
        Map<DistrictKey, String> names = new LinkedHashMap<>();
        enforcer.districtsOn(asOf).stream().filter(d -> scope.covers(d.key())).forEach(district ->
                names.put(district.key(), regions.getOrDefault(district.key().regionCode(), district.key().regionCode()) + " / " + district.name()));
        return names;
    }

    private Rows read(DataScope scope, Filter filter) {
        if (scope.isEmptyAssignment()) return new Rows(List.of(), List.of());
        var db = database.getIfAvailable();
        return db == null ? readMemory(scope, filter) : db.read(scope, filter, filter.from(), false);
    }

    DailyWorkAnalysis.Summary daily(AccessGrant grant,String from,String to,String region,String district,int segmentLimit) {
        require(grant,"daily",ProgramAction.READ);
        var filter=filter(date(from),date(to),region,district,false);
        var scope=enforcer.effectiveScope(grant);
        var db=database.getIfAvailable();
        Rows rows=db==null?readMemory(scope,filter,true):db.read(scope,filter,filter.from(),true);
        return DailyWorkAnalysis.summarize(filter,rows,districtNames(scope,filter.to()),reference.displayCodes("PS02"),segmentLimit);
    }

    private Rows readMemory(DataScope scope, Filter filter) {
        return readMemory(scope,filter,false);
    }

    private Rows readMemory(DataScope scope, Filter filter, boolean allActivityTypes) {
        var findings = new ArrayList<Finding>();
        var activities = new ArrayList<Activity>();
        for (int offset = 0; ; offset += MEMORY_PAGE_SIZE) {
            var page = records.searchPeople(new PeopleQuery(null, filter.regionCode(), filter.districtCode(),
                    null, null, false, null, null, null, MEMORY_PAGE_SIZE, offset), scope);
            for (var person : page) {
                String classification = person.str(PersonField.CLASSIFICATION2);
                if (filter.roadOnly() && !"노방".equals(classification)) continue;
                var found = Boolean.TRUE.equals(person.values().get(PersonField.DATE_UNKNOWN)) ? null : date(person.str(PersonField.FOUND_DATE));
                var manpik = date(person.str(PersonField.MANPIK_DATE));
                if (!filter.includes(found) && (filter.roadOnly() || !filter.includes(manpik))) continue;
                findings.add(new Finding(found, time(person.str(PersonField.FOUND_TIME)), person.str(PersonField.REGION_CODE),
                        person.str(PersonField.DISTRICT_CODE), person.str(PersonField.PLACE), classification, manpik,
                        date(person.str(PersonField.FIND_A_DATE)), person.str(PersonField.INTRODUCER_ID),
                        person.str(PersonField.INTRODUCER_NAME) == null ? person.str(PersonField.WORKER) : person.str(PersonField.INTRODUCER_NAME),
                        person.str(PersonField.CLASS_NAME), person.str(PersonField.EMPLOYMENT),
                        person.values().get(PersonField.AGE) instanceof Number n ? n.intValue() : null,
                        person.str(PersonField.GENDER), person.str(PersonField.RESIDENCE)));
            }
            if (page.size() < MEMORY_PAGE_SIZE) break;
        }
        for (int offset = 0; ; offset += MEMORY_PAGE_SIZE) {
            var page = records.searchActivities(new ActivityQuery(null, null, filter.regionCode(), filter.districtCode(),
                    filter.from() == null ? null : filter.from().minusDays(1).toString(), filter.to() == null ? null : filter.to().toString(),
                    MEMORY_PAGE_SIZE, offset), scope);
            for (var row : page) {
                var classification = row.str(ActivityField.CLASSIFICATION2);
                if (!allActivityTypes && classification != null && !classification.equals("노방")) continue;
                activities.add(new Activity(date(row.date()), time(row.str(ActivityField.START_TIME)), time(row.str(ActivityField.END_TIME)),
                        row.str(ActivityField.REGION_CODE), row.str(ActivityField.DISTRICT_CODE), row.str(ActivityField.WORKER_ID),
                        row.str(ActivityField.WORKER_CODE), row.str(ActivityField.WORKER), null, row.str(ActivityField.PLACE),
                        row.str(ActivityField.MEMO), classification, null, row.str(ActivityField.CLASS_NAME),
                        row.str(ActivityField.SESSION_KEY)));
            }
            if (page.size() < MEMORY_PAGE_SIZE) break;
        }
        return new Rows(findings, activities);
    }

    private static Filter filter(LocalDate from, LocalDate to, String region, String district, boolean roadOnly) {
        region = FindingAnalysis.clean(region);
        district = FindingAnalysis.clean(district);
        if ((region != null || district != null) && !DistrictKey.valid(region, district)) {
            throw ApiException.badRequest("INVALID_DISTRICT", "지역과 구역을 함께 선택하세요.");
        }
        if (from != null && to != null && (from.isAfter(to) || from.plusYears(10).isBefore(to))) {
            throw ApiException.badRequest("INVALID_PERIOD", "조회 기간은 시작일부터 10년 이내로 지정하세요.");
        }
        return new Filter(from, to, region, district, roadOnly);
    }

    private static LocalTime time(String value) {
        return value == null || value.isBlank() ? null : LocalTime.parse(value);
    }

    private static LocalDate date(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            LocalDate date = LocalDate.parse(value);
            if (date.getYear() >= 1900 && date.getYear() <= 2200) return date;
        } catch (DateTimeException ignored) {
            // 아래에서 입력값을 노출하지 않는 검증 오류를 반환한다.
        }
        throw ApiException.badRequest("INVALID_PERIOD", "날짜를 확인하세요.");
    }

    static void require(AccessGrant grant, String program, ProgramAction action) {
        if (!grant.can(program, action)) throw ApiException.forbidden("ACTION_DENIED", "이 동작에 대한 권한이 없습니다.");
    }
}
