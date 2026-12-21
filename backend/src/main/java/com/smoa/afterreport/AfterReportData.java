package com.smoa.afterreport;

import java.time.LocalDate;
import java.util.List;

import com.fasterxml.jackson.databind.JsonNode;
import com.smoa.permission.DistrictKey;

public final class AfterReportData {
    private AfterReportData() {}

    public enum Role { ORGANIZER, PARTICIPANT }

    public record TimeRange(String start, String end) {}

    public record Submission(String date, String slot, String regionCode, String districtCode, String location,
            String name, List<TimeRange> timeRanges, JsonNode findings, JsonNode headcount, JsonNode personalFindings,
            String potionName, List<JsonNode> organizerChecklist, String notes, List<JsonNode> participantScores,
            String remarks) {
        @Override
        public String toString() {
            return "AfterReportSubmission";
        }
    }

    record Payload(String location, String name, List<TimeRange> timeRanges, long findings, Long headcount,
            Long personalFindings, String potionName, List<Boolean> organizerChecklist, String notes,
            List<Integer> participantScores, String remarks) {
        @Override
        public String toString() {
            return "AfterReportPayload";
        }
    }

    record ReportKey(LocalDate date, String slot, DistrictKey district, Role role) {}
    record Draft(ReportKey key, Payload payload, String accountId) {}
    record Row(String id, ReportKey key, Payload payload, String updatedAt, String memberId) {
        Row(String id, ReportKey key, Payload payload, String updatedAt) {
            this(id, key, payload, updatedAt, null);
        }
    }

    public record Report(String id, Role role, LocalDate date, String slot, String regionCode, String districtCode,
            String location, String name, List<TimeRange> timeRanges, long findings, Long headcount,
            Long personalFindings, String potionName, List<Boolean> organizerChecklist, String notes,
            List<Integer> participantScores, String remarks, String updatedAt) {
        static Report from(Row row) {
            ReportKey key = row.key();
            Payload p = row.payload();
            DistrictKey district = key.district();
            return new Report(row.id(), key.role(), key.date(), key.slot(), district == null ? null : district.regionCode(),
                    district == null ? null : district.districtCode(), p.location(), p.name(), p.timeRanges(), p.findings(), p.headcount(),
                    p.personalFindings(), p.potionName(), p.organizerChecklist(), p.notes(), p.participantScores(),
                    p.remarks(), row.updatedAt());
        }

        @Override
        public String toString() {
            return "AfterReport[id=" + id + "]";
        }
    }

    public record DistrictOption(String regionCode, String districtCode, String label) {}
    public record Options(List<DistrictOption> districts, List<String> slots, List<String> locations,
            List<String> organizerChecks, List<String> participantChecks, boolean canSchedule) {}

    public record Page(List<Report> items, long total, int page, int size) {}

    public record NameMember(String id, String name, String regionCode, String districtCode, String className) {
        public DistrictKey district() { return DistrictKey.valid(regionCode, districtCode) ? new DistrictKey(regionCode, districtCode) : null; }
        @Override public String toString() { return "AfterReportNameMember"; }
    }
    public record NameSource(String id, Role role, LocalDate date, String name, String memberId,
            String regionCode, String districtCode, String revision, int activityRows) {
        public DistrictKey district() { return DistrictKey.valid(regionCode, districtCode) ? new DistrictKey(regionCode, districtCode) : null; }
        @Override public String toString() { return "AfterReportNameSource[id=" + id + "]"; }
    }
    public record NameOptions(NameSource source, List<NameMember> members) {}
    public record NameCorrection(String memberId, String revision) {
        @Override public String toString() { return "AfterReportNameCorrection"; }
    }
    public record NameApplied(String id, String name, String regionCode, String districtCode, int activityRows) {
        @Override public String toString() { return "AfterReportNameApplied[id=" + id + "]"; }
    }

    public record Analysis(List<PeriodTotals> daily, List<PeriodTotals> monthly,
            List<ChecklistTotals> checklist, long opinionCount, List<OpinionTheme> opinionThemes,
            Overview overview, List<BreakdownTotals> locations, List<BreakdownTotals> slots,
            List<OrganizerChecklistTotals> organizerChecklist, List<OpinionDetail> opinions) {}

    public record Overview(int activeDays, long organizerMinutes, long participantMinutes,
            long organizerPersonalFindings, long personalFindingReports, long unassignedReports,
            long missingTimeReports, long zeroFindingOrganizerReports, long zeroFindingParticipantReports,
            long unclassifiedOpinionReports) {}
    public record BreakdownTotals(String label, long organizerReports, long participantReports,
            long organizerFindings, long participantFindings, long organizerMinutes, long participantMinutes,
            long participantTimedReports) {}
    public record OrganizerChecklistTotals(String label, long yes, long no, long unanswered, long total,
            Double yesRate) {}
    public record OpinionDetail(String id, Role role, LocalDate date, String location, String text,
            List<String> themes) {
        @Override public String toString() { return "AfterReportOpinion[id=" + id + "]"; }
    }

    public record OpinionTheme(String label, long reports) {}

    public record PeriodTotals(String period, long organizerReports, long participantReports, long headcount,
            long organizerFindings, long participantFindings) {}

    public record ChecklistTotals(String label, long score1, long score2, long score3, long total,
            Double score3Rate) {}

    record Filter(LocalDate from, LocalDate to, List<DistrictKey> districts, boolean includeUnassigned,
            Role role, String name, int page, int size) {
        boolean hasScope() {
            return includeUnassigned || !districts.isEmpty();
        }

        public long offset() {
            return ((long) page - 1) * size;
        }

        public String nameLike() {
            return name == null ? null : "%" + name.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%";
        }
    }
}
