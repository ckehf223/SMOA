package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import com.smoa.dailyevangelism.DailyEvangelismData.Change;
import com.smoa.dailyevangelism.DailyEvangelismData.DatedTarget;
import com.smoa.dailyevangelism.DailyEvangelismData.Person;

/** Reconstructs a target until its first effective dropout. Later work requires a new person ID. */
final class DailyTargetHistory {
    static final List<String> DATE_FIELDS = List.of("findDate","manpikDate","findADate","habBDate","habADate","youngTtaDate","bokshinDate","cardReceivedDate","centerRegisteredDate");
    private static final List<String> STAGES = List.of("CB","MP","CA","HB","HA","YD","BS","SC","SD");
    private record Event(LocalDate date, String kind, String from, String to, String reason) {}

    static int stageRank(String stage) {
        String value=java.util.Objects.toString(stage,"").replaceAll("\\s+","").toUpperCase(java.util.Locale.ROOT);
        String canonical=switch(value) {
            case "찾B" -> "CB"; case "만픽" -> "MP"; case "찾A" -> "CA"; case "합B" -> "HB";
            case "합A","합A(육따)","육따" -> "HA"; case "영따","따기" -> "YD";
            case "BA","복A" -> "BA";
            case "BB","BC","BD","복B","복C","복D","복음방","복신" -> "BS";
            case "신카접수","신커접수","신가접수","신카","수강신청서","수신서" -> "SC";
            case "센터등록" -> "SD"; default -> value;
        };
        return switch(canonical) {case "BA"->7;case "SC"->8;case "SD"->9;default->STAGES.indexOf(canonical);};
    }

    static boolean backward(Change change) {
        int from=stageRank(change.fromStage()),to=stageRank(change.toStage());
        return "STAGE".equals(change.action()) && from>=0 && to>=0 && to<from;
    }

    static String milestoneField(String stage) {
        return switch(stageRank(stage)) {case 0->"findDate";case 1->"manpikDate";case 2->"findADate";case 3->"habBDate";
            case 4->"habADate";case 5->"youngTtaDate";case 6,7->"bokshinDate";case 8->"cardReceivedDate";case 9->"centerRegisteredDate";default->null;};
    }

    private static LocalDate milestoneDate(Map<String,?> fields,String field) {
        Object value=fields.get(field);
        if(value instanceof LocalDate date)return date;
        if(value!=null && value.toString().matches("[0-9]{4}-[0-9]{2}-[0-9]{2}"))return LocalDate.parse(value.toString());
        return DailyEvangelismRules.storedDate(value);
    }

    static Change effectiveChange(Change change,Map<String,?> fields) {
        if(backward(change))return new Change(change.date(),change.personId(),change.name(),"DETAIL",change.fromStage(),change.toStage(),
                change.dropReason(),change.employeeName(),change.className(),change.findDate(),change.type1(),change.type2());
        if(!List.of("NEW","STAGE").contains(change.action()) || change.toStage()==null)return change;
        if("NEW".equals(change.action()) && stageRank(change.toStage())==0)return change;
        String field=milestoneField(change.toStage());
        if(field==null)return change;
        boolean authoritative=fields.containsKey(field) || "1".equals(java.util.Objects.toString(fields.get("authoritativeStageDates"),""));
        // BB and BA share BS_DATE. That column keeps BB's first arrival, while a later BA journal is still real.
        if(authoritative && stageRank(change.toStage())==7) {
            var first=milestoneDate(fields,field);
            boolean currentKnown=fields.containsKey("canonicalStage") || fields.containsKey("stageCode");
            Object current=fields.containsKey("canonicalStage")?fields.get("canonicalStage"):fields.get("stageCode");
            return first!=null && !first.isAfter(change.date()) && (!currentKnown || stageRank(java.util.Objects.toString(current,""))>=7) ? change : null;
        }
        return !authoritative || change.date().equals(milestoneDate(fields,field)) ? change : null;
    }

    static List<Change> effectiveChanges(List<Change> changes,java.util.function.Function<Change,Map<String,?>> fields) {
        var output=new ArrayList<Change>();
        for(var change:changes) {
            var effective=effectiveChange(change,fields.apply(change));
            if(effective==null)continue;
            output.add(effective);
        }
        return uniqueChanges(output);
    }

    static List<Change> uniqueChanges(List<Change> changes) {
        record Key(String personId,LocalDate date,String kind,String stage,int sequence) {}
        var output=new java.util.LinkedHashMap<Key,Change>();int sequence=0;
        for(var change:changes) {
            boolean arrival=List.of("NEW","STAGE").contains(change.action()) && change.toStage()!=null;
            boolean correction="DETAIL".equals(change.action()) && stageRank(change.toStage())>=0 && stageRank(change.toStage())<stageRank(change.fromStage());
            var key=new Key(change.personId(),change.date(),arrival?"arrival":correction?"correction":"other",arrival?arrivalKey(change.toStage()):"",arrival||correction?0:++sequence);
            output.remove(key);output.put(key,change);
        }
        return List.copyOf(output.values());
    }

    private static String arrivalKey(String stage) {
        int rank=stageRank(stage);return rank>=0?"#"+rank:java.util.Objects.toString(stage,"").replaceAll("\\s+","").toUpperCase(java.util.Locale.ROOT);
    }

    static DatedTarget at(Person person, Map<String,?> fields, List<Change> journal, LocalDate day) {
        var canonicalFields=new java.util.HashMap<String,Object>(fields);
        canonicalFields.put("canonicalStage",person.stageCode());
        var events = new ArrayList<Event>();
        for (int i=0;i<DATE_FIELDS.size();i++) {
            LocalDate date = i == 0 ? person.findDate() : DailyEvangelismRules.storedDate(fields.get(DATE_FIELDS.get(i)));
            if (date != null) events.add(new Event(date,"STAGE",null,STAGES.get(i),null));
        }
        for (Change e : journal) {
            var effective=effectiveChange(e,canonicalFields);
            if(effective!=null) events.add(new Event(e.date(),backward(e)?"CORRECTION":e.action(),e.fromStage(),e.toStage(),e.dropReason()));
        }
        if (person.failDate()!=null) events.add(new Event(person.failDate(),"DROP",person.stageCode(),null,person.failReason()));
        events.sort(Comparator.comparing(Event::date)); // Stable. Journal LOG_ID resolves repeated updates on the same day.
        LocalDate terminal=events.stream().filter(e->"DROP".equals(e.kind())).map(Event::date).min(LocalDate::compareTo).orElse(null);
        if(terminal!=null && terminal.isBefore(day))return null;
        String stage=null, futureStage=null, reason=null;
        LocalDate reached=null, dropped=null;
        boolean firstFutureNew=false, laterStage=false, laterLifecycle=false;
        for (var e : events) {
            // Old duplicate drops and legacy returns must never reopen this record or move its termination later.
            if(terminal!=null && e.date().isAfter(terminal))continue;
            boolean registrationBaseline="NEW".equals(e.kind()) && "CB".equals(e.to())
                    && person.findDate()!=null && person.findDate().isBefore(e.date());
            if (e.date().isAfter(day)) {
                if (e.to()!=null && !registrationBaseline) laterStage=true;
                else if ("DROP".equals(e.kind()) || "STAGE".equals(e.kind())) laterLifecycle=true;
                if (futureStage==null && e.from()!=null) futureStage=e.from();
                if ("NEW".equals(e.kind())) firstFutureNew=true;
                continue;
            }
            if ("DROP".equals(e.kind())) {
                if(dropped==null && e.from()!=null)stage=e.from();
                dropped=e.date(); reason=e.reason();
            } else if ("STAGE".equals(e.kind()) && e.to()==null) {
                continue;
            } else if(dropped!=null) {
                continue;
            } else if ("CORRECTION".equals(e.kind())) {
                stage=e.to();String field=milestoneField(e.to());
                reached=field==null?null:stageRank(e.to())==0?person.findDate():milestoneDate(fields,field);
                if(reached!=null && reached.isAfter(e.date()))reached=null;
            } else if (e.to()!=null) {
                // A delayed registration observes the existing finding; it does not reach CB again.
                if (registrationBaseline) {
                    if (stage==null) { stage=e.to(); reached=person.findDate(); }
                    continue;
                }
                stage=e.to(); reached=e.date();
            }
        }
        if (dropped!=null && dropped.isBefore(day)) return null;
        if (stage==null && (firstFutureNew || person.findDate()!=null && person.findDate().isAfter(day))) return null;
        LocalDate registered = DailyEvangelismRules.storedDate(fields.get("registeredDate"));
        if (stage==null && registered!=null && registered.isAfter(day) && person.findDate()==null) return null;
        if (stage==null) stage=futureStage!=null ? futureStage : person.stageCode();
        // A migrated snapshot can have a known current stage without a dated arrival for that stage.
        // Only use that observation on or after its recorded date, without counting an invented arrival.
        LocalDate observed=DailyEvangelismRules.storedDate(fields.get("observedDate"));
        if (dropped==null && observed!=null && !laterStage && person.stageCode()!=null && !person.stageCode().equals(stage)
                && events.stream().noneMatch(e->person.stageCode().equals(e.to()))) {
            if (observed.isAfter(day)) laterStage=true;
            else { stage=person.stageCode(); reached=null; }
        }
        String group = dropped!=null ? "DROP" : day.equals(reached) ? "NEW" : "KEEP";
        var dated = new Person(person.id(),person.employeeId(),person.name(),person.employeeName(),person.className(),stage,
                person.findDate(),dropped,reason,person.source(),person.revision(),person.type1(),person.type2(),person.teacher());
        return new DatedTarget(dated,group,laterStage,laterLifecycle);
    }
    private DailyTargetHistory() {}
}
