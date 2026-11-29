package com.smoa.organization;

import static com.smoa.organization.BusinessService.key;
import static com.smoa.organization.BusinessService.optional;
import static com.smoa.organization.BusinessService.text;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;

import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.databind.JsonNode;
import com.smoa.access.AccessGrant;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.organization.BusinessService.Filters;
import com.smoa.organization.persistence.BusinessMapper;
import com.smoa.permission.DistrictKey;
import com.smoa.records.HistoryEntry;
import com.smoa.records.RecordRepository;
import com.smoa.scope.ScopeEnforcer;

@Service
@Profile({"local", "prod"})
@Transactional
public class BusinessWriteService {
    private static final Filters NO_FILTERS = new Filters(null, null, null, null, null, null,
            null, null, null, null, null, null, null, null);

    private final BusinessMapper mapper;
    private final BusinessService read;
    private final RecordsMapper records;
    private final RecordRepository history;
    private final LibraryContext library;
    private final ScopeEnforcer enforcer;

    public BusinessWriteService(BusinessMapper mapper, BusinessService read, RecordsMapper records,
            RecordRepository history, LibraryContext library, ScopeEnforcer enforcer) {
        this.mapper = mapper;
        this.read = read;
        this.records = records;
        this.history = history;
        this.library = library;
        this.enforcer = enforcer;
    }

    public record MemberInput(String name, String code, String regionCode, String districtCode, String className,
            String title, String job, String status, String useInd, String version) {
    }

    public Map<String, String> saveMember(AccessGrant grant, String id, MemberInput input) {
        var arguments = begin(grant, memberId(id));
        arguments.put("rosterSort", read.hasRosterSort());
        var current = id == null ? Map.<String, Object>of()
                : memberRevision(arguments, input.version());
        String use = Objects.requireNonNullElse(optional(input.useInd(), 1), "Y");
        if (!List.of("Y", "N").contains(use)) {
            throw ApiException.badRequest("INVALID_USE_IND", "사용 여부를 확인해 주세요.");
        }
        if ("N".equals(use)) {
            if (id == null) {
                throw ApiException.badRequest("INACTIVE_MEMBER", "새 구성원은 사용 상태로 등록해 주세요.");
            }
            endMembership(arguments, current);
            return Map.of("id", id);
        }

        var district = assign(grant, arguments, input.regionCode(), input.districtCode());
        if (district == null) {
            arguments.put("newRegion", id == null ? read.unassignedMemberRegion() : text(current, "regionCode"));
        }
        arguments.put("name", required(input.name(), 60, "이름"));
        String code = optional(input.code(), 80);
        arguments.put("code", Objects.equals(code, id) && current.get("storedCode") == null ? null : code);
        arguments.put("className", optional(input.className(), 60));
        arguments.put("title", optional(input.title(), 60));
        arguments.put("job", Objects.requireNonNullElse(optional(input.job(), 20), "0"));
        if (text(current, "effectiveFrom").equals(arguments.get("memberAsOf"))) {
            checkRows(mapper.updateMember(arguments));
        } else {
            if (BusinessService.activeMember(current)) {
                endMembership(arguments, current);
            }
            arguments.put("memo", current.get("memo"));
            arguments.put("rosterSortNo", current.get("rosterSortNo"));
            arguments.put("newEffectiveTo", membershipEnd(current));
            checkRows(mapper.insertMember(arguments));
        }
        return Map.of("id", text(arguments, "id"));
    }

    public void archiveMember(AccessGrant grant, String id, String version) {
        var arguments = begin(grant, memberId(id));
        endMembership(arguments, memberRevision(arguments, version));
    }

    private Map<String, Object> memberRevision(Map<String, Object> arguments, String version) {
        var current = checkVersion(arguments, mapper::selectOrganizationMembers, version);
        arguments.put("effectiveFrom", current.get("effectiveFrom"));
        return current;
    }

    private void endMembership(Map<String, Object> arguments, Map<String, Object> current) {
        if (!BusinessService.activeMember(current)) {
            return;
        }
        String today = text(arguments, "memberAsOf");
        if (today.equals(text(current, "effectiveFrom"))) {
            throw ApiException.conflict("MEMBERSHIP_STARTS_TODAY", "오늘 시작된 소속은 다음 날부터 사용 해제할 수 있습니다.");
        }
        arguments.put("previousDay", dayBefore(today));
        checkRows(mapper.archiveMember(arguments));
    }

    private static String membershipEnd(Map<String, Object> current) {
        String end = BusinessService.activeMember(current) ? text(current, "effectiveTo") : "99991231";
        String next = text(current, "nextEffectiveFrom");
        return !next.isEmpty() && end.compareTo(next) >= 0 ? dayBefore(next) : end;
    }

    private static String dayBefore(String date) {
        return LocalDate.parse(date, BusinessService.ROSTER_DATE).minusDays(1).format(BusinessService.ROSTER_DATE);
    }

    public record GoalInput(String regionCode, String districtCode, String className, LocalDate from, LocalDate to,
            String stageId, String periodUnit, Long target, String version) {
    }

    public record GoalPeriodInput(String regionCode, String districtCode, String className, LocalDate from, LocalDate to,
            Map<String, JsonNode> targets, String version) {
    }

    public Map<String, String> saveGoal(AccessGrant grant, String id, GoalInput input) {
        GoalSlot source = id == null ? null : goalSlot(id);
        var arguments = begin(grant, source == null ? null : source.periodId());
        if (source != null) requireGoalVersion(arguments, source, input.version());
        goalDestination(grant, arguments, input.regionCode(), input.districtCode(), input.className(), input.from(), input.to());
        if (input.periodUnit() != null && !List.of("week", "month", "custom").contains(input.periodUnit())) {
            throw ApiException.badRequest("INVALID_PERIOD", "기간 구분을 확인해 주세요.");
        }
        GoalStage stage = GoalStage.forCode(input.stageId());
        if (stage == null) throw ApiException.badRequest("INVALID_STAGE", "목표를 설정할 단계를 선택해 주세요.");
        if (input.target() == null || input.target() < 0 || input.target() > GoalStage.MAX_TARGET) {
            throw invalidGoalTarget();
        }
        var matches = mapper.selectMatchingGoalPeriods(arguments);
        var destination = matches.isEmpty() ? null : matches.getFirst();
        if (matches.size() > 1) {
            destination = matches.stream().filter(row -> source != null && source.stage() == stage
                    && source.periodId().equals(text(row, "id"))).findFirst()
                    .orElseThrow(() -> ApiException.conflict("GOAL_DUPLICATE", "같은 조직과 기간의 목표가 중복 등록되어 있습니다."));
        }
        String destinationId;
        if (destination == null) {
            arguments.put("targets", Map.of(stage.name(), input.target()));
            checkRows(mapper.insertGoal(arguments));
            destinationId = text(arguments, "newGoalId");
        } else {
            destinationId = text(destination, "id");
            boolean samePeriod = source != null && destinationId.equals(source.periodId());
            if (stage.target(destination) != null && !(samePeriod && source.stage() == stage)) {
                throw ApiException.conflict("GOAL_DUPLICATE", "같은 구역·반·기간·단계에 이미 목표가 있습니다.");
            }
            updateGoalCell(arguments, new GoalSlot(destinationId, stage), text(destination, "version"),
                    input.target(), samePeriod && source.stage() != stage ? source.stage() : null);
        }
        if (source != null && !destinationId.equals(source.periodId())) {
            updateGoalCell(arguments, source, input.version(), null, null);
        }
        return Map.of("id", destinationId + "-" + stage.name());
    }

    public Map<String, String> saveGoalPeriod(AccessGrant grant, String id, GoalPeriodInput input) {
        String periodId = memberId(id);
        var targets = goalTargets(input.targets());
        if (periodId == null && targets.isEmpty()) {
            throw ApiException.badRequest("EMPTY_GOAL_PERIOD", "목표를 한 단계 이상 입력해 주세요.");
        }
        var arguments = begin(grant, periodId);
        goalDestination(grant, arguments, input.regionCode(), input.districtCode(), input.className(), input.from(), input.to());
        arguments.put("targets", targets);
        var matches = mapper.selectMatchingGoalPeriods(arguments);
        if (matches.size() > 1) throw duplicateGoalPeriod();
        var destination = matches.isEmpty() ? null : matches.getFirst();
        if (periodId != null) {
            if (destination == null || !periodId.equals(text(destination, "id"))) {
                throw ApiException.notFound("자료를 찾을 수 없습니다.");
            }
            if (!text(destination, "version").equals(input.version())) checkRows(0);
        } else if (destination != null && hasTargets(destination)) {
            throw duplicateGoalPeriod();
        }

        if (destination == null) {
            checkRows(mapper.insertGoal(arguments));
            return Map.of("id", text(arguments, "newGoalId"));
        }
        String destinationId = text(destination, "id");
        arguments.put("id", destinationId);
        arguments.put("version", text(destination, "version"));
        checkRows(mapper.updateGoalPeriod(arguments));
        return Map.of("id", destinationId);
    }

    private static Map<String, Long> goalTargets(Map<String, JsonNode> entries) {
        if (entries == null) {
            throw ApiException.badRequest("INVALID_TARGETS", "단계별 목표를 입력해 주세요.");
        }
        var values = new LinkedHashMap<String, Long>();
        entries.forEach((code, value) -> {
            if (GoalStage.forCode(code) == null) {
                throw ApiException.badRequest("INVALID_STAGE", "목표를 입력한 단계를 확인해 주세요.");
            }
            if (value == null || value.isNull()) return;
            if (!value.isIntegralNumber() || !value.canConvertToLong()
                    || value.longValue() < 0 || value.longValue() > GoalStage.MAX_TARGET) {
                throw invalidGoalTarget();
            }
            values.put(code, value.longValue());
        });
        return values;
    }

    private static ApiException invalidGoalTarget() {
        return ApiException.badRequest("INVALID_TARGET", "목표는 0부터 9,999,999,999,999까지의 정수로 입력해 주세요.");
    }

    private static ApiException duplicateGoalPeriod() {
        return ApiException.conflict("GOAL_DUPLICATE", "같은 구역·반·기간에 목표가 이미 있습니다. 새로 조회해 주세요.");
    }

    private static boolean hasTargets(Map<String, Object> row) {
        for (GoalStage stage : GoalStage.values()) {
            if (stage.target(row) != null) return true;
        }
        return false;
    }

    private void goalDestination(AccessGrant grant, Map<String, Object> arguments,
            String regionCode, String districtCode, String selectedClass, LocalDate from, LocalDate to) {
        var district = assign(grant, arguments, optional(regionCode, 30), optional(districtCode, 30));
        if (from == null || to == null || from.isAfter(to) || from.getYear() < 1000 || to.getYear() > 9999) {
            throw ApiException.badRequest("INVALID_DATE_RANGE", "유효한 시작일과 종료일을 입력해 주세요.");
        }
        String className = optional(selectedClass, 20);
        if (district == null && className == null) {
            throw ApiException.badRequest("INVALID_GOAL_SCOPE", "목표 구역 또는 반을 입력해 주세요.");
        }
        arguments.put("className", className);
        arguments.put("startDate", from.format(BusinessService.ROSTER_DATE));
        arguments.put("endDate", to.format(BusinessService.ROSTER_DATE));
        arguments.put("goalType", className == null ? "GU" : "BAN");
    }

    public void deleteGoal(AccessGrant grant, String id, String version) {
        GoalSlot goal = goalSlot(id);
        var arguments = begin(grant, goal.periodId());
        requireGoalVersion(arguments, goal, version);
        updateGoalCell(arguments, goal, version, null, null);
    }

    private void requireGoalVersion(Map<String, Object> arguments, GoalSlot goal, String version) {
        arguments.put("lockGoal", true);
        var row = find(arguments, mapper::selectGoals);
        if (goal.stage().target(row) == null) throw ApiException.notFound("자료를 찾을 수 없습니다.");
        if (!text(row, "version").equals(version)) checkRows(0);
    }

    private void updateGoalCell(Map<String, Object> arguments, GoalSlot goal, String version, Long target, GoalStage clear) {
        arguments.put("id", goal.periodId());
        arguments.put("stageId", goal.stage().name());
        arguments.put("clearStage", clear == null ? null : clear.name());
        arguments.put("version", version);
        arguments.put("target", target);
        checkRows(mapper.updateGoal(arguments));
    }

    private record GoalSlot(String periodId, GoalStage stage) {}

    private static GoalSlot goalSlot(String id) {
        String[] parts = id.split("-", -1);
        GoalStage stage = parts.length == 2 ? GoalStage.forCode(parts[1]) : null;
        if (stage == null) throw ApiException.notFound("자료를 찾을 수 없습니다.");
        return new GoalSlot(memberId(parts[0]), stage);
    }

    public record ActivityInput(String memberId, LocalDate date, String month, Integer status, String version) {
    }

    public Map<String, String> saveActivity(AccessGrant grant, String id, ActivityInput input) {
        if (input.status() == null || input.status() < 1 || input.status() > 4) {
            throw ApiException.badRequest("INVALID_ACTIVITY_STATUS", "활동 상태를 확인해 주세요.");
        }
        var arguments = begin(grant, id);
        arguments.put("activityCode", "AT" + input.status());
        if (id != null) {
            if (RegionalActivityStore.legacyId(id)) {
                read.regionalActivityStore().modifyMonth(grant, id, input.version(), input.status(), (AuditStamp) arguments.get("stamp"));
                return Map.of("id", id);
            }
            checkActivityVersion(arguments, id, input.version());
            checkRows(mapper.updateRegionalRecord(arguments));
            return Map.of("id", id);
        }
        YearMonth undated = input.date() == null && input.month() != null
                ? YearMonth.parse(BusinessService.month(input.month())) : null;
        LocalDate rosterDay = undated == null ? input.date()
                : RegionalActivityStore.rosterDate(undated, LocalDate.now(BusinessService.SEOUL));
        if (rosterDay == null || rosterDay.getYear() < 1000 || rosterDay.getYear() > 9999) {
            throw ApiException.badRequest("INVALID_DATE", "날짜별 활동일을 지정해 주세요.");
        }
        String day = rosterDay.format(BusinessService.ROSTER_DATE);
        String employee = memberId(required(input.memberId(), 19, "구성원"));
        arguments.put("memberAsOf", day);
        arguments.put("regionalRosterFallback", true);
        arguments.put("id", employee);
        var member = find(arguments, mapper::selectOrganizationMembers);
        if (!BusinessService.activeMember(member)) {
            throw ApiException.badRequest("INACTIVE_MEMBER", "선택한 날짜에 소속이 있는 구성원을 선택해 주세요.");
        }
        if (assign(grant, arguments, text(member, "regionCode"), text(member, "districtCode")) == null) {
            throw ApiException.badRequest("INVALID_DISTRICT", "구역이 있는 구성원을 선택해 주세요.");
        }
        if (undated != null) {
            return Map.of("id", read.regionalActivityStore().saveMonth(grant, undated, employee, member, input.status(),
                    (AuditStamp) arguments.get("stamp")));
        }
        arguments.put("activityDay", day);
        arguments.put("activityEmployee", employee);
        try {
            checkRows(mapper.insertRegionalRecord(arguments));
        } catch (DuplicateKeyException error) {
            throw ApiException.conflict("ACTIVITY_DUPLICATE", "이 구성원의 해당 일자 활동이 이미 등록되었습니다. 새로 조회해 주세요.");
        }
        return Map.of("id", day + ":" + employee);
    }

    public void deleteActivity(AccessGrant grant, String id, String version) {
        var arguments = begin(grant, id);
        if (RegionalActivityStore.legacyId(id)) {
            read.regionalActivityStore().modifyMonth(grant, id, version, null, (AuditStamp) arguments.get("stamp"));
            return;
        }
        checkActivityVersion(arguments, id, version);
        checkRows(mapper.deleteRegionalRecord(arguments));
    }

    private void checkActivityVersion(Map<String, Object> arguments, String id, String version) {
        if (id == null || !id.matches("[0-9]{8}:[1-9][0-9]{0,18}")) {
            throw ApiException.notFound("자료를 찾을 수 없습니다.");
        }
        String day = id.substring(0, 8);
        try {
            if (LocalDate.parse(day, BusinessService.ROSTER_DATE).getYear() < 1000) {
                throw ApiException.notFound("자료를 찾을 수 없습니다.");
            }
        } catch (DateTimeParseException error) {
            throw ApiException.notFound("자료를 찾을 수 없습니다.");
        }
        arguments.put("activityDay", day);
        arguments.put("activityEmployee", memberId(id.substring(9)));
        var current = find(arguments, mapper::selectRegionalRecords);
        if (district(current) == null) throw ApiException.notFound("자료를 찾을 수 없습니다.");
        if (!text(current, "version").equals(version)) checkRows(0);
        arguments.put("version", version);
    }

    private Map<String, Object> begin(AccessGrant grant, String id) {
        var stamp = AuditStamp.current();
        records.lockBusinessWrites(library.id(), stamp);
        var arguments = read.query(grant, NO_FILTERS);
        arguments.put("id", id);
        arguments.put("stamp", stamp);
        return arguments;
    }

    private DistrictKey assign(AccessGrant grant, Map<String, Object> arguments, String region, String district) {
        String regionCode = optional(region, 60);
        String districtCode = optional(district, 60);
        if ((regionCode != null || districtCode != null) && !DistrictKey.valid(regionCode, districtCode)) {
            throw ApiException.badRequest("INVALID_DISTRICT", "지역과 구역을 함께 지정해 주세요.");
        }
        DistrictKey key = regionCode == null ? null : new DistrictKey(regionCode, districtCode);
        if (!enforcer.visible(grant, key)) {
            throw ApiException.forbidden("OUT_OF_SCOPE", "접근할 수 없는 구역입니다.");
        }
        arguments.put("newRegion", regionCode);
        arguments.put("newDistrict", districtCode);
        return key;
    }

    private static DistrictKey district(Map<String, Object> row) {
        return key(text(row, "regionCode"), text(row, "districtCode"));
    }

    private static Map<String, Object> find(Map<String, Object> arguments,
            Function<Map<String, Object>, List<Map<String, Object>>> select) {
        return select.apply(arguments).stream().findFirst().orElseThrow(() -> ApiException.notFound("자료를 찾을 수 없습니다."));
    }

    private static Map<String, Object> checkVersion(Map<String, Object> arguments,
            Function<Map<String, Object>, List<Map<String, Object>>> select, String version) {
        var row = find(arguments, select);
        if (!text(row, "version").equals(version)) {
            checkRows(0);
        }
        try {
            arguments.put("version", LocalDateTime.parse(version));
        } catch (DateTimeParseException error) {
            throw ApiException.badRequest("INVALID_VERSION", "자료를 새로 조회해 주세요.");
        }
        return row;
    }

    private static void checkRows(int affected) {
        if (affected != 1) {
            throw ApiException.conflict("WRITE_CONFLICT", "다른 작업에서 자료가 변경되었습니다. 새로 조회해 주세요.");
        }
    }

    private Map<String, String> recorded(Map<String, Object> arguments, DistrictKey key, String kind, String action) {
        var stamp = (AuditStamp) arguments.get("stamp");
        String id = text(arguments, "id");
        var entry = new HistoryEntry(null, HistoryEntry.KIND_CHANGE, null, key, HistoryEntry.UPDATED,
                null, null, null, null, true, false, null, stamp.userId(), stamp.userName(),
                stamp.utcNow().atOffset(ZoneOffset.UTC).toString(), kind + "." + action, kind, id);
        history.appendHistory(entry, null, null);
        return Map.of("id", id);
    }

    private static String required(String value, int maximum, String label) {
        String result = optional(value, maximum);
        if (result == null) {
            throw ApiException.badRequest("REQUIRED_VALUE", label + " 값을 입력해 주세요.");
        }
        return result;
    }

    private static String numericId(String id) {
        if (id == null) {
            return null;
        }
        try {
            if (id.matches("[1-9][0-9]{0,19}") && Long.parseUnsignedLong(id) != 0) {
                return id;
            }
        } catch (NumberFormatException error) {
            // Oversized numeric IDs have the same response as missing records.
        }
        throw ApiException.notFound("자료를 찾을 수 없습니다.");
    }

    private static String memberId(String id) {
        String numeric = numericId(id);
        if (numeric != null && Long.parseUnsignedLong(numeric) < 0) {
            throw ApiException.notFound("자료를 찾을 수 없습니다.");
        }
        return numeric;
    }
}
