package com.smoa.module.mapper;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import com.smoa.analytics.PerformanceService.Filter;
import com.smoa.analytics.StageStrengthService.DetailFilter;
import com.smoa.permission.DistrictKey;

@Mapper
public interface StageStrengthMapper {
    List<String> selectRosterClasses(@Param("f") Filter filter, @Param("districts") List<DistrictKey> districts);

    List<Map<String, Object>> selectWorkers(@Param("schema") Map<String, Object> schema, @Param("f") Filter filter,
            @Param("districts") List<DistrictKey> districts, @Param("unassigned") boolean unassigned,
            @Param("periodStart") String periodStart);

    long countBasis(@Param("schema") Map<String, Object> schema, @Param("f") Filter filter,
            @Param("districts") List<DistrictKey> districts, @Param("unassigned") boolean unassigned,
            @Param("detail") DetailFilter detail);

    List<Map<String, Object>> selectBasis(@Param("schema") Map<String, Object> schema, @Param("f") Filter filter,
            @Param("districts") List<DistrictKey> districts, @Param("unassigned") boolean unassigned,
            @Param("detail") DetailFilter detail);
}
