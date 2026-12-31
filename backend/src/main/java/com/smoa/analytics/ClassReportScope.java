package com.smoa.analytics;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import com.smoa.access.AccessGrant;
import com.smoa.common.ApiException;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.ScopeType;
import com.smoa.reference.ReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

/** Read-only expansion for classData only; the account/package scope is never changed. */
@Component
@Profile({"local", "prod"})
public class ClassReportScope {
    public record ClassKey(String regionCode, String code, String label, String alias) {
        boolean matches(String region, String raw) {
            return regionCode.equals(region) && matchesClass(raw);
        }
        boolean matchesClass(String raw) {
            String value = Objects.toString(raw, "").strip();
            return code.equals(value) || label.equals(value) || alias != null && alias.equals(value);
        }
    }
    public record Access(DataScope scope, List<ClassKey> classes) {
        public void requireClass(String value) {
            if (value != null && !value.isBlank() && classes != null
                    && classes.stream().noneMatch(c -> c.matchesClass(value))) {
                throw ApiException.forbidden("OUT_OF_CLASS_SCOPE", "접근할 수 없는 반입니다.");
            }
        }
        public String classFilter(String value) {
            requireClass(value);
            return value == null || classes == null ? value : classes.stream()
                    .filter(c -> c.matchesClass(value)).map(ClassKey::code).findFirst().orElse(value);
        }
        public boolean includes(String region, String raw) { return allows(classes, region, raw); }
        public AccessGrant readGrant(AccessGrant original) {
            return new AccessGrant(original.account(), original.packageId(), original.packageName(), original.packageActive(),
                    original.superAdmin(), original.permissions(), original.programs(), scope);
        }
    }
    private final AnalyticsMapper mapper;
    private final ReferenceRepository reference;
    private final ScopeEnforcer enforcer;

    public ClassReportScope(AnalyticsMapper mapper, ReferenceRepository reference, ScopeEnforcer enforcer) {
        this.mapper = mapper; this.reference = reference; this.enforcer = enforcer;
    }

    public Access resolve(AccessGrant grant, String program) { return resolve(grant,program,null); }

    public Access resolve(AccessGrant grant, String program, LocalDate asOf) {
        DataScope original = enforcer.effectiveScope(grant,asOf);
        if (!"classData".equals(program) || original.type() == ScopeType.ALL) return new Access(original, null);
        if (original.isEmptyAssignment()) return new Access(original, List.of());
        var codes = reference.displayCodes("PS02");
        var active = reference.activeDistricts();
        // Authorization always uses today's roster, independently of the report's requested dates.
        var roster = mapper.currentDistrictClasses(LocalDate.now(ZoneId.of("Asia/Seoul"))
                .format(DateTimeFormatter.BASIC_ISO_DATE));
        Set<ClassKey> classes = new LinkedHashSet<>();
        for (var row : roster) {
            DistrictKey district = district(row);
            String code = ReportFilterOptions.classCode(codes, text(row, "className"));
            if (district == null || !original.covers(district) || code.isBlank() || !ReportFilterOptions.visibleClass(code, codes)) continue;
            classes.add(new ClassKey(district.regionCode(), code, codes.getOrDefault(code, code),
                    code.matches("[123]B") ? code.substring(0, 1) : null));
        }
        List<ClassKey> allowed = List.copyOf(classes);
        Set<DistrictKey> peers = new LinkedHashSet<>();
        for (var row : roster) {
            DistrictKey district = district(row);
            if (district != null && active.contains(district)
                    && allows(allowed, district.regionCode(), text(row, "className"))) peers.add(district);
        }
        return new Access(DataScope.org(peers), allowed);
    }

    public static boolean allows(List<ClassKey> classes, String region, String raw) {
        return classes == null || classes.stream().anyMatch(c -> c.matches(region, raw));
    }
    public static boolean allowsWholeClass(List<ClassKey> classes, String raw) {
        return classes == null || classes.stream().anyMatch(c -> c.matchesClass(raw));
    }
    private static DistrictKey district(Map<String, Object> row) {
        String region = text(row, "regionCode"), district = text(row, "districtCode");
        return DistrictKey.valid(region, district) ? new DistrictKey(region, district) : null;
    }
    private static String text(Map<String, Object> row, String key) { return Objects.toString(row.get(key), "").strip(); }
}
