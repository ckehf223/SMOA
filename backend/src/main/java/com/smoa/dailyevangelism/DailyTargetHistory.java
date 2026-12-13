package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import com.smoa.dailyevangelism.DailyEvangelismData.Change;
import com.smoa.dailyevangelism.DailyEvangelismData.DatedTarget;
import com.smoa.dailyevangelism.DailyEvangelismData.Person;

/** Reconstructs the stage and the last effective lifecycle event separately. */
final class DailyTargetHistory {
    static final List<String> DATE_FIELDS = List.of("findDate","manpikDate","findADate","habBDate","habADate","youngTtaDate","bokshinDate","cardReceivedDate","centerRegisteredDate");
    private static final List<String> STAGES = List.of("CB","MP","CA","HB","HA","YD","BS","SC","SD");
    private record Event(LocalDate date, String kind, String from, String to, String reason) {}

    static DatedTarget at(Person person, Map<String,?> fields, List<Change> journal, LocalDate day) {
        var events = new ArrayList<Event>();
        for (int i=0;i<DATE_FIELDS.size();i++) {
            LocalDate date = i == 0 ? person.findDate() : DailyEvangelismRules.storedDate(fields.get(DATE_FIELDS.get(i)));
            if (date != null) events.add(new Event(date,"STAGE",null,STAGES.get(i),null));
        }
        for (Change e : journal) events.add(new Event(e.date(),e.action(),e.fromStage(),e.toStage(),e.dropReason()));
        if (person.failDate()!=null) events.add(new Event(person.failDate(),"DROP",person.stageCode(),null,person.failReason()));
        events.sort(Comparator.comparing(Event::date)); // Stable. Journal LOG_ID resolves repeated updates on the same day.
        String stage=null, futureStage=null, reason=null;
        LocalDate reached=null, dropped=null;
        boolean firstFutureNew=false, laterStage=false, laterLifecycle=false;
        for (var e : events) {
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
                dropped=e.date(); reason=e.reason();
                if (stage==null) stage=e.from();
            } else if ("STAGE".equals(e.kind()) && e.to()==null) {
                dropped=null; reason=null;
                if (e.from()!=null) stage=e.from();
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
        if (observed!=null && !laterStage && person.stageCode()!=null && !person.stageCode().equals(stage)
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
