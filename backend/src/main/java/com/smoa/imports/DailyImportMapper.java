package com.smoa.imports;

import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface DailyImportMapper {
    List<Map<String,Object>> roster(Map<String,Object> query);
    List<Map<String,Object>> conversionDetails(Map<String,Object> query);
    List<Map<String,Object>> times(Map<String,Object> query);
    int saveStatus(Map<String,Object> row);
}
