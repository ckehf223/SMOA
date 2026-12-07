package com.smoa.intake.persistence;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import com.smoa.audit.AuditStamp;
@Mapper
public interface QualificationMapper {
    String read(@Param("libraryId") String libraryId,@Param("code") String code);
    String lock(@Param("libraryId") String libraryId,@Param("code") String code);
    int save(@Param("libraryId") String libraryId,@Param("code") String code,@Param("value") String value,@Param("stamp") AuditStamp stamp);
    Map<String,Object> source(@Param("id") String id);
    Map<String,Object> lockPending(@Param("id") String id);
    int assignPerson(Map<String,Object> values);
    int assignSheet(Map<String,Object> values);
    int insertFinding(Map<String,Object> values);
}
