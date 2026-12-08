package com.smoa.intake.persistence;

import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import com.smoa.audit.AuditStamp;

@Mapper
public interface ApplicationResubmissionMapper {
    Map<String,Object> application(@Param("id") String id);
    Map<String,Object> sheet(@Param("id") String id);
    Map<String,Object> person(@Param("id") long id, @Param("libraryId") String libraryId, @Param("lock") boolean lock);
    String read(@Param("libraryId") String libraryId, @Param("code") String code);
    String lock(@Param("libraryId") String libraryId, @Param("code") String code);
    int save(@Param("libraryId") String libraryId, @Param("code") String code,
            @Param("value") String value, @Param("stamp") AuditStamp stamp);
    int insertPerson(Map<String,Object> row);
    int setPersonPhone(Map<String,Object> row);
    int insertSheet(Map<String,Object> row);
    int insertFinding(Map<String,Object> row);
    int insertDrop(Map<String,Object> row);
}
