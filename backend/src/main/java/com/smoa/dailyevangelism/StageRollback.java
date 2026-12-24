package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.Consumer;
import com.smoa.common.ApiException;

/** An earlier stage keeps its original arrival; only open later milestones may be cleared. */
final class StageRollback {
    static final Map<String,Integer> DATES = Map.of("manpikDate",rank("MP"),"findADate",rank("CA"),
            "habBDate",rank("HB"),"habADate",rank("HA"),"youngTtaDate",rank("YD"),"bokshinDate",rank("BC"),
            "cardReceivedDate",rank("SC"),"centerRegisteredDate",rank("SD"));
    static int rank(String raw) {
        return DailyTargetHistory.stageRank(raw);
    }
    static boolean backward(String from,String to) { return rank(from)>=0 && rank(to)>=0 && rank(to)<rank(from); }
    static LocalDate arrival(String stage,Map<String,?> fields) {
        String key=DailyTargetHistory.milestoneField(stage);
        if(key==null)return null;
        return DailyEvangelismRules.storedDate(java.util.Objects.toString(fields.get(key),"").replace("-",""));
    }
    static Map<String,String> cleared(String from,String to,Map<String,?> fields,LocalDate day,Consumer<LocalDate> editable) {
        if(!backward(from,to))return Map.of();
        var result=new LinkedHashMap<String,String>();
        for(var entry:DATES.entrySet()) {
            if(entry.getValue()<=rank(to))continue;
            var date=DailyEvangelismRules.storedDate(java.util.Objects.toString(fields.get(entry.getKey()),"").replace("-",""));
            if(date==null)continue;
            if(date.isAfter(day))throw ApiException.conflict("LATER_STAGE_EXISTS","보고일 이후 단계 기록이 있어 되돌릴 수 없습니다. 해당 일보를 먼저 확인해 주세요.");
            editable.accept(date);result.put(entry.getKey(),"");
        }
        return Map.copyOf(result);
    }
    static String projectedGroup(String from,String to,Map<String,?> fields,LocalDate day) {
        return backward(from,to) ? (day.equals(arrival(to,fields))?"NEW":"KEEP") : "NEW";
    }
    private StageRollback() {}
}
