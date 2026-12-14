package com.smoa.districtreport;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface DistrictDailyReportMapper {
    Map<String, Object> schema();

    List<Map<String, Object>> selectEvents(Map<String, Object> query);

    List<Map<String, Object>> selectGoals(Map<String, Object> query);

    List<Map<String, Object>> selectManagedStock(Map<String, Object> query);
}
