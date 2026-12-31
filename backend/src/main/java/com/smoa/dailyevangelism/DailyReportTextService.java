package com.smoa.dailyevangelism;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.access.AccessGrant;
import com.smoa.common.ApiException;
import com.smoa.dailyevangelism.DailyEvangelismData.DistrictOption;
import com.smoa.dailyevangelism.DailyEvangelismData.Employee;
import com.smoa.dailyevangelism.DailyEvangelismData.RecordedActivity;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.ScopeType;
import com.smoa.program.ProgramAction;
import com.smoa.reference.ReferenceRepository;

/** Regional copy-ready reports over saved attendance and current managed target milestones. */
@Service
public class DailyReportTextService {
    private final DailyEvangelismRepository records;
    private final DailyReportTextMilestones milestones;
    private final ReferenceRepository reference;

    DailyReportTextService(DailyEvangelismRepository records,DailyReportTextMilestones milestones,ReferenceRepository reference) {
        this.records=records; this.milestones=milestones; this.reference=reference;
    }

    public record Report(LocalDate date,String regionCode,String regionName,LocalDate weekFrom,LocalDate weekTo,
            String dailyText,String weeklyText) {}
    private record Attendance(DistrictKey district,String districtName,RecordedActivity row) {}
    private static final String LEADER_GROUP="부장가편";
    private static final List<String> METRICS=List.of("findB","manpik","findA","hapB");
    private static final Comparator<Attendance> ORDER=Comparator
            .comparingInt((Attendance entry)->leader(entry) ? -1 : ActivityRosterOrder.number(entry.districtName()))
            .thenComparing(Attendance::districtName,ActivityRosterOrder::names)
            .thenComparingInt(entry->ActivityRosterOrder.roleRank(entry.row().titleName()))
            .thenComparing(entry->entry.row().name(),ActivityRosterOrder::names)
            .thenComparingLong(entry->entry.row().employeeId());

    @Transactional(readOnly=true)
    public Report report(AccessGrant grant,String rawDate,String regionCode) {
        DailyEvangelismService.require(grant,ProgramAction.READ);
        var allowed=grant.scopeFor(DailyEvangelismRules.PROGRAM,ProgramAction.READ);
        if(allowed.type()!=ScopeType.ALL)
            throw ApiException.forbidden("REGIONAL_REPORT_SCOPE","지역 전체 전도일보를 조회할 권한이 필요합니다.");
        var region=reference.regions().stream().filter(row->row.active() && row.regionCode().equals(regionCode)).findFirst()
                .orElseThrow(()->ApiException.badRequest("INVALID_REGION","조회할 지역을 선택해 주세요."));
        var day=DailyEvangelismRules.date(rawDate,true);
        var activeDistricts=reference.hasDistrictCalendar()?reference.activeDistrictsOn(day):reference.activeDistricts();
        var districts=(reference.hasDistrictCalendar()?reference.districtsOn(day):reference.districts()).stream().filter(row->activeDistricts.contains(row.key()) && row.key().regionCode().equals(regionCode))
                .map(row->new DistrictOption(regionCode,row.key().districtCode(),row.name(),region.name()))
                .sorted(Comparator.comparingInt((DistrictOption row)->ActivityRosterOrder.number(row.name()))
                        .thenComparing(DistrictOption::name,ActivityRosterOrder::names).thenComparing(DistrictOption::districtCode)).toList();
        if(districts.isEmpty() || districts.stream().anyMatch(row->!allowed.allows(key(row))))
            throw ApiException.forbidden("REGIONAL_REPORT_SCOPE","지역 전체 전도일보를 조회할 권한이 필요합니다.");
        var from=day.with(TemporalAdjusters.previousOrSame(DayOfWeek.SATURDAY));
        var to=from.plusDays(6);
        var previousFrom=from.minusWeeks(1);
        var previousTo=from.minusDays(1);
        var all=new ArrayList<Attendance>();
        var roster=new LinkedHashMap<Long,Attendance>();
        var sources = new ArrayList<>(districts);
        // Confirmed activities remain under their original keys. Include districts retired during this window.
        if (reference.hasDistrictCalendar()) {
            var earlier = reference.activeDistrictsOn(previousFrom);
            reference.districtsOn(previousFrom).stream()
                    .filter(d -> regionCode.equals(d.key().regionCode()) && earlier.contains(d.key())
                            && !activeDistricts.contains(d.key()) && allowed.allows(d.key()))
                    .forEach(d -> sources.add(new DistrictOption(regionCode,d.key().districtCode(),d.name(),region.name())));
        }
        for(var district:sources) {
            var key=key(district);
            var excluded=records.attendanceExclusions(key);
            var currentMembers=records.roster(key,day).stream().filter(member -> !excluded.contains(member.id())).toList();
            Map<LocalDate,Map<Long,Employee>> datedRosters=new HashMap<>();
            datedRosters.put(day,index(currentMembers));
            if (activeDistricts.contains(key)) for(var member:currentMembers) roster.putIfAbsent(member.id(),attendance(key,district.name(),day,member,0));
            var frozen=records.snapshots(key,previousFrom,to);
            var activity=new ArrayList<>(records.activity(key,previousFrom,to));
            activity.removeIf(row->frozen.containsKey(row.date()));
            frozen.forEach((date,snapshot)->activity.addAll(snapshot.activity()));
            activity.removeIf(row -> excluded.contains(row.employeeId()));
            for(var row:activity) if(row.date()!=null && row.status()>=1 && row.status()<=4) {
                if(row.titleName()==null || row.titleName().isBlank()) {
                    var date=row.date();
                    var members=datedRosters.computeIfAbsent(date,value->index(records.roster(key,value)));
                    var member=members.get(row.employeeId());
                    if(member!=null) row=new RecordedActivity(row.date(),row.employeeId(),row.name(),row.className(),row.status(),member.titleName());
                }
                all.add(new Attendance(key,district.name(),row));
            }
        }
        // Count each employee once in the reporting roster, without editing stored daily snapshots.
        all.replaceAll(entry -> {
            var row = entry.row();
            var owner = roster.get(row.employeeId());
            if (owner == null || owner.district().equals(entry.district()) || row.date().equals(day)) return entry;
            return new Attendance(owner.district(), owner.districtName(), new RecordedActivity(
                    row.date(), row.employeeId(), row.name(), owner.row().className(), row.status(), owner.row().titleName()));
        });
        var fixedLeader=ActivityRosterOrder.regionalLeader(List.of(new DailyEvangelismWorkbook.Input(
                districts.getFirst(),List.of(),List.of(),Map.of())));
        Attendance regionalLeader=roster.values().stream().filter(DailyReportTextService::leader).findFirst().orElse(null);
        if(regionalLeader==null && fixedLeader!=null) regionalLeader=new Attendance(null,LEADER_GROUP,
                new RecordedActivity(day,Long.MIN_VALUE,fixedLeader.name(),fixedLeader.className(),1,"지역장"));
        var daily=strongest(all,day,day);
        var weekly=strongest(all,from,to);
        var previous=strongest(all,previousFrom,previousTo);
        boolean previousRecorded=!previous.isEmpty();
        addLeader(daily,regionalLeader,day);
        addLeader(weekly,regionalLeader,to);
        addLeader(previous,regionalLeader,previousTo);
        var keys=districts.stream().map(DailyReportTextService::key).toList();
        var data=milestones.read(keys,from,to,day);
        var arrivals=data.arrivals().stream().filter(row->keys.contains(row.district())).toList();
        var counts=new LinkedHashMap<String,Long>(); METRICS.forEach(metric->counts.put(metric,0L));
        for(var event:data.events()) if(METRICS.contains(event.metric()) && !event.date().isBefore(from) && !event.date().isAfter(to)
                && keys.contains(event.district())) counts.merge(event.metric(),event.amount(),Long::sum);
        var dailyText=daily(day,from,to,districts,daily,arrivals,counts);
        var weeklyText=weekly(from,to,weekly,previous,previousRecorded,missing(roster,weekly));
        return new Report(day,regionCode,region.name(),from,to,dailyText,weeklyText);
    }

    private static Attendance attendance(DistrictKey district,String districtName,LocalDate date,Employee employee,int status) {
        return new Attendance(district,districtName,new RecordedActivity(date,employee.id(),employee.name(),employee.className(),status,employee.titleName()));
    }

    private static Map<Long,Employee> index(List<Employee> members) {
        return members.stream().collect(Collectors.toMap(Employee::id,java.util.function.Function.identity(),(a,b)->a));
    }

    private static DistrictKey key(DistrictOption district) { return new DistrictKey(district.regionCode(),district.districtCode()); }
    private static boolean leader(Attendance row) { return ActivityRosterOrder.roleRank(row.row().titleName())==-1; }
    private static boolean active(Attendance row) { return row.row().status()>=1 && row.row().status()<=3; }
    private static String md(LocalDate date) { return date.getMonthValue()+"/"+date.getDayOfMonth(); }
    private static String name(Attendance row) { return row.row().name(); }

    private static Map<Long,Attendance> strongest(List<Attendance> rows,LocalDate from,LocalDate to) {
        Map<Long,Attendance> result=new LinkedHashMap<>();
        for(var row:rows) if(!row.row().date().isBefore(from) && !row.row().date().isAfter(to))
            result.merge(row.row().employeeId(),row,(old,next)->next.row().status()<old.row().status()
                    || next.row().status()==old.row().status() && next.row().date().isAfter(old.row().date()) ? next : old);
        return result;
    }

    private static void addLeader(Map<Long,Attendance> rows,Attendance leader,LocalDate date) {
        if(leader==null) return;
        rows.values().removeIf(row->leader(row) || row.row().employeeId()==leader.row().employeeId());
        var activity=leader.row();
        rows.put(activity.employeeId(),new Attendance(null,LEADER_GROUP,new RecordedActivity(date,activity.employeeId(),activity.name(),activity.className(),1,"지역장")));
    }

    private static int missing(Map<Long,Attendance> roster,Map<Long,Attendance> recorded) {
        return (int)roster.entrySet().stream().filter(entry->!leader(entry.getValue()) && !recorded.containsKey(entry.getKey())).count();
    }

    private static long activeCount(Map<Long,Attendance> rows) { return rows.values().stream().filter(DailyReportTextService::active).count(); }

    private static void addArrivals(List<String> lines,List<DailyReportTextMilestones.Arrival> arrivals,String metric,String label) {
        var names=arrivals.stream().filter(row->metric.equals(row.metric()))
                .collect(Collectors.toMap(DailyReportTextMilestones.Arrival::personId,DailyReportTextMilestones.Arrival::name,(a,b)->a))
                .values().stream().sorted(ActivityRosterOrder::names).toList();
        if(!names.isEmpty()) lines.add("신규 "+label+" "+names.size()+"명("+String.join(" ",names)+")");
    }

    private static String daily(LocalDate day,LocalDate from,LocalDate to,List<DistrictOption> districts,Map<Long,Attendance> activity,
            List<DailyReportTextMilestones.Arrival> arrivals,Map<String,Long> counts) {
        var lines=new ArrayList<String>();
        long active=activeCount(activity);
        lines.add(md(day)+" ("+"월화수목금토일".charAt(day.getDayOfWeek().getValue()-1)+") 전도 일일 보고 현황");
        lines.add("- 활동자수 "+active+"명");
        addArrivals(lines,arrivals,"findA","찾A");
        addArrivals(lines,arrivals,"hapB","합B");
        lines.add("");
        lines.add("*"+md(from)+"~"+md(to)+" 찾B/만픽/찾A/합B 주간데이터(토~금)");
        lines.add(METRICS.stream().map(metric->String.format(java.util.Locale.ROOT,"%02d",counts.get(metric))).collect(Collectors.joining("/")));
        lines.add(""); lines.add("활동자 "+active+"명");
        activity.values().stream().filter(row->leader(row)&&active(row)).sorted(ORDER).map(DailyReportTextService::name).forEach(lines::add);
        for(var district:districts) {
            String label=district.name().matches("[0-9]+구역")?district.name().replace("구역",""):district.name();
            var names=activity.values().stream().filter(row->!leader(row)&&active(row)&&key(district).equals(row.district()))
                    .sorted(ORDER).map(DailyReportTextService::name).collect(Collectors.joining(" "));
            lines.add(label+(names.isEmpty()?"":" "+names));
        }
        return String.join("\n",lines);
    }

    private static String weekly(LocalDate from,LocalDate to,Map<Long,Attendance> now,Map<Long,Attendance> before,boolean previousRecorded,int missing) {
        var lines=new ArrayList<String>(); lines.add("["+md(from)+"-"+md(to)+" 활동자]");
        var labels=List.of("적극적활동","전도비후원","소극적활동","미활동");
        for(int code=1;code<=4;code++) {
            int status=code;
            var rows=now.values().stream().filter(row->row.row().status()==status).sorted(ORDER).toList();
            lines.add(""); lines.add("("+code+") "+labels.get(code-1)+": "+rows.size()+"명");
            grouped(lines,rows);
        }
        lines.add("");
        var inactive=now.entrySet().stream().filter(entry->entry.getValue().row().status()==4 && before.containsKey(entry.getKey()) && active(before.get(entry.getKey())))
                .map(Map.Entry::getValue).sorted(ORDER).toList();
        var activated=now.entrySet().stream().filter(entry->active(entry.getValue()) && before.containsKey(entry.getKey()) && before.get(entry.getKey()).row().status()==4)
                .map(Map.Entry::getValue).sorted(ORDER).toList();
        lines.add("●활동자 → 비활동자 ("+inactive.size()+"명)"); grouped(lines,inactive);
        lines.add(""); lines.add("●비활동자 → 활동자 ("+activated.size()+"명)"); grouped(lines,activated);
        lines.add("");
        if(previousRecorded) {
            long difference=activeCount(now)-activeCount(before);
            String change=difference==0?"변동이 없습니다.":Math.abs(difference)+"명 "+(difference>0?"증가":"감소")+"하였습니다.";
            lines.add("전주 대비 활동자는 "+change+" ("+activeCount(before)+"명 → "+activeCount(now)+"명)");
        } else lines.add("전주 활동 기록이 없어 전주 대비 증감과 전환을 계산하지 않았습니다.");
        if(missing>0) { lines.add(""); lines.add("※ 구성원 활동 미기록 "+missing+"명은 집계에서 제외했습니다."); }
        return String.join("\n",lines);
    }

    private static void grouped(List<String> lines,List<Attendance> rows) {
        var groups=new LinkedHashMap<String,List<String>>();
        for(var row:rows) {
            String group=leader(row)?LEADER_GROUP:row.districtName();
            groups.computeIfAbsent(group,ignored->new ArrayList<>()).add(name(row));
        }
        groups.forEach((district,names)->lines.add("-"+district+": "+String.join(" ",names)));
    }
}
