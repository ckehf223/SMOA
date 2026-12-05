package com.smoa.dailyevangelism;

import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface DailyDeletionMapper {
    List<String> requests(Map<String,Object> query);
    int insertRequest(Map<String,Object> query);
    int updateRequest(Map<String,Object> query);
    List<Map<String,Object>> person(Map<String,Object> query);
    List<Map<String,Object>> unlinkedSheets(Map<String,Object> query);
    int archiveUnlinkedSheets(Map<String,Object> query);
    List<Map<String,Object>> sheets(Map<String,Object> query);
    List<Map<String,Object>> calls(Map<String,Object> query);
    List<Map<String,Object>> callOwners(Map<String,Object> query);
    List<Map<String,Object>> assignments(Map<String,Object> query);
    List<Map<String,Object>> sheetCalls(Map<String,Object> query);
    List<Map<String,Object>> events(Map<String,Object> query);
    List<Map<String,Object>> documents(Map<String,Object> query);
    int updateDocument(Map<String,Object> query);
    int archiveApplications(Map<String,Object> query);
    int deleteCalls(Map<String,Object> query);
    int deleteSheetCalls(Map<String,Object> query);
    int deleteAssignments(Map<String,Object> query);
    int deleteSheets(Map<String,Object> query);
    int deleteEvents(Map<String,Object> query);
    int deletePerson(Map<String,Object> query);
}
