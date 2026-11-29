package com.smoa.regiontrend;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface RegionTrendMapper {
    boolean hasStockSnapshots();

    List<Map<String, Object>> selectFacts(Map<String, Object> parameters);

    List<Map<String, Object>> selectStockSnapshots(Map<String, Object> parameters);
}
