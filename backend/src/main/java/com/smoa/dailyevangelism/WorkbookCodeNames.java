package com.smoa.dailyevangelism;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

import com.smoa.dailyevangelism.DailyEvangelismData.Change;
import com.smoa.dailyevangelism.DailyEvangelismData.Stage;

/** Resolve stored common codes once per export; unknown machine codes are not workbook labels. */
final class WorkbookCodeNames {
    private final Map<String,Map<String,String>> groups=new LinkedHashMap<>();
    WorkbookCodeNames(Function<String,List<Stage>> codes) {
        for(String group:List.of("AT03","AT02","PS02","PS04","JD01")) {
            var names=new LinkedHashMap<String,String>();
            for(var code:codes.apply(group)) names.putIfAbsent(code.code(),code.name());
            groups.put(group,names);
        }
    }
    String value(String group,String raw) {
        String value=java.util.Objects.toString(raw,"").strip();
        if(value.isEmpty() || List.of("-","–","—","미입력","null").contains(value))return "";
        var names=groups.getOrDefault(group,Map.of());
        if(names.containsKey(value))return java.util.Objects.toString(names.get(value),"");
        if(names.containsValue(value))return value;
        if("PS02".equals(group) && value.matches("[0-9]{1,2}"))return value;
        // Legacy daily reports already contain Korean labels instead of code values.
        return value.codePoints().anyMatch(ch->Character.UnicodeScript.of(ch)==Character.UnicodeScript.HANGUL) ? value : "";
    }
    Change change(Change row) {
        return new Change(row.date(),row.personId(),row.name(),row.action(),row.fromStage(),row.toStage(),row.dropReason(),
                row.employeeName(),value("PS02",row.className()),row.findDate(),value("AT03",row.type1()),value("AT02",row.type2()));
    }
    Map<String,String> details(Map<String,String> details) {
        var mapped=new LinkedHashMap<>(details);
        if(mapped.containsKey("성별"))mapped.put("성별",value("PS04",mapped.get("성별")));
        if(mapped.containsKey("반"))mapped.put("반",value("PS02",mapped.get("반")));
        return Map.copyOf(mapped);
    }
    com.smoa.imports.DailySheets.Entry entry(com.smoa.imports.DailySheets.Entry entry) {
        var mapped=new LinkedHashMap<>(entry.values());
        Map.of(com.smoa.imports.DailySheets.FIRST,"AT03",com.smoa.imports.DailySheets.SECOND,"AT02",
                "분류1","AT03","분류2","AT02","성별","PS04","반","PS02","단계","JD01")
                .forEach((column,group)->{if(mapped.containsKey(column))mapped.put(column,value(group,mapped.get(column)));});
        return new com.smoa.imports.DailySheets.Entry(entry.sheet(),entry.line(),entry.region(),entry.district(),Map.copyOf(mapped),entry.detailDate(),entry.explicitPhone());
    }
}
