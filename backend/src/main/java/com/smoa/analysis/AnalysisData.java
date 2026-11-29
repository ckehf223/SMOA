package com.smoa.analysis;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;

import com.smoa.permission.DistrictKey;

public final class AnalysisData {
    private AnalysisData() {}

    public record Filter(LocalDate from, LocalDate to, String regionCode, String districtCode, boolean roadOnly) {
        public boolean includes(LocalDate date) {
            return date != null && (from == null || !date.isBefore(from)) && (to == null || !date.isAfter(to));
        }

        Filter startingOn(LocalDate first) {
            return new Filter(first, to, regionCode, districtCode, roadOnly);
        }
    }

    public record Finding(LocalDate date, LocalTime time, String regionCode, String districtCode, String place,
            String classification, LocalDate manpikDate, LocalDate findADate, String workerId, String workerName,
            String className, String jobCode, Integer age, String gender, String residence) {
        public Finding(LocalDate date, LocalTime time, String regionCode, String districtCode, String place,
                String classification, LocalDate manpikDate, LocalDate findADate, String workerId, String workerName,
                String className) {
            this(date, time, regionCode, districtCode, place, classification, manpikDate, findADate, workerId, workerName,
                    className, null, null, null, null);
        }

        public Finding(LocalDate date, LocalTime time, String regionCode, String districtCode, String place,
                String classification, LocalDate manpikDate, LocalDate findADate, String workerId, String workerName) {
            this(date, time, regionCode, districtCode, place, classification, manpikDate, findADate, workerId, workerName, null);
        }

        public DistrictKey district() {
            return key(regionCode, districtCode);
        }
    }

    public record Activity(LocalDate date, LocalTime start, LocalTime end, String regionCode, String districtCode,
            String workerId, String workerCode, String workerName, String jobCode, String place, String memo,
            String classification, Boolean manager, String className, String sessionKey) {
        public Activity(LocalDate date, LocalTime start, LocalTime end, String regionCode, String districtCode,
                String workerId, String workerCode, String workerName, String jobCode, String place, String memo,
                String classification, Boolean manager) {
            this(date, start, end, regionCode, districtCode, workerId, workerCode, workerName, jobCode, place, memo,
                    classification, manager, null, null);
        }

        public DistrictKey district() {
            return key(regionCode, districtCode);
        }
    }

    public record Member(String id, String name, String regionCode, String districtCode, String jobCode, String className) {
        public Member(String id, String name, String regionCode, String districtCode) {
            this(id, name, regionCode, districtCode, null, null);
        }

        public DistrictKey district() {
            return key(regionCode, districtCode);
        }
    }

    public record GoalAttainment(String stageId, LocalDate day, String regionCode, String districtCode, String className,
            long count) {}

    public record Rows(List<Finding> findings, List<Activity> activities) {}

    private static DistrictKey key(String region, String district) {
        return DistrictKey.valid(region, district) ? new DistrictKey(region, district) : null;
    }
}
