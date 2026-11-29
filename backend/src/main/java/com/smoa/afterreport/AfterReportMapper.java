package com.smoa.afterreport;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.cursor.Cursor;

import com.smoa.afterreport.AfterReportData.Filter;
import com.smoa.afterreport.AfterReportData.ReportKey;

@Mapper
public interface AfterReportMapper {
    List<Map<String, Object>> find(@Param("filter") Filter filter);

    Cursor<Map<String, Object>> scan(@Param("filter") Filter filter);

    long count(@Param("filter") Filter filter);

    Map<String, Object> findSaved(@Param("id") long id, @Param("key") ReportKey key);
}
