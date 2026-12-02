package com.smoa.analysis;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.smoa.analysis.AnalysisData.Filter;
import com.smoa.analysis.AnalysisData.Rows;
import com.smoa.callingsheet.PhoneMasker;
import com.smoa.permission.DistrictKey;

final class DailyWorkAnalysis {
    static final List<String> DIMENSIONS = List.of("개인별","지역별","구역별","반별","시간대별","일자별");
    record Total(String label,int workers,int days,int activities,Long minutes,int findings,int missingTime) {}
    record Ranking(String label,int findings) {}
    record Segment(LocalDate day,String district,String className,String worker,LocalTime start,LocalTime end,Integer minutes) {}
    record Summary(long findings,int activityCount,Map<String,List<Total>> groups,List<Segment> segments,
                   List<Total> workerTotals,List<Ranking> classFindings) {}
    private record Group(String identity,String label) {
        Group(String label) { this(label,label); }
    }
    private record Worker(String id,String name,DistrictKey district) {
        String identity() { return id==null || id.isBlank() ? district+"/"+text(name) : id; }
    }
    private static final class Count {
        final String label;
        final Set<LocalDate> days=new HashSet<>();
        final Set<String> workers=new HashSet<>();
        int activities,findings,missingTime;
        long minutes;
        Count(String label) { this.label=label; }
        void activity(LocalDate day,Worker worker,Integer duration) {
            days.add(day);
            workers.add(worker.identity());
            activities++;
            if(duration==null)missingTime++;
            else minutes+=duration;
        }
        Total result() { return new Total(label,workers.size(),days.size(),activities,
                activities>0 && missingTime==activities ? null : minutes,findings,missingTime); }
    }

    private DailyWorkAnalysis() {}

    static Summary summarize(Filter period,Rows input,Map<DistrictKey,String> districts,Map<String,String> classes,int segmentLimit) {
        var groups=new LinkedHashMap<String,Map<String,Count>>();
        DIMENSIONS.forEach(label->groups.put(label,new LinkedHashMap<>()));
        var segments=new ArrayList<Segment>();
        var workerTotals=new LinkedHashMap<String,Count>();
        var classFindings=new LinkedHashMap<String,Integer>();
        for(var activity:input.activities()) {
            if(!period.includes(activity.date()))continue;
            var worker=new Worker(activity.workerId(),activity.workerName(),activity.district());
            var day=activity.date();
            var dimensions=dimensions(worker,day,activity.className(),districts,classes);
            var start=activity.start();
            var end=activity.end();
            Integer minutes=start==null||end==null?null:Math.floorMod(minute(end)-minute(start),1440);
            for(var entry:dimensions.entrySet()) count(groups,entry.getKey(),entry.getValue()).activity(day,worker,minutes);
            workerTotals.computeIfAbsent(worker.identity(),key->new Count(dimensions.get("개인별").label())).activity(day,worker,minutes);
            if(minutes==null) count(groups,"시간대별",hour(null)).activity(day,worker,null);
            else if(minutes>0) {
                // 자정을 넘겨 같은 시각대에 두 번 걸칠 때도 이 활동 구간은 한 건이다.
                var perHour=new LinkedHashMap<Integer,Integer>();
                int until=minute(start)+minutes;
                for(int at=minute(start);at<until;) {
                    int next=Math.min(until,(at/60+1)*60);
                    perHour.merge((at/60)%24,next-at,Integer::sum);
                    at=next;
                }
                perHour.forEach((h,length)->count(groups,"시간대별",hour(LocalTime.of(h,0))).activity(day,worker,length));
            }
            if(segments.size()<segmentLimit)segments.add(new Segment(day,districtName(worker,districts),classLabel(activity.className(),classes),
                    text(worker.name()),start,end,minutes));
        }
        long findings=0;
        for(var finding:input.findings()) {
            if(!period.includes(finding.date()))continue;
            findings++;
            var worker=new Worker(finding.workerId(),finding.workerName(),finding.district());
            var dimensions=dimensions(worker,finding.date(),finding.className(),districts,classes);
            for(var entry:dimensions.entrySet()) count(groups,entry.getKey(),entry.getValue()).findings++;
            count(groups,"시간대별",hour(finding.time())).findings++;
            workerTotals.computeIfAbsent(worker.identity(),key->new Count(dimensions.get("개인별").label())).findings++;
            classFindings.merge(classLabel(finding.className(),classes),1,Integer::sum);
        }
        var view=new LinkedHashMap<String,List<Total>>();
        groups.forEach((label,values)->view.put(label,values.values().stream().map(Count::result)
                .sorted(Comparator.comparing(Total::label)).toList()));
        int activityCount=view.get("일자별").stream().mapToInt(Total::activities).sum();
        return new Summary(findings,activityCount,view,List.copyOf(segments),workerTotals.values().stream().map(Count::result)
                .sorted(Comparator.comparing(Total::label)).toList(),
                classFindings.entrySet().stream().map(e->new Ranking(e.getKey(),e.getValue())).toList());
    }

    private static Count count(Map<String,Map<String,Count>> groups,String dimension,Group group) {
        return groups.get(dimension).computeIfAbsent(group.identity(),ignored->new Count(group.label()));
    }

    private static Map<String,Group> dimensions(Worker worker,LocalDate day,String className,
            Map<DistrictKey,String> districts,Map<String,String> classes) {
        String district=districtName(worker,districts);
        String[] area=district.split(" / ",2);
        return Map.of("개인별",new Group(worker.identity()+"/"+worker.district(),text(worker.name())+" · "+district),
                "지역별",new Group(worker.district()==null?"":worker.district().regionCode(),area.length==2?area[0]:"미입력"),
                "구역별",new Group(String.valueOf(worker.district()),district),
                "반별",new Group(worker.district()+"/"+className,district+" / "+classLabel(className,classes)),
                "일자별",new Group(day.toString()));
    }

    private static String classLabel(String code,Map<String,String> classes) {
        return text(code==null ? null : classes.getOrDefault(code,code));
    }
    private static String districtName(Worker worker,Map<DistrictKey,String> districts) {
        return worker.district()==null?"미입력":text(districts.get(worker.district()));
    }

    private static int minute(LocalTime time) { return time.getHour()*60+time.getMinute(); }

    private static Group hour(LocalTime time) {
        return new Group(time==null?"미입력":String.format(java.util.Locale.ROOT,"%02d시",time.getHour()));
    }

    private static String text(String raw) {
        return raw==null||raw.isBlank()?"미입력":PhoneMasker.maskForDisplay(raw);
    }
}
