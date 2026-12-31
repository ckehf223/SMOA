package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.smoa.audit.AuditStamp;
import com.smoa.dailyevangelism.DailyEvangelismData.Change;
import com.smoa.dailyevangelism.DailyEvangelismData.Employee;
import com.smoa.dailyevangelism.DailyEvangelismData.NewPerson;
import com.smoa.dailyevangelism.DailyEvangelismData.Person;
import com.smoa.dailyevangelism.DailyEvangelismData.RecordedActivity;
import com.smoa.dailyevangelism.DailyEvangelismData.Stage;
import com.smoa.dailyevangelism.DailyEvangelismData.TargetChange;
import com.smoa.permission.DistrictKey;

interface DailyEvangelismRepository {
    List<Employee> roster(DistrictKey district, LocalDate date);

    Set<Long> attendanceExclusions(DistrictKey district);
    void saveAttendanceExclusions(DistrictKey district, Set<Long> ids, AuditStamp stamp);

    List<RecordedActivity> activity(DistrictKey district, LocalDate from, LocalDate to);

    void saveActivity(DistrictKey district, LocalDate date, Map<Long, Integer> selections, AuditStamp stamp);

    List<DailyEvangelismData.DatedTarget> reportTargets(DistrictKey district, LocalDate date);
    void lockDistrict(DistrictKey district);
    boolean isConfirmed(DistrictKey district, LocalDate day);
    default boolean readConfirmation(DistrictKey district, LocalDate day) { return isConfirmed(district,day); }
    LocalDate latestDistrictConfirmation(DistrictKey district, boolean currentRead);
    LocalDate latestRegionalFinalization(String region, boolean currentRead);
    Map<LocalDate,DailyEvangelismData.Snapshot> snapshots(DistrictKey district, LocalDate from, LocalDate to);
    void confirm(DistrictKey district, LocalDate day, DailyEvangelismData.Snapshot snapshot, AuditStamp stamp);
    default void cancelConfirmation(DistrictKey district, LocalDate day, AuditStamp stamp) { throw new UnsupportedOperationException(); }
    default boolean isFinalized(String region, LocalDate day) { return false; }
    default void setFinalized(String region, LocalDate day, boolean finalized, AuditStamp stamp) { throw new UnsupportedOperationException(); }
    List<DailyEvangelismData.DraftEdit> draft(DistrictKey district, LocalDate day);
    List<LocalDate> draftDays(DistrictKey district, long personId, LocalDate from);
    void saveDraft(DistrictKey district, LocalDate day, List<DailyEvangelismData.DraftEdit> draft, AuditStamp stamp);
    Map<String,DailyEvangelismData.DraftBaseline> baselines(DistrictKey district, LocalDate day);
    void saveBaselines(DistrictKey district, LocalDate day, Map<String,DailyEvangelismData.DraftBaseline> values, AuditStamp stamp);
    String createRequest(String requestKey);
    void recordCreateRequest(String requestKey, String value, AuditStamp stamp);

    List<Person> targets(DistrictKey district, LocalDate date);

    Map<String,String> qualificationDecisions(DistrictKey district, List<Long> personIds);

    String qualificationApplicationId(DistrictKey district, long personId);

    List<Person> pendingIntake();

    Person assignIntake(DistrictKey district, LocalDate date, long personId, Employee employee, String revision, AuditStamp stamp);

    Person lockTarget(DistrictKey district, LocalDate date, long id);

    Person createTarget(NewPerson input, AuditStamp stamp);

    Map<String, Object> targetForm(DistrictKey district, long personId);
    default Map<String,Object> targetFormOn(DistrictKey district,long personId,LocalDate day) {
        return targetForm(district,personId);
    }
    default Map<String,Object> readTargetFormOn(DistrictKey district,long personId,LocalDate day) {
        return readTargetForm(district,personId);
    }
    default Map<String,Object> readTargetForm(DistrictKey district,long personId) { return targetForm(district,personId); }

    void saveTargetForm(Map<String, Object> values);

    LocalDate latestReturnDate(long personId);

    LocalDate firstDropDate(long personId);
    default Map<String,LocalDate> firstDropDates(List<Long> personIds) {
        var dates=new java.util.HashMap<String,LocalDate>();
        for(var id:personIds) { var date=firstDropDate(id); if(date!=null)dates.put(Long.toString(id),date); }
        return Map.copyOf(dates);
    }

    void saveDropout(Map<String, Object> values);

    Person updateTarget(TargetChange input, AuditStamp stamp);

    record Promotion(long logId, LocalDate date, String from, String to, LocalDate previous) {}
    Promotion lastPromotion(DistrictKey district, long personId);
    Map<String,Promotion> promotionsOn(DistrictKey district, LocalDate day);
    void correctPromotion(DistrictKey district, Person person, Promotion promotion, LocalDate newDate,
            boolean adjustMilestone, AuditStamp stamp);

    List<Change> changes(DistrictKey district, LocalDate from, LocalDate to);

    int weekStart();

    default void lockDeletionWrites() {}
    /** Identity-verified legacy sheet IDs; their missing PERSON_ID links stay unchanged. */
    default List<Long> verifiedUnlinkedSheetIds(long personId) { return List.of(); }
    default List<DailyDeletionData.Request> deletionRequests() { return List.of(); }
    default void saveDeletionRequest(DailyDeletionData.Request request, boolean create) { throw new UnsupportedOperationException(); }
    default String deletionFingerprint(DistrictKey district, long id) { throw new UnsupportedOperationException(); }
    default Map<String,Long> deletionImpact(long id) { return Map.of(); }
    default void deleteNewFinding(DistrictKey district, long id, AuditStamp stamp) { throw new UnsupportedOperationException(); }

    default boolean pendingDeletion(DistrictKey district, LocalDate day) {
        return deletionRequests().stream().anyMatch(r -> "PENDING".equals(r.status()) && r.date().equals(day)
                && r.regionCode().equals(district.regionCode()) && r.districtCode().equals(district.districtCode()));
    }

    default List<Stage> codes(String group) {
        return switch (group) {
            case "JD01" -> DailyEvangelismRules.STAGES;
            case "AT03" -> DailyEvangelismRules.TYPE1;
            case "AT01" -> java.util.stream.IntStream.rangeClosed(1, DailyEvangelismRules.STATUS_NAMES.size())
                    .mapToObj(status -> new Stage("AT" + status, DailyEvangelismRules.STATUS_NAMES.get(status - 1))).toList();
            default -> List.of();
        };
    }
}
