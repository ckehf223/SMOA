package com.smoa.organization;

import java.text.Normalizer;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.organization.persistence.BusinessMapper;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.ScopeType;
import com.smoa.program.ProgramAction;
import com.smoa.reference.ReferenceRepository;
import com.smoa.scope.ScopeEnforcer;
import com.smoa.settings.SystemSettingsService;

/** Site settings and imported month-only entries. Dated entries stay in LOCAL_ACTIVE_LOG. */
@Service
@Profile({"local", "prod"})
public class RegionalActivityStore {
    private static final String RULES_KEY = "REGIONAL_ACTIVITY_RULES_V1";
    private static final String MONTH_PREFIX = "REGIONAL_ACTIVITY_MONTH_";
    private static final String PROGRAM = "regionalActivity";
    private static final RuleView EMPTY_RULES = new RuleView("", "", "default", false);
    private final BusinessMapper mapper;
    private final RecordsMapper records;
    private final LibraryContext library;
    private final ReferenceRepository reference;
    private final ScopeEnforcer enforcer;
    private final SystemSettingsService settings;
    private final ObjectMapper json;

    public RegionalActivityStore(BusinessMapper mapper, RecordsMapper records, LibraryContext library,
            ReferenceRepository reference, ScopeEnforcer enforcer, SystemSettingsService settings, ObjectMapper json) {
        this.mapper = mapper;
        this.records = records;
        this.library = library;
        this.reference = reference;
        this.enforcer = enforcer;
        this.settings = settings;
        this.json = json;
    }

    public record RuleView(String excludedText, String aliasesText, String revision, boolean writable) {}

    public record RuleInput(String excludedText, String aliasesText, String revision) {}

    public record StoredEntry(String memberName, String regionCode, String districtCode, String regionName,
            String districtName, String className, int status, String version) {}

    public record StoredMonth(Map<String, StoredEntry> members) {}

    public record Rules(Map<DistrictKey, Map<String, String>> aliases, Map<DistrictKey, Set<String>> excluded) {
        public String displayName(DistrictKey district, String name) {
            return district == null ? name : aliases.getOrDefault(district, Map.of()).getOrDefault(normalize(name), name);
        }

        public boolean hides(DistrictKey district, String name) {
            return district != null && excluded.getOrDefault(district, Set.of()).contains(normalize(displayName(district, name)));
        }
    }

    @Transactional(readOnly = true)
    public RuleView viewRules(AccessGrant grant) {
        if (grant.scope().type() != ScopeType.ALL
                || !grant.canAll(PROGRAM, ProgramAction.ACCESS, ProgramAction.READ)) {
            throw ApiException.forbidden("ACTIVITY_RULES_SCOPE", "전체 구역의 활동 기록을 조회할 권한이 필요합니다.");
        }
        var stored = loadRules();
        return new RuleView(stored.excludedText(), stored.aliasesText(), stored.revision(), writable(grant));
    }

    @Transactional
    public RuleView saveRules(AccessGrant grant, RuleInput input) {
        if (!writable(grant)) {
            throw ApiException.forbidden("ACTIVITY_RULES_SCOPE", "전체 구역 범위와 지역활동기록 편집 권한이 필요합니다.");
        }
        String excluded = Objects.toString(input.excludedText(), "").strip();
        String aliases = Objects.toString(input.aliasesText(), "").strip();
        compile(excluded, aliases, true);
        var stamp = AuditStamp.current();
        records.lockBusinessWrites(library.id(), stamp);
        var previous = loadRules();
        if (!previous.revision().equals(input.revision())) {
            throw ApiException.conflict("ACTIVITY_RULES_CONFLICT", "다른 사용자가 설정을 변경했습니다. 다시 조회해 주세요.");
        }
        if (previous.excludedText().equals(excluded) && previous.aliasesText().equals(aliases)) return viewRules(grant);
        var next = new RuleView(excluded, aliases, UUID.randomUUID().toString(), true);
        save(RULES_KEY, "지역활동기록 활동자 제외·이름 통합", next, stamp);
        return next;
    }

    private static boolean writable(AccessGrant grant) {
        return grant.scopeFor(PROGRAM, ProgramAction.WRITE).type() == ScopeType.ALL && grant.canAll(PROGRAM, ProgramAction.ACCESS, ProgramAction.READ, ProgramAction.WRITE);
    }

    private RuleView loadRules() {
        return parse(mapper.selectRegionalActivitySetting(library.id(), RULES_KEY), RuleView.class, EMPTY_RULES);
    }

    public Rules readRules() {
        var input = loadRules();
        if (input.excludedText().isEmpty() && input.aliasesText().isEmpty()) return new Rules(Map.of(), Map.of());
        return compile(input.excludedText(), input.aliasesText(), false);
    }

    int weekStart(AccessGrant grant) {
        return settings.read(grant).weekStart();
    }

    private Rules compile(String excluded, String aliases, boolean strictDistrict) {
        var labels = new HashMap<String, Set<DistrictKey>>();
        var regions = new HashMap<String, String>();
        reference.regions().forEach(row -> regions.put(row.regionCode(), row.name()));
        reference.districts().forEach(row -> {
            registerLabel(labels, row.name(), row.key());
            registerLabel(labels, regions.getOrDefault(row.key().regionCode(), row.key().regionCode()) + "/" + row.name(), row.key());
        });
        var exclusions = new HashMap<DistrictKey, Set<String>>();
        var sourceAliases = new HashMap<DistrictKey, Map<String, String>>();
        var aliasesRows = ruleRows(aliases, "이름 통합", List.of("구역", "이전이름", "현재이름"));
        for (var values : aliasesRows) {
            DistrictKey district = district(labels, values.getFirst(), strictDistrict);
            if (district == null) continue;
            var edges = sourceAliases.computeIfAbsent(district, ignored -> new LinkedHashMap<>());
            if (edges.putIfAbsent(normalize(values.get(1)), values.get(2)) != null) {
                throw invalidRules("같은 구역의 이전 이름은 한 번만 입력해 주세요.");
            }
        }
        var finalAliases = new HashMap<DistrictKey, Map<String, String>>();
        sourceAliases.forEach((district, edges) -> finalAliases.put(district, resolveAliases(edges)));
        for (var values : ruleRows(excluded, "활동자 제외", List.of("구역", "이름"))) {
            DistrictKey district = district(labels, values.getFirst(), strictDistrict);
            if (district == null) continue;
            var set = exclusions.computeIfAbsent(district, ignored -> new HashSet<>());
            var name = normalize(values.get(1));
            set.add(normalize(finalAliases.getOrDefault(district, Map.of()).getOrDefault(name, name)));
        }
        return new Rules(finalAliases, exclusions);
    }

    private static void registerLabel(Map<String, Set<DistrictKey>> labels, String name, DistrictKey district) {
        labels.computeIfAbsent(normalize(name), ignored -> new HashSet<>()).add(district);
    }

    private static DistrictKey district(Map<String, Set<DistrictKey>> labels, String name, boolean strict) {
        var matches = labels.getOrDefault(normalize(name), Set.of());
        if (matches.size() == 1) return matches.iterator().next();
        if (strict) throw invalidRules(matches.isEmpty() ? "명부에 있는 구역명을 입력해 주세요."
                : "같은 이름의 구역은 지역/구역 형식으로 입력해 주세요.");
        return null;
    }

    private static List<List<String>> ruleRows(String text, String label, List<String> headings) {
        if (text.length() > 500_000) throw invalidRules(label + "은 500000자 이내로 입력해 주세요.");
        var result = new ArrayList<List<String>>();
        var lines = text.split("\\R");
        for (int i = 0; i < lines.length; i++) {
            var line = lines[i].strip();
            if (line.isEmpty()) continue;
            var columns = line.contains("\t") ? line.split("\t", -1) : line.contains("|")
                    ? line.replaceAll("^\\||\\|$", "").split("\\|", -1)
                    : line.replaceAll("\\s*(?:→|->)\\s*", " ").split("\\s+", -1);
            var cells = java.util.Arrays.stream(columns).map(String::strip).toList();
            if (cells.size() == headings.size() && (cells.stream().map(RegionalActivityStore::normalize).toList().equals(headings)
                    || cells.stream().allMatch(cell -> cell.matches(":?-+:?")))) continue;
            if (cells.size() != headings.size() || cells.stream().anyMatch(cell -> cell.isEmpty() || cell.length() > 100)) {
                throw invalidRules(label + " " + (i + 1) + "행에 " + String.join("·", headings) + "을 입력해 주세요.");
            }
            result.add(cells);
        }
        return result;
    }

    private static Map<String, String> resolveAliases(Map<String, String> edges) {
        var resolved = new HashMap<String, String>();
        for (String first : edges.keySet()) {
            var seen = new HashSet<String>();
            var key = first;
            String last = null;
            while (edges.containsKey(key) && !resolved.containsKey(key)) {
                if (!seen.add(key)) throw invalidRules("순환하는 이름 통합은 저장할 수 없습니다.");
                last = edges.get(key);
                var next = normalize(last);
                if (next.equals(key)) break;
                key = next;
            }
            if (resolved.containsKey(key)) last = resolved.get(key);
            for (var input : seen) resolved.put(input, last);
        }
        return resolved;
    }

    private static String normalize(String value) {
        return Normalizer.normalize(Objects.toString(value, ""), Normalizer.Form.NFC).replaceAll("(?U)\\s+", "");
    }

    private static ApiException invalidRules(String message) {
        return ApiException.badRequest("INVALID_ACTIVITY_RULES", message);
    }

    static boolean legacyId(String id) {
        return id != null && id.matches("M[0-9]{6}:[1-9][0-9]{0,18}");
    }

    static LocalDate rosterDate(YearMonth month, LocalDate today) {
        if (YearMonth.from(today).equals(month)) return today;
        return month.atEndOfMonth();
    }

    List<Map<String, Object>> monthRows(AccessGrant grant, YearMonth first, YearMonth last) {
        var scope = enforcer.effectiveScope(grant);
        var result = new ArrayList<Map<String, Object>>();
        for (var setting : mapper.selectRegionalActivityMonths(library.id(), first == null ? null : monthKey(first),
                last == null ? null : monthKey(last))) {
            var key = BusinessService.text(setting, "configCode");
            if (!key.matches(MONTH_PREFIX + "[0-9]{6}")) continue;
            var month = parseMonth(key.substring(MONTH_PREFIX.length()));
            var data = parse(BusinessService.text(setting, "configValue"), StoredMonth.class, new StoredMonth(Map.of()));
            data.members().forEach((id, member) -> {
                if (allows(scope, member)) result.add(toRow(month, id, member));
            });
        }
        return result;
    }

    private static Map<String, Object> toRow(YearMonth month, String id, StoredEntry row) {
        var result = new LinkedHashMap<String, Object>();
        result.put("id", "M" + month.toString().replace("-", "") + ":" + id);
        result.put("memberId", id);
        result.put("memberName", row.memberName());
        result.put("className", row.className());
        result.put("regionCode", row.regionCode());
        result.put("districtCode", row.districtCode());
        result.put("regionName", row.regionName());
        result.put("districtName", row.districtName());
        result.put("status", row.status());
        result.put("date", null);
        result.put("month", month.toString());
        result.put("version", row.version());
        return result;
    }

    String saveMonth(AccessGrant grant, YearMonth month, String memberId, Map<String, Object> roster, int status, AuditStamp stamp) {
        var scope = enforcer.effectiveScope(grant);
        var values = monthEntries(month);
        var row = new StoredEntry(BusinessService.text(roster, "name"), BusinessService.text(roster, "regionCode"),
                BusinessService.text(roster, "districtCode"), BusinessService.text(roster, "regionName"),
                BusinessService.text(roster, "districtName"), BusinessService.text(roster, "classLabel"), status, UUID.randomUUID().toString());
        if (!allows(scope, row)) throw ApiException.notFound("자료를 찾을 수 없습니다.");
        if (values.containsKey(memberId)) throw ApiException.conflict("ACTIVITY_DUPLICATE", "이 구성원의 월별 기록이 이미 등록되었습니다.");
        values.put(memberId, row);
        save(monthKey(month), "일자 없는 월별 지역활동기록", new StoredMonth(values), stamp);
        return "M" + month.toString().replace("-", "") + ":" + memberId;
    }

    void modifyMonth(AccessGrant grant, String id, String version, Integer status, AuditStamp stamp) {
        var month = parseMonth(id.substring(1, 7));
        String member = id.substring(8);
        var scope = enforcer.effectiveScope(grant);
        var values = monthEntries(month);
        var row = values.get(member);
        if (row == null || !allows(scope, row)) throw ApiException.notFound("자료를 찾을 수 없습니다.");
        if (!row.version().equals(version)) throw ApiException.conflict("ACTIVITY_WRITE_CONFLICT", "이 기록이 변경되었습니다. 다시 조회해 주세요.");
        if (status == null) values.remove(member);
        else values.put(member, new StoredEntry(row.memberName(), row.regionCode(), row.districtCode(), row.regionName(),
                row.districtName(), row.className(), status, UUID.randomUUID().toString()));
        save(monthKey(month), "일자 없는 월별 지역활동기록", new StoredMonth(values), stamp);
    }

    private static boolean allows(DataScope scope, StoredEntry entry) {
        return DistrictKey.valid(entry.regionCode(), entry.districtCode()) && scope.allows(new DistrictKey(entry.regionCode(), entry.districtCode()));
    }

    private LinkedHashMap<String, StoredEntry> monthEntries(YearMonth month) {
        return new LinkedHashMap<>(parse(mapper.selectRegionalActivitySetting(library.id(), monthKey(month)),
                StoredMonth.class, new StoredMonth(Map.of())).members());
    }

    private static String monthKey(YearMonth month) {
        return MONTH_PREFIX + month.toString().replace("-", "");
    }

    private static YearMonth parseMonth(String compact) {
        return YearMonth.parse(BusinessService.month(compact.substring(0, 4) + "-" + compact.substring(4)));
    }

    private <T> T parse(String value, Class<T> type, T absent) {
        if (value == null || value.isBlank()) return absent;
        try {
            return json.readValue(value, type);
        } catch (JsonProcessingException error) {
            throw ApiException.conflict("ACTIVITY_SETTINGS_INVALID", "저장된 지역활동기록 설정을 확인해 주세요.");
        }
    }

    private void save(String code, String name, Object value, AuditStamp stamp) {
        try {
            mapper.saveRegionalActivitySetting(library.id(), code, name, json.writeValueAsString(value), stamp);
        } catch (JsonProcessingException error) {
            throw invalidRules("지역활동기록 설정을 저장할 수 없습니다.");
        }
    }
}
