package com.smoa.analysis;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import com.smoa.permission.DistrictKey;

@Mapper
public interface AnalysisMapper {
    List<AnalysisData.Finding> selectFindings(@Param("schema") Map<String, Object> schema, @Param("f") AnalysisData.Filter filter,
            @Param("districts") List<DistrictKey> districts, @Param("unassigned") boolean unassigned);

    List<AnalysisData.Activity> selectActivities(@Param("schema") Map<String, Object> schema, @Param("f") AnalysisData.Filter filter,
            @Param("districts") List<DistrictKey> districts, @Param("unassigned") boolean unassigned,
            @Param("allActivityTypes") boolean allActivityTypes);

    List<AnalysisData.Member> selectDistrictMembers(@Param("asOf") LocalDate day, @Param("f") AnalysisData.Filter filter,
            @Param("districts") List<DistrictKey> districts, @Param("unassigned") boolean unassigned);

    List<AnalysisData.GoalAttainment> selectGoalAttainments(@Param("schema") Map<String, Object> schema,
            @Param("f") AnalysisData.Filter filter, @Param("districts") List<DistrictKey> districts,
            @Param("unassigned") boolean unassigned);
}
