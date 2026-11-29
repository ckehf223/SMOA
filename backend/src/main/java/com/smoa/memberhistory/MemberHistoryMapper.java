package com.smoa.memberhistory;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import com.smoa.memberhistory.MemberHistoryService.Criteria;
import com.smoa.permission.DistrictKey;

@Mapper
public interface MemberHistoryMapper {
    List<Map<String, Object>> roster(@Param("asOf") String asOf, @Param("districts") List<DistrictKey> districts,
            @Param("unassigned") boolean unassigned, @Param("rosterSort") boolean rosterSort);

    boolean hasTargetJournal();

    List<Map<String, Object>> holdingPeople(@Param("schema") Map<String, Object> schema, @Param("f") Criteria filter,
            @Param("anchor") String anchor, @Param("hasJournal") boolean hasJournal,
            @Param("districts") List<DistrictKey> districts, @Param("unassigned") boolean unassigned);

    List<Map<String, Object>> findingGroups(@Param("schema") Map<String, Object> schema, @Param("f") Criteria filter,
            @Param("districts") List<DistrictKey> districts, @Param("unassigned") boolean unassigned);
}
