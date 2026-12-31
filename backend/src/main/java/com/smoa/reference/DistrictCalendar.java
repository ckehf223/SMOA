package com.smoa.reference;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

import org.springframework.boot.context.properties.ConfigurationProperties;

import com.smoa.permission.DistrictKey;

/** A rename never changes the district key used by permissions, drafts, confirmations or goals. */
@ConfigurationProperties("smoa.organization")
public record DistrictCalendar(List<Change> changes) {
    public record Change(LocalDate from, String regionCode, String districtCode, String name, boolean retired) {
        public Change {
            Objects.requireNonNull(from, "구역 적용일");
            if (!DistrictKey.valid(regionCode, districtCode)) throw new IllegalArgumentException("지역·구역 코드 오류");
            name = name == null ? "" : name.strip();
            if (retired != name.isEmpty()) throw new IllegalArgumentException("종료 구역은 이름을 비우고 변경 구역은 새 이름을 지정하세요.");
        }
        DistrictKey key() { return new DistrictKey(regionCode, districtCode); }
    }

    public DistrictCalendar {
        changes = changes == null ? List.of() : changes.stream().sorted(Comparator.comparing(Change::from)).toList();
        var latest = new LinkedHashMap<DistrictKey, Change>();
        for (var change : changes) {
            var prev = latest.put(change.key(), change);
            if (prev != null && (prev.retired() || prev.from().equals(change.from())))
                throw new IllegalArgumentException("종료한 구역 키 재사용 또는 같은 날 중복된 구역 변경");
        }
    }

    public static LocalDate today() { return LocalDate.now(ZoneId.of("Asia/Seoul")); }

    public List<District> apply(List<District> base, LocalDate day) {
        if (changes.isEmpty()) return base;
        var date = day == null ? today() : day;
        Map<DistrictKey, Change> plan = new LinkedHashMap<>();
        for (var change : changes) if (!change.from().isAfter(date)) plan.put(change.key(), change);
        if (plan.isEmpty()) return base;
        List<District> result = new ArrayList<>();
        Set<String> labels = new HashSet<>();
        for (var original : base) {
            var change = plan.remove(original.key());
            if (change != null && change.retired()) continue;
            var district = change == null ? original : new District(original.key(), change.name(), original.active());
            if (district.active() && !labels.add(district.key().regionCode() + "/" + district.name().strip()))
                throw new IllegalStateException("같은 지역에 구역명이 중복됩니다. 개편 설정을 확인하세요.");
            result.add(district);
        }
        if (!plan.isEmpty()) throw new IllegalStateException("등록되지 않은 구역이 개편 설정에 있습니다.");
        return List.copyOf(result);
    }

    /** Only narrow the existing permission scope. A disabled DB key can never be restored by the calendar. */
    public Set<DistrictKey> active(Set<DistrictKey> base, LocalDate day) {
        if (changes.isEmpty()) return base;
        var date = day == null ? today() : day;
        var keys = new HashSet<>(base);
        for (var change : changes) if (change.retired() && !change.from().isAfter(date)) keys.remove(change.key());
        return Set.copyOf(keys);
    }
}
