package com.smoa.intake.persistence;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import com.smoa.intake.YeobeakApplicationService.Filter;

@Mapper
public interface YeobeakApplicationMapper {
    List<Map<String, Object>> page(@Param("f") Filter filter, @Param("unassigned") boolean unassigned,
            @Param("districts") List<Map<String, String>> districts);

    long count(@Param("f") Filter filter, @Param("unassigned") boolean unassigned,
            @Param("districts") List<Map<String, String>> districts);

    Map<String, Object> detail(@Param("id") String applicationId, @Param("unassigned") boolean unassigned,
            @Param("districts") List<Map<String, String>> districts);
}
