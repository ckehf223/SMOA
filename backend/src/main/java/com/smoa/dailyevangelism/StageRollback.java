package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.Consumer;
import com.smoa.common.ApiException;

/** An earlier stage keeps its original arrival; only open later milestones may be cleared. */
final class StageRollback {
    static final Map<String,Integer> DATES = Map.of("manpikDate",1,"findADate",2,"habBDate",3,
            "habADate",4,"youngTtaDate",5,"bokshinDate",6,"cardReceivedDate",8,"centerRegisteredDate",9);
    static int rank(String raw) {
        return switch (java.util.Objects.toString(raw,"").replaceAll("\\s+","").toUpperCase(java.util.Locale.ROOT)) {
            case "CB","찾B" -> 0; case "MP","만픽" -> 1; case "CA","찾A" -> 2;
            case "HB","합B" -> 3; case "HA","합A","합A(육따)","육따" -> 4;
            case "YD","영따","따기" -> 5; case "BB","BS","복B","복신","복음방" -> 6;
            case "BA","복A" -> 7; case "SC","신카접수","수강신청서","수신서" -> 8;
            case "SD","센터등록" -> 9; default -> -1;
        };
    }
    static boolean backward(String from,String to) { return rank(from)>=0 && rank(to)>=0 && rank(to)<rank(from); }
    static LocalDate arrival(String stage,Map<String,?> fields) {
        String key=switch(rank(stage)) {case 0->"findDate";case 1->"manpikDate";case 2->"findADate";
            case 3->"habBDate";case 4->"habADate";case 5->"youngTtaDate";case 6,7->"bokshinDate";
            case 8->"cardReceivedDate";case 9->"centerRegisteredDate";default->"";};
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
