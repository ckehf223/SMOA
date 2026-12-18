package com.smoa.intake.persistence;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import com.smoa.audit.AuditStamp;

@Mapper
public interface ApplicationManagementMapper {
    String read(@Param("libraryId") String library,@Param("code") String code);
    int save(@Param("libraryId") String library,@Param("code") String code,@Param("value") String value,@Param("stamp") AuditStamp stamp);
    String archivedPerson(@Param("id") String id);
    String consentVersion();
    java.util.Map<String,Object> business(@Param("libraryId") String library,@Param("id") String id);
    int addSheet(java.util.Map<String,Object> values);
}
