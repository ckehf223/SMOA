package com.smoa.organization.persistence;

import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface ReorganizationMapper {
    List<String> plans(@Param("libId") String libId);
    List<String> lockDistricts(@Param("region") String region);
    List<Map<String,Object>> roster(Map<String,Object> parameters);
    int futurePeriods(Map<String,Object> parameters);
    List<Map<String,Object>> targetCounts(Map<String,Object> parameters);
    int reportConflicts(Map<String,Object> parameters);
    int closePeriod(Map<String,Object> parameters);
    int copyPeriod(Map<String,Object> parameters);
    int insertPlan(Map<String,Object> parameters);
}
