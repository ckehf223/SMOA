package com.smoa.organization;

import static com.smoa.organization.BusinessService.key;
import static com.smoa.organization.BusinessService.optional;
import static com.smoa.organization.BusinessService.text;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.HashSet;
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
import com.smoa.dailyevangelism.DailyEvangelismService;
import com.smoa.config.LibraryContext;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.organization.BusinessService.Filters;
import com.smoa.organization.persistence.BusinessMapper;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.ScopeType;
import com.smoa.program.ProgramAction;
import com.smoa.callingsheet.RoundEntry;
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
    private final DailyEvangelismService daily;

    public BusinessWriteService(BusinessMapper mapper, BusinessService read, RecordsMapper records,
            RecordRepository history, LibraryContext library, ScopeEnforcer enforcer, DailyEvangelismService daily) {
        this.mapper = mapper;
        this.read = read;
        this.records = records;
        this.history = history;
        this.library = library;
        this.enforcer = enforcer;
        this.daily = daily;
    }

    public record MemberInput(String name, String code, String regionCode, String districtCode, String className,
            String title, String job, String status, String useInd, String version, LocalDate effectiveFrom,
            LocalDate effectiveTo, LocalDate originalEffectiveFrom) {
    }

    public record CodeInput(String groupCode, String code, String name, Integer sortOrder, String version) {}

    public Map<String, String> saveCode(String group, String code, CodeInput input, boolean editing) {
        if (group == null || code == null || !group.matches("[A-Za-z0-9_-]{1,60}")
                || !code.matches("[A-Za-z0-9_-]{1,60}")) {
            throw ApiException.badRequest("INVALID_CODE", "그룹과 코드는 영문·숫자·하이픈·밑줄로 입력해 주세요.");
        }
        if (input.sortOrder() == null || input.sortOrder() < 0) {
            throw ApiException.badRequest("INVALID_CODE_ORDER", "표시 순서는 0 이상의 정수로 입력해 주세요.");
        }
        if ("CA01".equalsIgnoreCase(group) && ("6".equals(code) || RoundEntry.sameDay(input.name()))
                && !RoundEntry.SAME_DAY_CODE.equals(code)) {
            throw ApiException.badRequest("SAME_DAY_CODE_REQUIRED", "당일콜링은 CA01의 001 코드를 사용해 주세요.");
        }
        records.lockBusinessWrites(library.id(), AuditStamp.current());
        var row = new LinkedHashMap<String, Object>();
        row.put("group", group);
        row.put("code", code);
        row.put("name", required(input.name(), 100, "코드명"));
        row.put("sortOrder", input.sortOrder());
        row.put("version", input.version());
        row.put("stamp", AuditStamp.current());
        try {
            checkRows(editing ? mapper.updateCode(row) : mapper.insertCode(row));
        } catch (DuplicateKeyException error) {
            throw ApiException.conflict("CODE_EXISTS", "이 그룹에 같은 코드가 이미 있습니다.");
        }
        return Map.of("groupCode", group, "code", code);
    }

    public Map<String, String> deleteCode(AccessGrant grant, String group, String code, String version) {
        if (grant.scope().type() != ScopeType.ALL
                || !grant.canAll("codes", ProgramAction.ACCESS, ProgramAction.READ, ProgramAction.WRITE))
            throw ApiException.forbidden("CODE_DELETE_SCOPE", "전체 구역 범위와 공통코드 편집 권한이 필요합니다.");
        if (group == null || code == null || !group.matches("[A-Za-z0-9_-]{1,60}")
                || !code.matches("[A-Za-z0-9_-]{1,60}") || version == null || !version.matches("[a-fA-F0-9]{64}"))
            throw ApiException.badRequest("INVALID_CODE", "삭제할 코드와 조회 정보를 확인해 주세요.");
        group = group.toUpperCase(java.util.Locale.ROOT);
        records.lockBusinessWrites(library.id(), AuditStamp.current());
        var row = new LinkedHashMap<String, Object>();
        row.put("group", group); row.put("code", code); row.put("version", version);
        var current = mapper.selectCodeForUpdate(row);
        if (current == null) throw ApiException.notFound("공통코드를 찾을 수 없습니다.");
        if (!version.equals(text(current, "version"))) checkRows(0);
        if ("CA01".equals(group) && RoundEntry.DEFAULT_CODES.contains(code))
            throw ApiException.conflict("REQUIRED_CODE", "기본 콜링 차수는 삭제할 수 없습니다.");
        row.put("name", current.get("name"));
        if (mapper.countCodeReferences(row) > 0)
            throw ApiException.conflict("CODE_IN_USE", "업무 자료에서 사용 중인 코드입니다. 참조 자료를 먼저 정리해 주세요.");
        checkRows(mapper.deleteCode(row));
        return Map.of("groupCode", group, "code", code);
    }

    public Map<String, String> saveMember(AccessGrant grant, String id, MemberInput input) {
        var arguments = begin(grant, memberId(id));
        arguments.put("rosterSort", read.hasRosterSort());
        if (id != null && input.originalEffectiveFrom() != null) {
            arguments.put("exactMembership", rosterDate(input.originalEffectiveFrom()));
        }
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
        if (input.effectiveFrom() != null || input.effectiveTo() != null) {
            return saveDatedMembership(arguments, current, input);
        }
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

    private static String rosterDate(LocalDate date) {
        if (date == null || date.getYear() < 1000 || date.getYear() > 9999) {
            throw ApiException.badRequest("INVALID_MEMBERSHIP_DATE", "사용 시작일과 종료일을 확인해 주세요.");
        }
        return date.format(BusinessService.ROSTER_DATE);
    }

    private Map<String, String> saveDatedMembership(Map<String, Object> row, Map<String, Object> current, MemberInput input) {
        String start = rosterDate(input.effectiveFrom());
        String end = rosterDate(input.effectiveTo());
        if (end.compareTo(start) < 0) {
            throw ApiException.badRequest("INVALID_MEMBERSHIP_DATE", "사용 종료일은 시작일보다 빠를 수 없습니다.");
        }
        row.put("newEffectiveFrom", start);
        row.put("newEffectiveTo", end);
        if (!current.isEmpty() && mapper.countMembershipOverlap(row) != 0) {
            throw ApiException.conflict("MEMBERSHIP_OVERLAP", "같은 구성원의 다른 소속 기간과 겹칩니다.");
        }
        boolean moving = !current.isEmpty() && (!Objects.equals(current.get("regionCode"), row.get("newRegion"))
                || !Objects.equals(current.get("districtCode"), row.get("newDistrict"))
                || (!Objects.equals(current.get("className"), row.get("className"))
                    && start.compareTo(text(current, "effectiveFrom")) > 0));
        if (!current.isEmpty() && !moving) {
            checkRows(mapper.updateMember(row));
        } else {
            if (moving) {
                if (start.compareTo(text(current, "effectiveFrom")) <= 0) {
                    throw ApiException.badRequest("MOVE_DATE_REQUIRED", "새 소속 시작일은 기존 소속 시작일보다 늦어야 합니다.");
                }
                if (text(current, "effectiveTo").compareTo(start) >= 0) {
                    updateMembershipEnd(row, dayBefore(start));
                }
            }
            row.put("memberAsOf", start);
            row.put("memo", current.get("memo"));
            row.put("rosterSortNo", current.get("rosterSortNo"));
            checkRows(mapper.insertMember(row));
        }
        return Map.of("id", text(row, "id"));
    }

    public record MemberUsage(String useInd, LocalDate applyOn, LocalDate originalEffectiveFrom, String version) {}

    public void changeMemberUsage(AccessGrant grant, String id, MemberUsage input) {
        boolean enable = "Y".equals(input.useInd());
        if (!enable && !"N".equals(input.useInd())) {
            throw ApiException.badRequest("INVALID_USE_IND", "사용 여부를 확인해 주세요.");
        }
        String date = rosterDate(input.applyOn());
        String original = rosterDate(input.originalEffectiveFrom());
        var row = begin(grant, memberId(id));
        row.put("memberAsOf", date);
        row.put("rosterSort", read.hasRosterSort());
        // Resolve the membership again on the requested date within the writer's scope.
        var current = memberRevision(row, input.version());
        if (!original.equals(text(current, "effectiveFrom")) || enable == BusinessService.activeMember(current)) {
            throw ApiException.conflict("MEMBERSHIP_CHANGED", "적용일의 소속이나 사용 상태가 다릅니다. 해당 날짜로 다시 조회해 주세요.");
        }
        if (!enable) {
            endMembership(row, current);
            return;
        }

        String end = membershipEnd(current);
        row.put("newEffectiveFrom", date);
        row.put("newEffectiveTo", end);
        if (mapper.countMembershipOverlap(row) != 0) {
            throw ApiException.conflict("MEMBERSHIP_OVERLAP", "같은 구성원의 다른 소속 기간과 겹칩니다.");
        }
        if (dayBefore(date).equals(text(current, "effectiveTo"))) {
            updateMembershipEnd(row, end);
            return;
        }
        // A real break in service must remain visible on historical rosters.
        row.put("code", current.get("storedCode"));
        row.put("newRegion", current.get("regionCode"));
        row.put("newDistrict", current.get("districtCode"));
        for (String key : List.of("name", "className", "title", "job", "memo", "rosterSortNo")) {
            row.put(key, current.get(key));
        }
        checkRows(mapper.insertMember(row));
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
        String date = text(arguments, "memberAsOf");
        if (date.compareTo(text(current, "effectiveFrom")) <= 0) {
            throw ApiException.conflict("MEMBERSHIP_STARTS_TODAY", "사용 시작일 다음 날부터 해제할 수 있습니다.");
        }
        updateMembershipEnd(arguments, dayBefore(date));
    }

    private void updateMembershipEnd(Map<String, Object> arguments, String end) {
        arguments.put("revisedEnd", end);
        checkRows(mapper.updateMembershipEnd(arguments));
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

    public record GoalBatchInput(String regionCode, String districtCode, String className, boolean allDistricts,
            boolean allClasses, LocalDate from, LocalDate to, Map<String, JsonNode> targets) {}

    public record PreviousGoalInput(String regionCode, String districtCode, String className, boolean allDistricts,
            boolean allClasses, boolean classMode, LocalDate from, LocalDate to) {}

    public Map<String, Integer> copyPreviousGoalPeriods(AccessGrant grant, PreviousGoalInput input) {
        if (input.from() == null || input.to() == null || input.from().isAfter(input.to())
                || input.from().minusDays(7).getYear() < 1000 || input.to().getYear() > 9999) {
            throw ApiException.badRequest("INVALID_DATE_RANGE", "지난주 목표를 복사할 시작일과 종료일을 확인해 주세요.");
        }
        if (!input.allDistricts() && !input.allClasses() || !input.classMode() && input.allClasses()) {
            throw ApiException.badRequest("INVALID_GOAL_SCOPE", "복사할 전체 구역 또는 전체 반을 선택해 주세요.");
        }
        DistrictKey selected = input.allDistricts() ? null : requiredGoalDistrict(input.regionCode(), input.districtCode());
        if (selected != null && !enforcer.visible(grant, selected)) {
            throw ApiException.forbidden("OUT_OF_SCOPE", "접근할 수 없는 구역입니다.");
        }
        String selectedClass = input.classMode() && !input.allClasses() ? required(input.className(), 20, "반") : null;
        var arguments = begin(grant, null);
        LocalDate priorFrom = input.from().minusDays(7);
        LocalDate priorTo = input.to().minusDays(7);
        var sourceQuery = new LinkedHashMap<>(arguments);
        sourceQuery.put("from", priorFrom.toString());
        sourceQuery.put("to", priorTo.toString());
        sourceQuery.put("className", selectedClass);
        String exactFrom = priorFrom.format(BusinessService.ROSTER_DATE);
        String exactTo = priorTo.format(BusinessService.ROSTER_DATE);
        String goalType = input.classMode() ? "BAN" : "GU";
        var seen = new HashSet<List<String>>();
        int updated = 0;
        for (var source : mapper.selectGoals(sourceQuery)) {
            if (!goalType.equals(text(source, "goalType")) || !exactFrom.equals(text(source, "from"))
                    || !exactTo.equals(text(source, "to"))) continue;
            String region = text(source, "regionCode");
            String district = text(source, "districtCode");
            String className = text(source, "className");
            if (selected != null && !selected.equals(key(region, district))
                    || selectedClass != null && !selectedClass.equals(className)) continue;
            boolean classGoal = !className.isBlank();
            if (input.classMode() != classGoal || !hasTargets(source)) continue;
            if (!seen.add(List.of(region, district, className))) throw duplicateGoalPeriod();
            var item = new LinkedHashMap<>(arguments);
            goalDestination(grant, item, region, district, className, input.from(), input.to());
            if (storeCopiedGoal(item, existingGoalTargets(source), true)) updated++;
        }
        return Map.of("matched", seen.size(), "updated", updated);
    }

    private static Map<String, Long> existingGoalTargets(Map<String, Object> row) {
        var values = new LinkedHashMap<String, Long>();
        for (GoalStage stage : GoalStage.values()) {
            Long value = stage.target(row);
            if (value != null) values.put(stage.name(), value);
        }
        return values;
    }

    private boolean storeCopiedGoal(Map<String, Object> item, Map<String, Long> targets, boolean skipUnchanged) {
        var matches = mapper.selectMatchingGoalPeriods(item);
        if (matches.size() > 1) throw duplicateGoalPeriod();
        var destination = matches.isEmpty() ? null : matches.getFirst();
        var existing = destination == null ? Map.<String, Long>of() : existingGoalTargets(destination);
        var merged = new LinkedHashMap<>(existing);
        merged.putAll(targets);
        if (skipUnchanged && merged.equals(existing)) return false;
        item.put("targets", merged);
        if (destination == null) {
            checkRows(mapper.insertGoal(item));
        } else {
            item.put("id", text(destination, "id"));
            item.put("version", text(destination, "version"));
            checkRows(mapper.updateGoalPeriod(item));
        }
        return true;
    }

    public Map<String, Integer> copyGoalPeriods(AccessGrant grant, GoalBatchInput input) {
        var targets = goalTargets(input.targets());
        if (targets.isEmpty()) throw ApiException.badRequest("EMPTY_GOAL_PERIOD", "복사할 단계 목표를 입력해 주세요.");
        if (!input.allDistricts() && !input.allClasses()) {
            throw ApiException.badRequest("INVALID_GOAL_SCOPE", "복사할 전체 범위를 선택해 주세요.");
        }
        var districts = input.allDistricts()
                ? read.districts(grant).stream().filter(d -> Boolean.TRUE.equals(d.get("active")))
                    .map(d -> new DistrictKey(text(d, "regionCode"), text(d, "districtCode"))).toList()
                : List.of(requiredGoalDistrict(input.regionCode(), input.districtCode()));
        var classes = input.allClasses() ? read.displayCodes("PS02").keySet().stream()
                .filter(code -> !code.equals("0B")).toList() : List.of(Objects.toString(input.className(), ""));
        if (districts.isEmpty() || classes.isEmpty()) {
            throw ApiException.badRequest("INVALID_GOAL_SCOPE", "복사할 구역 또는 반이 없습니다.");
        }
        var arguments = begin(grant, null);
        int count = 0;
        for (DistrictKey district : districts) {
            for (String className : classes) {
                var item = new LinkedHashMap<>(arguments);
                goalDestination(grant, item, district.regionCode(), district.districtCode(), className, input.from(), input.to());
                storeCopiedGoal(item, targets, false);
                count++;
            }
        }
        return Map.of("updated", count);
    }

    private static DistrictKey requiredGoalDistrict(String region, String district) {
        if (!DistrictKey.valid(region, district)) {
            throw ApiException.badRequest("INVALID_DISTRICT", "복사할 구역을 선택해 주세요.");
        }
        return new DistrictKey(region, district);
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
            var reportDistrict = checkActivityVersion(grant, arguments, id, input.version());
            checkRows(mapper.updateRegionalRecord(arguments));
            daily.refreshConfirmed(grant,reportDistrict,LocalDate.parse(id.substring(0,8),BusinessService.ROSTER_DATE));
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
        daily.requireEditable(grant,district(member),rosterDay);
        arguments.put("activityDay", day);
        arguments.put("activityEmployee", employee);
        try {
            checkRows(mapper.insertRegionalRecord(arguments));
        } catch (DuplicateKeyException error) {
            throw ApiException.conflict("ACTIVITY_DUPLICATE", "이 구성원의 해당 일자 활동이 이미 등록되었습니다. 새로 조회해 주세요.");
        }
        daily.refreshConfirmed(grant,district(member),rosterDay);
        return Map.of("id", day + ":" + employee);
    }

    public void deleteActivity(AccessGrant grant, String id, String version) {
        var arguments = begin(grant, id);
        if (RegionalActivityStore.legacyId(id)) {
            read.regionalActivityStore().modifyMonth(grant, id, version, null, (AuditStamp) arguments.get("stamp"));
            return;
        }
        var reportDistrict = checkActivityVersion(grant, arguments, id, version);
        checkRows(mapper.deleteRegionalRecord(arguments));
        daily.refreshConfirmed(grant,reportDistrict,LocalDate.parse(id.substring(0,8),BusinessService.ROSTER_DATE));
    }

    private DistrictKey checkActivityVersion(AccessGrant grant, Map<String, Object> arguments, String id, String version) {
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
        var reportDistrict=district(current);
        daily.requireEditable(grant,reportDistrict,LocalDate.parse(day,BusinessService.ROSTER_DATE));
        arguments.put("version", version);
        return reportDistrict;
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
