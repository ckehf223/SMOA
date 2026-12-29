package com.smoa.settings.persistence;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import com.smoa.audit.AuditStamp;

@Mapper
public interface SystemSettingsMapper {
    String selectViewerSetting(@Param("libId") String storageKey);

    String lockViewerSetting(@Param("libId") String storageKey);

    String selectViewerGrant(@Param("libId") String storageKey, @Param("employeeId") long employeeId);

    List<Map<String, Object>> viewerGrants(@Param("libId") String storageKey);

    int saveViewerGrant(@Param("libId") String storageKey, @Param("employeeId") long employeeId,
            @Param("grant") String grant, @Param("stamp") AuditStamp stamp);

    String selectViewerPassword(@Param("libId") String storageKey, @Param("employeeId") long employeeId);

    List<Long> changedViewerIds(@Param("libId") String storageKey);

    int saveViewerPassword(@Param("libId") String storageKey, @Param("employeeId") long employeeId,
            @Param("sealed") String sealed, @Param("stamp") AuditStamp stamp);

    int saveViewerSetting(@Param("libId") String storageKey, @Param("setting") String setting,
            @Param("stamp") AuditStamp stamp);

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
