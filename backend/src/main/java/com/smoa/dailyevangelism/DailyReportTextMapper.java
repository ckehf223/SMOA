package com.smoa.dailyevangelism;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface DailyReportTextMapper {
    List<Map<String, Object>> dailyArrivals(Map<String, Object> parameters);
}
