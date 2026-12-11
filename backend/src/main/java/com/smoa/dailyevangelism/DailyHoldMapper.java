package com.smoa.dailyevangelism;

import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface DailyHoldMapper {
    String read(Map<String,Object> query);
    String lock(Map<String,Object> query);
    List<Map<String,Object>> list(Map<String,Object> query);
    List<Map<String,Object>> pendingApplications(Map<String,Object> query);
    int insert(Map<String,Object> values);
    int update(Map<String,Object> values);
    Map<String,Object> conflicts(Map<String,Object> query);
    List<String> applications(Map<String,Object> query);
    List<Map<String,Object>> applicationSheets(Map<String,Object> query);
    boolean applicationExists(Map<String,Object> query);
}
