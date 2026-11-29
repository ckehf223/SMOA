package com.smoa.afterreport;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface AfterReportIngressMapper {
    List<Map<String, Object>> memberCandidates(@Param("name") String name, @Param("date") String date);
    int insertManager(Map<String, Object> row);
    int insertParticipant(Map<String, Object> row);
    int insertTime(Map<String, Object> row);
    int replaceManager(Map<String, Object> row);
    int deleteManagerTimes(@Param("id") long reportId);
    Map<String, Object> lockManagerReceipt(@Param("id") String submissionId);
    Map<String, Object> lockParticipantReceipt(@Param("id") String submissionId);
}
