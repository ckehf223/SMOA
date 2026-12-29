package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import com.smoa.permission.DistrictKey;

public final class DailyEvangelismData {
    private DailyEvangelismData() {}

    public record DistrictOption(String regionCode, String districtCode, String name, String regionName) {}
    public record Stage(String code, String name) {}
    public record ActivityOption(int status, String code, String name) {}
    public record Member(String employeeId, String name, String className, Integer status) {}
    public record Target(String personId, String name, String stageCode, String stageName, String status,
            String dropReason, String source, LocalDate findDate, String revision, String introducer, String reportGroup,
            String teacher) {
        public Target(String personId, String name, String stageCode, String stageName, String status,
                String dropReason, String source, LocalDate findDate, String revision, String introducer, String reportGroup) {
            this(personId,name,stageCode,stageName,status,dropReason,source,findDate,revision,introducer,reportGroup,null);
        }
        Target withTeacher(String value) {
            return new Target(personId,name,stageCode,stageName,status,dropReason,source,findDate,revision,introducer,reportGroup,value);
        }
    }
    public record StageCorrection(String source, boolean canMove, String previousStage) {}
    public record Context(LocalDate date, List<DistrictOption> districts, List<Member> members, List<Target> targets,
            List<Stage> stages, List<Target> pendingIntake, List<Stage> type1Options, List<ActivityOption> activityOptions,
            boolean confirmed, List<String> pendingChanges, boolean writable, List<String> changedTargets, LocalDate latestConfirmedDate,
            Map<String,String> qualificationDecisions, int excludedMemberCount, Map<String,StageCorrection> stageCorrections) {
        Context forAttendance(java.util.Set<Long> excluded) {
            if (excluded.isEmpty()) return this;
            var visible = members.stream().filter(row -> !excluded.contains(DailyEvangelismRules.id(row.employeeId()))).toList();
            return new Context(date,districts,visible,targets,stages,pendingIntake,type1Options,activityOptions,
                    confirmed,pendingChanges,writable,changedTargets,latestConfirmedDate,qualificationDecisions,members.size()-visible.size(),stageCorrections);
        }
        public Context(LocalDate date, List<DistrictOption> districts, List<Member> members, List<Target> targets,
                List<Stage> stages, List<Target> pendingIntake, List<Stage> type1Options, List<ActivityOption> activityOptions,
                boolean confirmed, List<String> pendingChanges, boolean writable, List<String> changedTargets, LocalDate latestConfirmedDate) {
            this(date,districts,members,targets,stages,pendingIntake,type1Options,activityOptions,confirmed,pendingChanges,
                    writable,changedTargets,latestConfirmedDate,Map.of(),0,Map.of());
        }
        public Context(LocalDate date, List<DistrictOption> districts, List<Member> members, List<Target> targets,
                List<Stage> stages, List<Target> pendingIntake, List<Stage> type1Options, List<ActivityOption> activityOptions,
                boolean confirmed, List<String> pendingChanges, boolean writable) {
            this(date,districts,members,targets,stages,pendingIntake,type1Options,activityOptions,confirmed,pendingChanges,writable,List.of(),null);
        }
    }

    public record ConfirmRequest(String date, String regionCode, String districtCode) {}
    record Snapshot(List<Member> members, List<Target> targets, List<RecordedActivity> activity, List<Change> changes,
            Map<String,Map<String,String>> details) {}
    record DatedTarget(Person person, String group, boolean laterStage, boolean laterLifecycle) {}
    enum DraftAction { FORM, STAGE, DROP, RETURN, ASSIGN }
    record DraftEdit(long id, DraftAction action, Map<String,String> values, String baseRevision, Target target) {}
    /** No original names or contact values are retained in the comparison ledger. */
    record DraftBaseline(boolean existed, String fingerprint, String confirmedFingerprint) {
        DraftBaseline(boolean existed,String fingerprint) { this(existed,fingerprint,null); }
    }

    public record ActivityInput(String employeeId, Integer status) {}
    public record ActivityRequest(String date, String regionCode, String districtCode, List<ActivityInput> activities) {}
    public record NewTargetRequest(String date, String regionCode, String districtCode, String name,
            String employeeId, String stageCode, String findDate, String type1, String type2, String requestId) {
        public NewTargetRequest(String date,String regionCode,String districtCode,String name,String employeeId,
                String stageCode,String findDate,String type1,String type2) {
            this(date,regionCode,districtCode,name,employeeId,stageCode,findDate,type1,type2,null);
        }
    }
    public record UpdateTargetRequest(String date, String regionCode, String districtCode, String stageCode,
            String dropReason, String revision, String teacher) {
        public UpdateTargetRequest(String date, String regionCode, String districtCode, String stageCode,
                String dropReason, String revision) {
            this(date,regionCode,districtCode,stageCode,dropReason,revision,null);
        }
    }
    public record AssignIntakeRequest(String date, String regionCode, String districtCode, String employeeId,
            String revision) {}

    public record Change(LocalDate date, String personId, String name, String action, String fromStage, String toStage,
            String dropReason, String employeeName, String className, LocalDate findDate, String type1, String type2) {}
    public record Period(LocalDate from, LocalDate to, Map<Integer, Integer> statusCounts, int activeCount,
            List<Change> changes, String reportText) {}
    public record WeeklyComparison(int activeDifference, Map<Integer, Integer> statusDifferences,
            List<String> activeToInactive) {}
    public record Summary(LocalDate date, Period day, Period week, Period previousWeek, WeeklyComparison weeklyComparison) {}

    record Person(long id, Long employeeId, String name, String employeeName, String className, String stageCode,
            LocalDate findDate, LocalDate failDate, String failReason, String source, String revision,
            String type1, String type2, String teacher) {
        Person(long id, Long employeeId, String name, String employeeName, String className, String stageCode,
                LocalDate findDate, LocalDate failDate, String failReason, String source, String revision,
                String type1, String type2) {
            this(id,employeeId,name,employeeName,className,stageCode,findDate,failDate,failReason,source,revision,type1,type2,null);
        }
    }
    record Employee(long id, String name, String className, String titleName) {
        Employee { titleName=java.util.Objects.toString(titleName,""); }
        Employee(long id, String name, String className) { this(id,name,className,null); }
    }
    record RecordedActivity(LocalDate date, long employeeId, String name, String className, int status, String titleName) {
        RecordedActivity(LocalDate date, long employeeId, String name, String className, int status) {
            this(date,employeeId,name,className,status,null);
        }
    }
    record NewPerson(DistrictKey district, LocalDate date, Employee employee, String name, String stageCode,
            LocalDate findDate, String type1, String type2) {}
    record TargetChange(DistrictKey district, LocalDate date, Person person, String nextStage, String dropReason,
            boolean preserveStage, boolean preserveLifecycle, boolean restore, String teacher, Map<String,String> clearedMilestones) {
        TargetChange(DistrictKey district, LocalDate date, Person person, String nextStage, String dropReason,
                boolean preserveStage, boolean preserveLifecycle, boolean restore, String teacher) {
            this(district,date,person,nextStage,dropReason,preserveStage,preserveLifecycle,restore,teacher,Map.of());
        }
        TargetChange(DistrictKey district, LocalDate date, Person person, String nextStage, String dropReason,
                boolean preserveStage, boolean preserveLifecycle, boolean restore) {
            this(district,date,person,nextStage,dropReason,preserveStage,preserveLifecycle,restore,null);
        }
        TargetChange(DistrictKey district, LocalDate date, Person person, String nextStage, String dropReason) {
            this(district,date,person,nextStage,dropReason,false,false,false,null);
        }
    }
}
