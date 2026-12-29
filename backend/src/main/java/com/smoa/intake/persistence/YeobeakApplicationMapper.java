package com.smoa.intake.persistence;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import com.smoa.intake.YeobeakApplicationService.Filter;

@Mapper
public interface YeobeakApplicationMapper {
    List<Map<String, Object>> page(@Param("f") Filter filter, @Param("unassigned") boolean unassigned,
            @Param("districts") List<Map<String, String>> districts, @Param("libraryId") String libraryId);

    long count(@Param("f") Filter filter, @Param("unassigned") boolean unassigned,
            @Param("districts") List<Map<String, String>> districts, @Param("libraryId") String libraryId);

    Map<String, Object> detail(@Param("id") String applicationId, @Param("unassigned") boolean unassigned,
            @Param("districts") List<Map<String, String>> districts, @Param("libraryId") String libraryId);

    List<Map<String, Object>> viewerPage(@Param("viewerId") long viewerId, @Param("f") Filter filter,
            @Param("districts") List<Map<String, String>> districts, @Param("libraryId") String libraryId);

    long viewerCount(@Param("viewerId") long viewerId, @Param("f") Filter filter,
            @Param("districts") List<Map<String, String>> districts, @Param("libraryId") String libraryId);

    Map<String, Object> viewerDetail(@Param("viewerId") long viewerId, @Param("id") String applicationId,
            @Param("districts") List<Map<String, String>> districts, @Param("libraryId") String libraryId);

    String viewerPhone(@Param("viewerId") long viewerId, @Param("id") String applicationId,
            @Param("districts") List<Map<String, String>> districts, @Param("libraryId") String libraryId);
}
