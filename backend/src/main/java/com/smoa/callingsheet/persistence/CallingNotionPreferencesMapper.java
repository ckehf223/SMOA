package com.smoa.callingsheet.persistence;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import com.smoa.audit.AuditStamp;

@Mapper
public interface CallingNotionPreferencesMapper {
    String select(@Param("libId") String libraryId,@Param("code") String code);
    int save(@Param("libId") String libraryId,@Param("code") String code,@Param("value") String value,
            @Param("stamp") AuditStamp stamp);
}
