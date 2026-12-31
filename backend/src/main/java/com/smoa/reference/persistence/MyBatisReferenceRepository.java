package com.smoa.reference.persistence;

import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Repository;

import com.smoa.organization.OrganizationSchedules;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.District;
import com.smoa.reference.DistrictCalendar;
import com.smoa.reference.ReferenceRepository;
import com.smoa.reference.Region;

/** local/prod 어댑터: 조직 테이블(ORGMSTR/ORGDTL)을 읽기 전용으로 조회한다. 형식이 맞지 않는 코드는 건너뛰고 경고만 남긴다. */
@Repository
@Profile({"local", "prod"})
public class MyBatisReferenceRepository implements ReferenceRepository {

    private static final Logger log = LoggerFactory.getLogger(MyBatisReferenceRepository.class);

    private final ReferenceMapper mapper;

    private final DistrictCalendar fixedCalendar;
    private final OrganizationSchedules schedules;

    public MyBatisReferenceRepository(ReferenceMapper mapper) { this(mapper, new DistrictCalendar(List.of())); }

    public MyBatisReferenceRepository(ReferenceMapper mapper, DistrictCalendar calendar) {
        this.mapper = mapper;
        this.fixedCalendar = calendar;
        this.schedules = null;
    }

    @org.springframework.beans.factory.annotation.Autowired
    public MyBatisReferenceRepository(ReferenceMapper mapper, OrganizationSchedules schedules) {
        this.mapper = mapper;
        this.fixedCalendar = null;
        this.schedules = schedules;
    }

    private DistrictCalendar calendar() {
        return schedules == null ? fixedCalendar : schedules.calendar();
    }

    @Override public boolean changedBetween(String region, LocalDate date, LocalDate through) {
        if (schedules != null) return schedules.changedBetween(region,date,through);
        return fixedCalendar.changes().stream().anyMatch(c -> c.regionCode().equals(region)
                && c.from().isAfter(date) && !c.from().isAfter(through));
    }

    @Override public boolean hasDistrictCalendar() { return !calendar().changes().isEmpty(); }

    @Override
    public List<Region> regions() {
        return mapper.selectRegions().stream()
                .map(r -> new Region(r.regionCode, r.name, Boolean.TRUE.equals(r.active))).toList();
    }

    @Override
    public List<District> districts() { return districtsOn(null); }

    @Override public List<District> districtsOn(LocalDate day) {
        return calendar().apply(mapper.selectDistricts().stream().map(MyBatisReferenceRepository::toDistrict)
                .flatMap(Optional::stream).toList(), day);
    }

    @Override
    public List<DistrictClass> currentDistrictClasses() {
        String asOf = LocalDate.now(ZoneId.of("Asia/Seoul")).format(DateTimeFormatter.BASIC_ISO_DATE);
        return mapper.selectCurrentDistrictClasses(asOf).stream()
                .filter(row -> DistrictKey.valid(row.get("regionCode"), row.get("districtCode")))
                .map(row -> new DistrictClass(new DistrictKey(row.get("regionCode"), row.get("districtCode")),
                        row.get("className"))).toList();
    }

    @Override
    public Map<String, String> displayCodes(String group) {
        Map<String, String> names = new LinkedHashMap<>();
        mapper.selectDisplayCodes(group).forEach(row -> {
            String code = row.get("code");
            String name = row.get("name");
            if (code != null && !code.isBlank()) names.putIfAbsent(code, name == null || name.isBlank() ? code : name);
        });
        return Collections.unmodifiableMap(names);
    }

    @Override
    public boolean hasRosterSort() {
        return mapper.hasRosterSort();
    }

    @Override
    public Optional<District> findDistrict(DistrictKey key) {
        return districts().stream().filter(d -> d.key().equals(key)).findFirst();
    }

    @Override
    public Set<DistrictKey> activeDistricts() { return activeDistrictsOn(null); }

    @Override public Set<DistrictKey> activeDistrictsOn(LocalDate day) {
        return calendar().active(physicalDistricts(),day);
    }

    @Override public Set<DistrictKey> physicalDistricts() {
        Set<DistrictKey> keys = new HashSet<>();
        for (DistrictRow row : mapper.selectActiveDistricts()) {
            toDistrict(row).ifPresent(d -> keys.add(d.key()));
        }
        return Set.copyOf(keys);
    }

    private static Optional<District> toDistrict(DistrictRow d) {
        if (!DistrictKey.valid(d.regionCode, d.districtCode)) {
            log.warn("형식이 맞지 않는 지역·구역 코드를 건너뜁니다(코드 길이/문자 확인 필요).");
            return Optional.empty();
        }
        return Optional.of(new District(new DistrictKey(d.regionCode, d.districtCode), d.name,
                Boolean.TRUE.equals(d.active)));
    }
}
