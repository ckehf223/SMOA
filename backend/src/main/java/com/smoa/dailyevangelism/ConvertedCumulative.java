package com.smoa.dailyevangelism;

import static com.smoa.dailyevangelism.DailyEvangelismService.safe;
import static com.smoa.dailyevangelism.DailyEvangelismWorkbook.blankCell;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.Comparator;
import java.util.List;
import org.apache.poi.ss.usermodel.Row;
import com.smoa.dailyevangelism.DailyEvangelismData.DistrictOption;
import com.smoa.dailyevangelism.DailyEvangelismWorkbook.Table;
import com.smoa.imports.DailySheets;
import com.smoa.imports.DailySheets.Entry;

/** Applies the changes in a desktop daily report to the cumulative target sheets. */
final class ConvertedCumulative {
    private static final List<String> STAGES = List.of("찾B","만픽","찾A","합B","합A","영따","복음방","신카접수","센터등록","입교");
    private static final List<String> DETAILS = List.of("반","도구","성별","나이","거주지","찾기장소","찾기시간","상담사","교사지역","교사구역","교사반","연락처");

    private ConvertedCumulative() {}

    static void apply(Table finding, Table teacher, DistrictOption district, DailySheets.Data report,
            boolean newWorkbook, boolean fromClean,List<String> warnings) {
        var ordered = report.rows().stream().sorted(Comparator.comparing((Entry row)->dropped(row,fromClean))
                .thenComparingInt(row -> STAGES.indexOf(DailyEvangelismWorkbook.milestoneStage(stage(row))))
                .thenComparingInt(row -> DailyTargetHistory.stageRank(stage(row)))).toList();
        for (Entry entry : ordered) {
            String warning = applyTarget(finding,teacher,district,report.date(),entry,newWorkbook,fromClean);
            if (warning != null) warnings.add(district.name()+" "+safe(entry.get("대상자"))+" · "+warning);
        }
    }

    private static boolean dropped(Entry row,boolean fromClean) {
        return !blankCell(row.get("탈락")) && (!fromClean || !"상신".equals(DailySheets.key(row.get("탈락사유"))));
    }

    private static String stage(Entry row) {
        String stage=DailySheets.FIND.equals(row.sheet()) && row.get("단계").isBlank() ? "찾B" : row.get("단계");
        stage=DailyEvangelismWorkbook.canonicalStage(stage);
        return DailySheets.FIND.equals(row.sheet()) && "찾B".equals(stage) && !row.get("만픽").isBlank()
                && row.get("탈락").isBlank() ? "만픽" : stage;
    }

    private static String applyTarget(Table finding, Table teacher, DistrictOption district, LocalDate day, Entry e, boolean newWorkbook, boolean fromClean) {
        String actualStage=stage(e);
        String stage=DailyEvangelismWorkbook.milestoneStage(actualStage);
        int level=STAGES.indexOf(stage);
        if (level<0) return "누적에 반영할 단계를 확인해 주세요.";
        if (e.get("대상자").isBlank() || e.get("인도자").isBlank()) return "대상자와 인도자를 확인해 주세요.";
        Table table=level<3 ? finding : teacher;
        var matches=matches(table,district,e);
        var active=narrow(table,matches.stream().filter(row -> blankCell(table.text(row,"탈락일"))).toList(),e);
        var closed=matches.stream().filter(row -> !blankCell(table.text(row,"탈락일"))).toList();
        LocalDate found=date(e.get("찾B"));
        if (found!=null && found.isAfter(day)) return "찾B 날짜가 보고일보다 늦습니다.";
        if (dropped(e,fromClean)) {
            LocalDate dropDate=date(e.get("탈락"));
            if (dropDate==null || dropDate.isAfter(day) || (found!=null && dropDate.isBefore(found))) return "탈락일을 확인해 주세요.";
            var candidates=narrow(table,matches.stream().filter(row -> {
                LocalDate started=table.readDate(row,"찾B",day);
                return dropDate.equals(table.readDate(row,"탈락일",day))
                        || (blankCell(table.text(row,"탈락일")) && (started==null || !started.isAfter(dropDate)));
            }).toList(),e);
            if (candidates.size()>1) return "탈락에 일치하는 대상자가 여러 명입니다.";
            if (candidates.isEmpty() && (!newWorkbook || !matches.isEmpty())) return "탈락을 반영할 기존 대상자 행을 확인해 주세요.";
            Row row=candidates.isEmpty() ? null : candidates.getFirst();
            if (row!=null && (!table.canDrop(row,dropDate,e.get("탈락사유")) || table.hasLaterMilestone(row,dropDate)))
                return "기존 탈락일·사유와 수식 또는 이후 단계 날짜를 확인해 주세요.";
            if (row==null) {
                row=append(table,district,e,null,null);
                table.put(row,"현재단계",actualStage);
                table.put(row,"찾B",found);
            }
            table.close(row,dropDate,e.get("탈락사유"));
            return null;
        }
        String heading=switch(stage) {case "복음방" -> "복신";case "합A" -> "합A\n(육따)";default -> stage;};
        LocalDate explicitStageDate=fromClean ? date(e.get(heading)) : null;
        if (blankCell(e.get("탈락")) && !blankCell(e.get("탈락사유"))) return "탈락 사유에 해당하는 탈락일을 확인해 주세요.";
        if (fromClean && !blankCell(e.get("탈락"))) {
            if (explicitStageDate==null || explicitStageDate.isAfter(day)) return "상신할 단계와 적용일을 확인해 주세요.";
        }
        boolean fresh=DailySheets.FIND.equals(e.sheet()) && level==0;
        if (fresh && found==null) return "신규 찾B 날짜를 확인해 주세요.";
        if (fresh && narrow(table,matches,e).stream().anyMatch(row -> found.equals(table.readDate(row,"찾B",day)))) return null;
        if (!fresh && active.size()>1) return "단계에 일치하는 대상자가 여러 명입니다.";
        if (!fresh && active.isEmpty() && matches.stream().anyMatch(row->blankCell(table.text(row,"탈락일"))))
            return "기존 대상자의 연락처 또는 찾B 날짜가 다릅니다. 연결을 확인해 주세요.";
        Row target=fresh || active.isEmpty() ? null : active.getFirst();
        boolean sameBokshin=target!=null && "복음방".equals(stage)
                && "복음방".equals(DailyEvangelismWorkbook.milestoneStage(table.text(target,"현재단계")));
        LocalDate detail=date(e.detailDate());
        if (detail==null && level==1) detail=date(e.get("만픽"));
        LocalDate milestone=fresh ? found : explicitStageDate!=null ? explicitStageDate : day;
        if (target==null) {
            boolean blockedByClosure=false;
            for (Row row : closed) {
                LocalDate closedOn=table.readDate(row,"탈락일",day), prior=table.readDate(row,stage,day);
                if (closedOn!=null && !closedOn.isBefore(milestone) && (milestone.equals(prior) || (level==1 && prior!=null && prior.equals(detail)))) return null;
                if (closedOn==null || !closedOn.isBefore(milestone)) blockedByClosure=true;
            }
            if (blockedByClosure) return "이전 탈락일과 신규 등록 날짜를 확인해 주세요.";
            if (table==finding && matches(teacher,district,e).stream().anyMatch(row -> blankCell(teacher.text(row,"탈락일"))))
                return "교사DB에서 진행 중인 대상자의 단계를 확인해 주세요.";
        }
        if (level==1 && detail!=null && (target==null || detail.equals(table.readDate(target,stage,day)))) {
            boolean afterClosure=true;
            for (Row row : closed) {
                LocalDate closedOn=table.readDate(row,"탈락일",day);
                if (closedOn==null || !detail.isAfter(closedOn)) afterClosure=false;
            }
            if (target!=null || afterClosure) milestone=detail;
        }
        if (milestone.isAfter(day) || !table.has(stage)) return "단계의 날짜 또는 엑셀 열을 확인해 주세요.";
        for(String earlier:STAGES.subList(0,level)) {
            LocalDate supplied=date(e.get(switch(earlier){case "합A"->"합A\n(육따)";case "복음방"->"복신";default->earlier;}));
            if(supplied!=null && supplied.isAfter(milestone))return "이전 단계 날짜가 이번 단계 날짜보다 늦습니다.";
        }
        if (target!=null) {
            if (!sameBokshin && !table.canRecordStage(target,stage,milestone)) return "기존 단계 날짜와 수식을 확인해 주세요.";
            for (String earlier : STAGES.subList(0,level)) {
                LocalDate prior=table.readDate(target,earlier,day);
                if (prior!=null && prior.isAfter(milestone)) return "이전 단계 날짜가 이번 단계 날짜보다 늦습니다.";
            }
        }
        Row source=null;
        if (level==3) {
            var sources=narrow(finding,matches(finding,district,e).stream().filter(row -> blankCell(finding.text(row,"탈락일"))).toList(),e);
            if (sources.size()>1) return "상신할 찾기DB의 대상자가 여러 명입니다.";
            if (!sources.isEmpty()) {
                source=sources.getFirst();
                if (!finding.canClose(source,milestone,"상신") || finding.hasLaterMilestone(source,milestone))
                    return "상신할 찾기DB의 기존 탈락 정보·수식과 단계 날짜를 확인해 주세요.";
            }
        }
        if (target==null) {
            target=append(table,district,e,finding,source);
            if (source!=null) for (String step : STAGES.subList(0,3)) table.put(target,step,finding.readDate(source,step,day));
            if (level==1) table.put(target,"찾B",milestone);
        }
        // A later stage does not prove when an earlier stage happened. Fill only actual supplied
        // dates, including missing cells in a cumulative row that already exists.
        for(String step:STAGES.subList(0,level)) {
            String value=e.get(switch(step){case "합A"->"합A\n(육따)";case "복음방"->"복신";default->step;});
            LocalDate recorded=date(value);
            if(recorded!=null && !recorded.isAfter(milestone)) table.putIfBlank(target,step,recorded);
        }
        int priorLevel=STAGES.indexOf(DailyEvangelismWorkbook.milestoneStage(table.text(target,"현재단계")));
        for (int i=level+1;i<STAGES.size();i++) if (table.readDate(target,STAGES.get(i),day)!=null) priorLevel=i;
        String priorStage=DailyEvangelismWorkbook.canonicalStage(table.text(target,"현재단계"));
        boolean advance=priorLevel<=level && !(sameBokshin && !"복음방".equals(priorStage)
                && ("복음방".equals(actualStage) || StageRollback.backward(priorStage,actualStage)));
        if (advance) table.put(target,"현재단계",actualStage);
        if (!sameBokshin) table.put(target,stage,milestone);
        if(advance && !table.hasLaterMilestone(target,milestone))
            DailyEvangelismWorkbook.fillTeacher(table,target,e.values(),stage);
        if (source!=null) finding.close(source,milestone,"상신");
        return null;
    }

    private static LocalDate date(String value) {
        if (value==null || value.isBlank()) return null;
        try {return LocalDate.parse(value);}
        catch (DateTimeParseException ex) {throw DailySheets.invalid("일보의 단계 날짜와 탈락일을 확인해 주세요.");}
    }

    private static List<Row> matches(Table table, DistrictOption district, Entry e) {
        return table.matches(district,"",e.get("대상자"),e.get("인도자"),null,null);
    }

    private static List<Row> narrow(Table table,List<Row> candidates,Entry e) {
        String phone=DailySheets.phone(java.util.Objects.toString(e.explicitPhone(),""));
        var found=date(e.get("찾B"));
        return candidates.stream().filter(row->{
            String recorded=DailySheets.phone(table.text(row,"연락처"));
            if(!phone.isEmpty()&&!recorded.isEmpty()&&!phone.equals(recorded))return false;
            if(found==null)return true;
            LocalDate started=table.readDate(row,"찾B",found);
            return started==null||found.equals(started);
        }).toList();
    }

    private static Row append(Table table,DistrictOption district,Entry e,Table source,Row previous) {
        Row target=table.addRow();
        table.put(target,"지역",district.regionName());
        table.put(target,"구역",district.name());
        for (String field:List.of("대상자","인도자",DailySheets.FIRST,DailySheets.SECOND)) {
            String value=previous==null ? "" : source.text(previous,field);
            table.put(target,field,safe(blankCell(value) ? e.get(field) : value));
        }
        for (String field:DETAILS) {
            String value=previous==null ? "" : source.text(previous,field);
            table.put(target,field,safe(blankCell(value) ? e.get(field) : value));
        }
        return target;
    }
}
