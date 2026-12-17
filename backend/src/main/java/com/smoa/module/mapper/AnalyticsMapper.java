package com.smoa.module.mapper;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import com.smoa.analytics.AnalyticsService.Query;
import com.smoa.analytics.PerformanceService.Filter;
import com.smoa.permission.DistrictKey;

@Mapper
public interface AnalyticsMapper {
    Map<String, Object> dashboardSchema();

    List<Map<String, Object>> currentDistrictClasses(@Param("asOf") String asOf);

    List<Map<String, Object>> memberDisplayOrder(@Param("f") Query filter, @Param("districts") List<DistrictKey> districts,
            @Param("unassigned") boolean unassigned);

    List<Map<String, Object>> performanceOptions(@Param("schema") Map<String, Object> schema,
            @Param("f") Query filter, @Param("districts") List<DistrictKey> districts, @Param("unassigned") boolean unassigned,
            @Param("includeNames") boolean includeNames);

    List<Map<String, Object>> selectPeopleMetrics(@Param("schema") Map<String, Object> schema,
            @Param("f") Query query, @Param("districts") List<DistrictKey> districts,
            @Param("unassigned") boolean unassigned);

    List<Map<String, Object>> selectActivityMetrics(@Param("schema") Map<String, Object> schema,
            @Param("f") Query query, @Param("districts") List<DistrictKey> districts,
            @Param("unassigned") boolean unassigned);

    List<Map<String, Object>> growthFacts(@Param("schema") Map<String, Object> schema,
            @Param("f") Filter query, @Param("districts") List<DistrictKey> districts,
            @Param("unassigned") boolean unassigned);

    List<Map<String, Object>> growthFindings(@Param("schema") Map<String, Object> schema,
            @Param("f") Filter query, @Param("districts") List<DistrictKey> districts,
            @Param("unassigned") boolean unassigned);

    List<Map<String, Object>> selectPerformancePeople(@Param("schema") Map<String, Object> schema,
            @Param("f") Filter query, @Param("districts") List<DistrictKey> districts,
            @Param("unassigned") boolean unassigned);


}
