package com.smoa.analytics;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.springframework.context.annotation.Profile;

import com.smoa.permission.DistrictKey;

@Mapper
@Profile({"local", "prod"})
public interface StageFlowMapper {
    List<Map<String, Object>> selectDatedStages(@Param("schema") Map<String, Object> schema,
            @Param("f") AnalyticsService.Query query, @Param("districts") List<DistrictKey> districts,
            @Param("unassigned") boolean unassigned);

    List<Map<String, Object>> selectFilteredStages(@Param("schema") Map<String, Object> schema,
            @Param("f") AnalyticsService.Query query, @Param("districts") List<DistrictKey> districts,
            @Param("unassigned") boolean unassigned, @Param("criteria") StageFlowFilter criteria);

    boolean hasTransitions();

    Map<String, Object> selectPeriodTargets(@Param("f") AnalyticsService.Query query,
            @Param("districts") List<DistrictKey> districts, @Param("unassigned") boolean unassigned);
}
