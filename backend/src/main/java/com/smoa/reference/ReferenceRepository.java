package com.smoa.reference;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import com.smoa.permission.DistrictKey;

/**
 * 지역·구역 기준 정보(읽기 전용). local-memory 는 가상 자료({@code MemoryReferenceRepository}), local/prod 는
 * 사용자 테이블(ORGMSTR/ORGDTL)을 읽는 {@code MyBatisReferenceRepository}. 운영에 가상 자료가 섞이지 않게 프로파일로 분리한다.
 */
public interface ReferenceRepository {

    List<Region> regions();

    /** 지역과 구역 각각의 DB 표시 순서. 순서가 같으면 해당 코드를 기준으로 한다. */
    List<District> districts();

    default List<District> districtsOn(java.time.LocalDate day) { return districts(); }
    default Set<DistrictKey> activeDistrictsOn(java.time.LocalDate day) { return activeDistricts(); }
    /** Stored call history keeps its original key even after a display retirement. */
    default Set<DistrictKey> physicalDistricts() { return activeDistricts(); }
    default boolean changedBetween(String region, java.time.LocalDate date, java.time.LocalDate through) { return false; }
    default boolean hasDistrictCalendar() { return false; }

    record DistrictClass(DistrictKey district, String className) {}

    /** 현재 유효 명부의 구역·반 연결. 이름 등 구성원 개인정보는 포함하지 않는다. */
    default List<DistrictClass> currentDistrictClasses() { return List.of(); }

    /** 공통코드 이름을 DB 표시 순서로 반환한다. */
    default Map<String, String> displayCodes(String group) {
        return Map.of();
    }

    default boolean hasRosterSort() {
        return false;
    }

    static <T> int displayPosition(List<T> values, T value) {
        int index = value == null ? -1 : values.indexOf(value);
        return index < 0 ? Integer.MAX_VALUE : index;
    }

    Optional<District> findDistrict(DistrictKey key);

    /** 지역과 구역이 모두 존재하고 활성인 구역 키 집합(한 번의 조회). 목록 걸러내기에서 행마다 조회하지 않게 한다. */
    Set<DistrictKey> activeDistricts();

    /** 지역과 구역이 모두 존재하고 활성일 때만 true. 비활성·미존재 구역의 자료 접근 차단에 쓴다. */
    default boolean isActive(DistrictKey key) {
        return key != null && activeDistricts().contains(key);
    }
}
