package com.smoa.intake.persistence;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.cursor.Cursor;

import com.smoa.intake.YeobeakApplicationService.Filter;

@Mapper
public interface YeobeakApplicationMapper {
    List<Map<String, Object>> page(@Param("f") Filter filter, @Param("unassigned") boolean unassigned,
            @Param("districts") List<Map<String, String>> districts, @Param("libraryId") String libraryId);

    long count(@Param("f") Filter filter, @Param("unassigned") boolean unassigned,
            @Param("districts") List<Map<String, String>> districts, @Param("libraryId") String libraryId);

    Map<String, Object> detail(@Param("id") String applicationId, @Param("unassigned") boolean unassigned,
            @Param("districts") List<Map<String, String>> districts, @Param("libraryId") String libraryId);

    List<Map<String, Object>> viewerPage(@Param("f") Filter filter,
            @Param("districts") List<Map<String, String>> districts, @Param("libraryId") String libraryId);

    Cursor<Map<String, Object>> viewerReferralCandidates(@Param("f") Filter filter, @Param("referralLike") String referralLike,
            @Param("districts") List<Map<String, String>> districts, @Param("libraryId") String libraryId);

    long viewerCount(@Param("f") Filter filter,
            @Param("districts") List<Map<String, String>> districts, @Param("libraryId") String libraryId);

    Map<String, Object> viewerDetail(@Param("id") String applicationId,
            @Param("districts") List<Map<String, String>> districts, @Param("libraryId") String libraryId);

    String viewerPhone(@Param("id") String applicationId,
            @Param("districts") List<Map<String, String>> districts, @Param("libraryId") String libraryId);
}
