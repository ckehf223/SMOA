package com.smoa.dailyevangelism;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Map;

public final class DailyDeletionData {
    private DailyDeletionData() {}
    public record Submit(String date, String regionCode, String districtCode, String reason,String revision) {
        public Submit(String date,String regionCode,String districtCode,String reason){this(date,regionCode,districtCode,reason,null);}
    }
    public record Review(String decision, String note) {}
    public record Request(String id, LocalDate date, String regionCode, String districtCode, String districtName,
            String personId, String name, String introducer, String reason, String status,
            String requestedBy, String requesterName, Instant requestedAt, String fingerprint,
            String reviewedBy, String reviewerName, Instant reviewedAt, String reviewNote) {
        Request reviewed(String decision, String note, com.smoa.access.AccessGrant actor) {
            return new Request(id,date,regionCode,districtCode,districtName,personId,name,introducer,reason,decision,
                    requestedBy,requesterName,requestedAt,fingerprint,actor.accountId(),actor.account().displayName(),Instant.now(),note);
        }
        public View view() {
            return new View(id,date,regionCode,districtCode,districtName,personId,name,introducer,reason,status,
                    requesterName,requestedAt,reviewerName,reviewedAt,reviewNote);
        }
    }
    public record View(String id, LocalDate date, String regionCode, String districtCode, String districtName,
            String personId, String name, String introducer, String reason, String status, String requesterName,
            Instant requestedAt, String reviewerName, Instant reviewedAt, String reviewNote) {}
    public record Detail(View request, boolean canReview, boolean canApprove, String message, Map<String,Long> impact) {}

    static String digest(Object value) {
        try {
            var json = new com.fasterxml.jackson.databind.ObjectMapper().findAndRegisterModules();
            json.configure(com.fasterxml.jackson.databind.SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS,true);
            return org.apache.commons.codec.digest.DigestUtils.sha256Hex(json.writeValueAsBytes(value));
        } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
            throw new IllegalStateException("삭제 검토 정보를 확인할 수 없습니다.");
        }
    }
    static DailyEvangelismData.Snapshot without(DailyEvangelismData.Snapshot original, String personId) {
        var details = original.details() == null ? null : new java.util.LinkedHashMap<>(original.details());
        if (details != null) details.remove(personId);
        return new DailyEvangelismData.Snapshot(original.members(),
                original.targets().stream().filter(t -> !t.personId().equals(personId)).toList(), original.activity(),
                original.changes().stream().filter(t -> !t.personId().equals(personId)).toList(),details);
    }
}
