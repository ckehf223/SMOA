package com.smoa.callingsheet.persistence;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface CallingSheetMapper {
    List<Long> selectAssignmentDuplicates(@Param("ids") List<Long> ids);
    List<Map<String,Object>> selectMergedAssignments(@Param("id") long id, @Param("code") String code);
    String selectAccountEmployeeId(@Param("userId") String userId);
    List<Map<String,Object>> selectColumnValues(@Param("f") Map<String,Object> filters,
            @Param("scopeUnassigned") boolean unassigned, @Param("districts") List<Map<String,String>> districts,
            @Param("column") Map<String,Object> column, @Param("valueSearch") String search, @Param("limit") int limit);
    List<Map<String, Object>> selectWorksheetSecrets(@Param("ids") List<Long> ids, @Param("scopeUnassigned") boolean unassigned,
            @Param("districts") List<Map<String, String>> districts);
    int insertManualSheet(Map<String, Object> values);
    int attachManualSecrets(Map<String, Object> values);
    List<Map<String, Object>> selectSheets(@Param("f") Map<String, Object> filters,
            @Param("scopeUnassigned") boolean scopeUnassigned, @Param("districts") List<Map<String, String>> districts,
            @Param("offset") int offset, @Param("limit") int limit);

    long countSheets(@Param("f") Map<String, Object> filters, @Param("scopeUnassigned") boolean scopeUnassigned,
            @Param("districts") List<Map<String, String>> districts);

    List<Map<String,Object>> selectPendingCallers(@Param("f") Map<String,Object> filters,
            @Param("scopeUnassigned") boolean scopeUnassigned, @Param("districts") List<Map<String,String>> districts);

    Map<String, Object> selectSheetById(@Param("id") long id, @Param("scopeUnassigned") boolean scopeUnassigned,
            @Param("districts") List<Map<String, String>> districts, @Param("includeDeleted") boolean includeDeleted);

    List<Map<String, Object>> selectRounds(@Param("ids") List<Long> ids,
            @Param("scopeUnassigned") boolean scopeUnassigned, @Param("districts") List<Map<String, String>> districts,
            @Param("includeDeleted") boolean includeDeleted);

    List<String> selectDistinctStatuses(@Param("scopeUnassigned") boolean scopeUnassigned,
            @Param("districts") List<Map<String, String>> districts, @Param("limit") int limit);

    List<String> selectDistinctResults(@Param("scopeUnassigned") boolean scopeUnassigned,
            @Param("districts") List<Map<String, String>> districts, @Param("limit") int limit);

    List<Map<String, Object>> selectMembers(@Param("query") String query, @Param("employeeId") Long employeeId,
            @Param("asOf") String asOf, @Param("scopeUnassigned") boolean unassigned,
            @Param("districts") List<Map<String, String>> districts, @Param("limit") int limit);

    Map<String, Object> selectStatsSummary(@Param("f") Map<String, Object> filters,
            @Param("scopeUnassigned") boolean scopeUnassigned, @Param("districts") List<Map<String, String>> districts);

    List<Map<String, Object>> selectStatsByStatus(@Param("f") Map<String, Object> filters,
            @Param("scopeUnassigned") boolean scopeUnassigned, @Param("districts") List<Map<String, String>> districts);

    List<Map<String, Object>> selectStatsByResult(@Param("f") Map<String, Object> filters,
            @Param("scopeUnassigned") boolean scopeUnassigned, @Param("districts") List<Map<String, String>> districts);

    List<Map<String, Object>> selectStatsByDistrict(@Param("f") Map<String, Object> filters,
            @Param("scopeUnassigned") boolean scopeUnassigned, @Param("districts") List<Map<String, String>> districts);

    int updateSheet(Map<String, Object> row);
    int setDeleted(Map<String, Object> row);

    int upsertRound(Map<String, Object> row);
    int changeAssignmentDate(Map<String, Object> row);

    int deleteRound(@Param("sheetId") long sheetId, @Param("code") String code);
}
