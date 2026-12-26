package com.smoa.settings.persistence;

import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import com.smoa.audit.AuditStamp;

@Mapper
public interface SystemSettingsMapper {
    Map<String, Object> selectWeekStart(@Param("libId") String storageKey);

    int saveWeekStart(@Param("libId") String storageKey, @Param("weekStart") String weekStart,
            @Param("stamp") AuditStamp stamp);

    String selectWebMenuGroups(@Param("libId") String storageKey);

    int saveWebMenuGroups(@Param("libId") String storageKey, @Param("groups") String groups,
            @Param("stamp") AuditStamp stamp);

    String selectMenuFavorites(@Param("libId") String storageKey, @Param("accountId") String accountId);

    int saveMenuFavorites(@Param("libId") String storageKey, @Param("accountId") String accountId,
            @Param("favorites") String favorites, @Param("stamp") AuditStamp stamp);
}
