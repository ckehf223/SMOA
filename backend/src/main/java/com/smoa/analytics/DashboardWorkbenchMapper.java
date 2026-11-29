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
}
