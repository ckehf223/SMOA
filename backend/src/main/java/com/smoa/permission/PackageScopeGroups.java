package com.smoa.permission;

import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.stereotype.Service;

import com.smoa.analytics.ReportFilterOptions;
import com.smoa.reference.ReferenceRepository;

/** 반 선택을 구역 선택 목록으로 보여 주는 읽기 전용 도우미. 저장된 권한은 변경하지 않는다. */
@Service
public class PackageScopeGroups {
    public record Group(String regionCode, String classCode, String name, List<DistrictKey> districts) {}
    private record Key(String region, String code) {}
    private final ReferenceRepository reference;

    public PackageScopeGroups(ReferenceRepository reference) { this.reference = reference; }

    public List<Group> list() {
        var regions = reference.regions().stream().map(r -> r.regionCode()).toList();
        var districts = reference.districts();
        var active = reference.activeDistricts();
        var codes = reference.displayCodes("PS02");
        var classOrder = List.copyOf(codes.keySet());
        Map<Key, Set<DistrictKey>> groups = new LinkedHashMap<>();
        for (var row : reference.currentDistrictClasses()) {
            if (row.district() == null || !active.contains(row.district())) continue;
            String code = ReportFilterOptions.classCode(codes, row.className());
            if (code.isBlank() || !ReportFilterOptions.visibleClass(code, codes)) continue;
            groups.computeIfAbsent(new Key(row.district().regionCode(), code), unused -> new LinkedHashSet<>())
                    .add(row.district());
        }
        return groups.entrySet().stream().map(e -> new Group(e.getKey().region(), e.getKey().code(),
                codes.getOrDefault(e.getKey().code(), e.getKey().code()), districts.stream().map(d -> d.key())
                        .filter(e.getValue()::contains).toList()))
                .filter(group -> !group.districts().isEmpty())
                .sorted(Comparator.comparingInt((Group g) -> ReferenceRepository.displayPosition(regions, g.regionCode()))
                        .thenComparingInt(g -> ReferenceRepository.displayPosition(classOrder, g.classCode()))
                        .thenComparing(Group::classCode)).toList();
    }
}
