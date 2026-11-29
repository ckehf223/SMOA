package com.smoa.analytics;

import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import com.smoa.permission.DistrictKey;

@Mapper
public interface DashboardWorkbenchMapper {
    List<Map<String, Object>> targets(@Param("f") AnalyticsService.Query period,
            @Param("districts") List<DistrictKey> districts, @Param("unassigned") boolean unassigned);
    List<Map<String, Object>> coverage(@Param("f") AnalyticsService.Query period,
            @Param("districts") List<DistrictKey> districts, @Param("unassigned") boolean unassigned,
            @Param("priorFrom") String priorFrom, @Param("priorTo") String priorTo);
    List<Map<String, Object>> participants(@Param("schema") Map<String, Object> schema,
            @Param("f") AnalyticsService.Query period, @Param("districts") List<DistrictKey> districts,
            @Param("unassigned") boolean unassigned);
}
