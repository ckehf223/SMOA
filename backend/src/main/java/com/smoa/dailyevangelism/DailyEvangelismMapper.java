package com.smoa.dailyevangelism;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface DailyEvangelismMapper {
    List<Map<String, Object>> roster(Map<String, Object> query);

    List<Map<String, Object>> activity(Map<String, Object> query);

    int upsertActivity(Map<String, Object> row);

    int deleteActivity(Map<String, Object> row);

    int upsertAttendanceExclusions(Map<String, Object> row);

    boolean intakeAvailable();
    String lockDistrict(Map<String,Object> query);
    String confirmedDay(Map<String,Object> query);
    String latestConfirmedDay(Map<String,Object> query);
    String selectDraft(Map<String,Object> query);
    int upsertDraft(Map<String,Object> row);
    int upsertBaseline(Map<String,Object> row);
    int insertCreateRequest(Map<String,Object> row);
    int deleteDraft(Map<String,Object> row);
    List<Map<String,Object>> snapshots(Map<String,Object> query);
    int insertConfirmation(Map<String,Object> row);
    int upsertFinalization(Map<String,Object> row);
    List<Map<String,Object>> scopedJournal(Map<String,Object> query);

    Map<String, Object> introducerColumns();

    List<Map<String, Object>> targets(Map<String, Object> query);

    List<Map<String, Object>> qualificationDecisions(Map<String, Object> query);

    List<Map<String, Object>> pendingIntake(Map<String, Object> query);

    Map<String, Object> lockPendingIntake(Map<String, Object> query);

    int assignIntakeSheet(Map<String, Object> row);

    int assignIntakeTarget(Map<String, Object> row);

    Map<String, Object> lockTarget(Map<String, Object> query);

    int insertTarget(Map<String, Object> row);

    Map<String, Object> targetForm(Map<String, Object> row);

    int saveTargetForm(Map<String, Object> row);

    int saveDropout(Map<String,Object> row);
    String latestReturnDate(@org.apache.ibatis.annotations.Param("personId") long personId);
    String firstDropDate(Map<String,Object> query);
    List<Map<String,Object>> firstDropDates(Map<String,Object> query);

    Long currentDropLog(Map<String,Object> row);
    int correctDropLog(Map<String,Object> row);

    int updateTarget(Map<String, Object> row);

    List<String> targetDraftDays(Map<String,Object> query);
    Map<String,Object> lastPromotion(Map<String,Object> query);
    List<Map<String,Object>> promotionsOn(Map<String,Object> query);
    int correctPromotionTarget(Map<String,Object> row);
    int movePromotion(Map<String,Object> row);
    int removePromotion(Map<String,Object> row);

    boolean journalAvailable();

    int insertChange(Map<String, Object> row);

    List<Map<String, Object>> listChanges(Map<String, Object> query);

    List<Map<String, Object>> listHistoricalChanges(Map<String, Object> query);

    String selectWeekStart(@Param("storageKey") String storageKey);

    List<Map<String, Object>> selectCodes(@Param("group") String group);
}
