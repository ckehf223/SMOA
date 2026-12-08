package com.smoa.afterreport;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.cursor.Cursor;

import com.smoa.afterreport.AfterReportData.Filter;
import com.smoa.afterreport.AfterReportData.ReportKey;
import com.smoa.afterreport.AfterReportData.NameMember;
import com.smoa.afterreport.AfterReportData.Role;
import com.smoa.audit.AuditStamp;

@Mapper
public interface AfterReportMapper {
    List<Map<String, Object>> find(@Param("filter") Filter filter);

    Cursor<Map<String, Object>> scan(@Param("filter") Filter filter);

    long count(@Param("filter") Filter filter);

    Map<String, Object> findSaved(@Param("id") long id, @Param("key") ReportKey key);

    Map<String, Object> findNameSource(@Param("id") long id, @Param("role") Role role, @Param("lock") boolean lock);
    List<NameMember> nameMembers(@Param("date") String date);
    int correctReportName(@Param("id") long id, @Param("role") Role role, @Param("member") NameMember member, @Param("stamp") AuditStamp stamp);
    int correctActivityNames(@Param("id") long id, @Param("role") Role role, @Param("date") String date,
            @Param("member") NameMember member, @Param("stamp") AuditStamp stamp);
    int countNamedActivities(@Param("id") long id, @Param("role") Role role, @Param("date") String date, @Param("member") NameMember member);
}
