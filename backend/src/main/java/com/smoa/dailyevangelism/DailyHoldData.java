package com.smoa.dailyevangelism;

import java.util.List;
import java.util.Map;

/** Only Item/ListView are sent to the browser; source forms remain inside the server. */
public final class DailyHoldData {
    private DailyHoldData() {}

    public record Delete(String revision) {}
    public record Submit(String date, String regionCode, String districtCode, String revision,
            String reason, String requestId) {}
    public record Item(String holdId, String personId, String applicationId, String name, String date,
            String reason, String revision, boolean canResubmit, String kind) {
        public Item(String holdId,String personId,String applicationId,String name,String date,String reason,String revision,boolean canResubmit){
            this(holdId,personId,applicationId,name,date,reason,revision,canResubmit,"DISTRICT_HOLD");
        }
    }
    public record ListView(List<Item> items) {}
    public record Header(String state, String personId, String holdDate, String regionCode, String districtCode,
            String applicationId, String revision, boolean suppressOriginalFinding, String detail,List<String> sheetIds) {
        public Header { sheetIds=sheetIds==null?List.of():List.copyOf(sheetIds); }
        public Header(String state,String personId,String holdDate,String regionCode,String districtCode,
                String applicationId,String revision,boolean suppressOriginalFinding,String detail) {
            this(state,personId,holdDate,regionCode,districtCode,applicationId,revision,suppressOriginalFinding,detail,List.of());
        }
        @Override public String toString() { return "DailyHoldHeader[state="+state+",detail=protected]"; }
    }
    public record Event(String at, String actorId, String actorName, String action, String reason,
            String cycleId, String newPersonId) {}
    record Detail(String name, String reason, String requestId, String sourceRevision,
            Map<String,String> form, Map<String,String> originalForm, List<Event> history) {
        @Override public String toString() { return "DailyHoldDetail[protected]"; }
    }
}
