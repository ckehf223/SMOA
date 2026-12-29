package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Repository;

import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.dailyevangelism.DailyEvangelismData.Change;
import com.smoa.dailyevangelism.DailyEvangelismData.Employee;
import com.smoa.dailyevangelism.DailyEvangelismData.NewPerson;
import com.smoa.dailyevangelism.DailyEvangelismData.Person;
import com.smoa.dailyevangelism.DailyEvangelismData.RecordedActivity;
import com.smoa.dailyevangelism.DailyEvangelismData.TargetChange;
import com.smoa.permission.DistrictKey;

@Repository
@Profile("local-memory")
class MemoryDailyEvangelismRepository implements DailyEvangelismRepository {
    @Override
    public String qualificationApplicationId(DistrictKey district, long personId) { return null; }

    @Override
    public Map<String,String> qualificationDecisions(DistrictKey district, List<Long> personIds) {
        // 로컬 가상 자료에는 여백 신청서 판별 기록이 없다.
        return Map.of();
    }

    private final Map<Long, Map<String, Object>> profiles = new java.util.HashMap<>();

    @Override
    public synchronized Map<String, Object> targetForm(DistrictKey district, long id) {
        Person row = lockTarget(district, LocalDate.now(), id);
        if (row == null) return null;
        var form = new java.util.HashMap<>(profiles.getOrDefault(id, Map.of()));
        form.put("name", row.name());
        form.put("employeeId", row.employeeId());
        form.put("employeeName", row.employeeName());
        form.put("className", row.className());
        form.put("failDate", DailyEvangelismRules.databaseDate(row.failDate()));
        form.put("dropReason", row.failReason());
        form.put("revision", row.revision());
        form.put("stageCode", row.stageCode());
        form.put("findDate", DailyEvangelismRules.databaseDate(row.findDate()));
        form.put("type1", row.type1());
        form.put("type2", row.type2());
        return form;
    }

    @Override
    public synchronized void saveTargetForm(Map<String,Object> values) {
        long id = (long) values.get("personId");
        var stored = people.get(id);
        if (stored == null || !stored.row().revision().equals(values.get("revision"))) throw DailyEvangelismService.stale();
        var profile = profiles.computeIfAbsent(id, ignored -> new java.util.HashMap<>());
        ((Map<?,?>) values.get("fields")).forEach((key, value) -> profile.put(key.toString(), value));
        if (Boolean.TRUE.equals(values.get("phoneChanged"))) profile.put("phoneEnc", values.get("phoneEnc"));
        Person before = stored.row();
        var row = new Person(id, (Long) values.get("employeeId"), (String) values.get("name"), (String) values.get("employeeName"),
                (String) values.get("className"), before.stageCode(), DailyEvangelismRules.storedDate(values.get("findDate")), before.failDate(),
                before.failReason(), before.source(), String.valueOf(Long.parseLong(before.revision()) + 1), (String) values.get("type1"), (String) values.get("type2"),
                DailyEvangelismRules.blank((String)profile.get("teacher")) ? null : (String)profile.get("teacher"));
        people.put(id, new StoredPerson(stored.district(), row));
    }
    @Override
    public synchronized LocalDate latestReturnDate(long personId) {
        for (int i = changes.size() - 1; i >= 0; i--) {
            var change = changes.get(i).change();
            if (change.personId().equals(Long.toString(personId)) && isReturn(change)) return change.date();
        }
        return null;
    }

    private static boolean isReturn(Change event) {
        return "STAGE".equals(event.action()) && event.toStage() == null;
    }

    @Override
    public synchronized LocalDate firstDropDate(long personId) {
        var dates=new ArrayList<LocalDate>();
        var stored=people.get(personId);
        if(stored!=null && stored.row().failDate()!=null)dates.add(stored.row().failDate());
        changes.stream().map(StoredChange::change).filter(e->e.personId().equals(Long.toString(personId)) && "DROP".equals(e.action()))
                .map(Change::date).filter(java.util.Objects::nonNull).forEach(dates::add);
        return dates.stream().min(LocalDate::compareTo).orElse(null);
    }

    @Override
    public synchronized void saveDropout(Map<String,Object> values) {
        long id = (long) values.get("personId");
        StoredPerson stored = people.get(id);
        Person p = stored.row();
        LocalDate next = DailyEvangelismRules.storedDate(values.get("dropDate"));
        if(p.failDate()!=null && next==null)throw DailyEvangelismRules.newSubmissionRequired();
        String reason = (String) values.get("dropReason");
        int current = -1;
        for (int i = changes.size() - 1; p.failDate() != null && i >= 0; i--) {
            Change event = changes.get(i).change();
            if (event.personId().equals(Long.toString(id)) && "DROP".equals(event.action()) && p.failDate().equals(event.date())) {
                current = i;
                break;
            }
        }
        if (current >= 0 && next != null) {
            for(int i=0;i<changes.size();i++) {
                var existing=changes.get(i);var event=existing.change();
                if(event.personId().equals(Long.toString(id)) && "DROP".equals(event.action()) && p.failDate().equals(event.date()))
                    changes.set(i,new StoredChange(existing.district(),new Change(next,event.personId(),event.name(),"DROP",
                            event.fromStage(),null,reason,event.employeeName(),event.className(),event.findDate(),event.type1(),event.type2())));
            }
        } else if (current < 0 && (next != null || p.failDate() != null)) {
            Map<?,?> snapshot = values.get("priorDropSnapshot") instanceof Map<?,?> previous ? previous : values;
            changes.add(new StoredChange(stored.district(),new Change(next != null ? next : p.failDate(),Long.toString(id),
                    (String) snapshot.get("name"),"DROP",(String) snapshot.get("fromStage"),null,next != null ? reason : p.failReason(),
                    (String) snapshot.get("employeeName"),(String) snapshot.get("className"),
                    DailyEvangelismRules.storedDate(snapshot.get("findDate")),(String) snapshot.get("type1"),(String) snapshot.get("type2"))));
        }
        if (p.failDate() != null && next == null) {
            changes.add(new StoredChange(stored.district(),new Change(DailyEvangelismRules.storedDate(values.get("returnDate")),
                    Long.toString(id),p.name(),"STAGE",p.stageCode(),null,null,p.employeeName(),p.className(),p.findDate(),p.type1(),p.type2())));
        }
        people.put(id,new StoredPerson(stored.district(),new Person(id,p.employeeId(),p.name(),p.employeeName(),p.className(),
                p.stageCode(),p.findDate(),next,reason,p.source(),Long.toString(Long.parseLong(p.revision())+1),p.type1(),p.type2(),p.teacher())));
    }

    private static final DistrictKey FIRST = new DistrictKey("R1", "D1");
    private static final Employee FIRST_INTRODUCER = new Employee(101, "가상 활동자 1", "1반");
    private final Map<DistrictKey, List<Employee>> roster = Map.of(
            FIRST, List.of(FIRST_INTRODUCER, new Employee(102, "가상 활동자 2", "1반"),
                    new Employee(103, "가상 활동자 3", "2반")),
            new DistrictKey("R1", "D2"), List.of(new Employee(201, "가상 활동자 4", "1반")),
            new DistrictKey("R2", "D1"), List.of(new Employee(301, "가상 활동자 5", "1반")));
    private final Map<Long, StoredPerson> people = new LinkedHashMap<>();
    private final Map<ActivityKey, Integer> activity = new LinkedHashMap<>();
    private final Map<DistrictKey, Set<Long>> exclusions = new LinkedHashMap<>();

    @Override public synchronized Set<Long> attendanceExclusions(DistrictKey district) {
        return exclusions.getOrDefault(district, Set.of());
    }

    @Override public synchronized void saveAttendanceExclusions(DistrictKey district, Set<Long> ids, AuditStamp stamp) {
        exclusions.put(district, Set.copyOf(ids));
    }
    private final List<StoredChange> changes = new ArrayList<>();
    private long sequence = 1000;
    private final Map<String,DailyDeletionData.Request> deletionRequests = new LinkedHashMap<>();
    @Override public synchronized List<DailyDeletionData.Request> deletionRequests() { return List.copyOf(deletionRequests.values()); }
    @Override public synchronized void saveDeletionRequest(DailyDeletionData.Request request,boolean create) {
        if(create==deletionRequests.containsKey(request.id())) throw new IllegalStateException("삭제 상신 저장 상태가 다릅니다.");
        deletionRequests.put(request.id(),request);
    }
    @Override public synchronized String deletionFingerprint(DistrictKey district,long id) {
        var events=changes.stream().filter(r -> r.change().personId().equals(Long.toString(id))).toList();
        return DailyDeletionData.digest(List.of(people.get(id),profiles.getOrDefault(id,Map.of()),events));
    }
    @Override public synchronized Map<String,Long> deletionImpact(long id) {
        return Map.of("people",people.containsKey(id)?1L:0L,"callingSheets",0L,"calls",0L,
                "newFindings",changes.stream().filter(r -> r.change().personId().equals(Long.toString(id))).count());
    }
    @Override public synchronized void deleteNewFinding(DistrictKey district,long id,AuditStamp stamp) {
        if(!people.containsKey(id)||!district.equals(people.get(id).district())) throw DailyEvangelismService.stale();
        people.remove(id); profiles.remove(id);
        changes.removeIf(r -> r.change().personId().equals(Long.toString(id)));
        confirmed.values().forEach(days -> days.replaceAll((day,s) -> DailyDeletionData.without(s,Long.toString(id))));
        drafts.values().forEach(days -> days.replaceAll((day,edits) -> edits.stream().filter(e -> e.id()!=id).toList()));
    }

    MemoryDailyEvangelismRepository() {
        people.put(1L, new StoredPerson(FIRST, new Person(1L, FIRST_INTRODUCER.id(), "가상 대상자 1",
                FIRST_INTRODUCER.name(), FIRST_INTRODUCER.className(), "CB", null, null, null,
                "EXISTING", "0", "GC", "노방")));
        people.put(2L, new StoredPerson(null, new Person(2L, null, "가상 여백 신청",
                null, null, "NEW", null, null, null,
                "YEOBEAK", "0", null, null)));
    }

    private record ActivityKey(DistrictKey district, LocalDate day, Employee employee) {}
    private record StoredPerson(DistrictKey district, Person row) {}
    private record StoredChange(DistrictKey district, Change change) {}

    @Override
    public List<Employee> roster(DistrictKey district, LocalDate date) {
        return roster.getOrDefault(district, List.of()).stream().filter(row -> !"지역장".equals(row.titleName()))
                .sorted(ActivityRosterOrder.employees()).toList();
    }

    @Override
    public synchronized List<RecordedActivity> activity(DistrictKey district, LocalDate from, LocalDate to) {
        return activity.entrySet().stream().filter(entry -> entry.getKey().district().equals(district)
                        && !entry.getKey().day().isBefore(from) && !entry.getKey().day().isAfter(to))
                .map(entry -> new RecordedActivity(entry.getKey().day(), entry.getKey().employee().id(),
                        entry.getKey().employee().name(), entry.getKey().employee().className(), entry.getValue(),entry.getKey().employee().titleName()))
                .sorted(ActivityRosterOrder.activities())
                .toList();
    }

    @Override
    public synchronized void saveActivity(DistrictKey district, LocalDate date, Map<Long, Integer> selections, AuditStamp stamp) {
        for (Employee employee : roster(district, date)) {
            if (selections.containsKey(employee.id())) {
                var key = new ActivityKey(district, date, employee);
                Integer status = selections.get(employee.id());
                if (status == null) activity.remove(key);
                else activity.put(key, status);
            }
        }
    }

    private final Map<DistrictKey,Map<LocalDate,DailyEvangelismData.Snapshot>> confirmed = new java.util.HashMap<>();
    private final Map<String,java.util.Set<LocalDate>> finalDays = new java.util.HashMap<>();
    @Override public synchronized void cancelConfirmation(DistrictKey district, LocalDate day, AuditStamp stamp) {
        var days=confirmed.get(district); if(days!=null) days.remove(day);
    }
    @Override public synchronized boolean isFinalized(String region, LocalDate day) {
        return finalDays.getOrDefault(region,java.util.Set.of()).contains(day);
    }
    @Override public synchronized void setFinalized(String region, LocalDate day, boolean finalized, AuditStamp stamp) {
        var days=finalDays.computeIfAbsent(region,key->new java.util.HashSet<>());
        if(finalized) days.add(day); else days.remove(day);
    }
    @Override public synchronized LocalDate latestDistrictConfirmation(DistrictKey district, boolean currentRead) {
        return confirmed.getOrDefault(district,Map.of()).keySet().stream().max(LocalDate::compareTo).orElse(null);
    }
    @Override public synchronized LocalDate latestRegionalFinalization(String region, boolean currentRead) {
        return finalDays.getOrDefault(region,java.util.Set.of()).stream().max(LocalDate::compareTo).orElse(null);
    }

    @Override public void lockDistrict(DistrictKey district) {}
    @Override public synchronized boolean isConfirmed(DistrictKey district, LocalDate day) {
        return confirmed.getOrDefault(district,Map.of()).containsKey(day);
    }
    @Override public synchronized Map<LocalDate,DailyEvangelismData.Snapshot> snapshots(DistrictKey district, LocalDate from, LocalDate to) {
        var result=new java.util.HashMap<LocalDate,DailyEvangelismData.Snapshot>();
        confirmed.getOrDefault(district,Map.of()).forEach((d,s)->{ if (!d.isBefore(from) && !d.isAfter(to)) result.put(d,s); });
        return result;
    }
    @Override public synchronized void confirm(DistrictKey district, LocalDate day, DailyEvangelismData.Snapshot snapshot, AuditStamp stamp) {
        confirmed.computeIfAbsent(district,k->new java.util.HashMap<>()).put(day,snapshot);
    }
    private final Map<DistrictKey,Map<LocalDate,List<DailyEvangelismData.DraftEdit>>> drafts = new java.util.HashMap<>();
    private final Map<DistrictKey,Map<LocalDate,Map<String,DailyEvangelismData.DraftBaseline>>> baselines = new java.util.HashMap<>();
    @Override public synchronized Map<String,DailyEvangelismData.DraftBaseline> baselines(DistrictKey district,LocalDate day) {
        return baselines.getOrDefault(district,Map.of()).getOrDefault(day,Map.of());
    }
    @Override public synchronized void saveBaselines(DistrictKey district,LocalDate day,Map<String,DailyEvangelismData.DraftBaseline> values,AuditStamp stamp) {
        baselines.computeIfAbsent(district,k->new java.util.HashMap<>()).put(day,Map.copyOf(values));
    }
    private final Map<String,String> createRequests = new java.util.HashMap<>();
    @Override public synchronized String createRequest(String key) { return createRequests.get(key); }
    @Override public synchronized void recordCreateRequest(String key,String value,AuditStamp stamp) {
        if (createRequests.putIfAbsent(key,value)!=null)
            throw ApiException.conflict("REPORT_CREATE_REQUEST_CONFLICT","등록 요청이 이미 처리되었습니다. 일보를 다시 조회해 주세요.");
    }
    @Override public synchronized List<LocalDate> draftDays(DistrictKey district,long personId,LocalDate from) {
        return drafts.getOrDefault(district,Map.of()).entrySet().stream().filter(e->!e.getKey().isBefore(from)
                && e.getValue().stream().anyMatch(edit->edit.id()==personId)).map(Map.Entry::getKey).sorted().toList();
    }
    @Override public synchronized List<DailyEvangelismData.DraftEdit> draft(DistrictKey district,LocalDate day) {
        return drafts.getOrDefault(district,Map.of()).getOrDefault(day,List.of());
    }
    @Override public synchronized void saveDraft(DistrictKey district,LocalDate day,List<DailyEvangelismData.DraftEdit> edits,AuditStamp stamp) {
        var days=drafts.computeIfAbsent(district,key->new java.util.HashMap<>());
        if (edits.isEmpty()) days.remove(day);
        else days.put(day,List.copyOf(edits));
    }
    @Override public synchronized List<DailyEvangelismData.DatedTarget> reportTargets(DistrictKey district, LocalDate day) {
        var events=changes.stream().map(StoredChange::change).collect(java.util.stream.Collectors.groupingBy(Change::personId));
        return targets(district,day).stream().map(p->DailyTargetHistory.at(p,profiles.getOrDefault(p.id(),Map.of()),
                events.getOrDefault(Long.toString(p.id()),List.of()),day)).filter(java.util.Objects::nonNull).toList();
    }

    @Override
    public synchronized List<Person> targets(DistrictKey district, LocalDate date) {
        return people.values().stream().filter(row -> district.equals(row.district()))
                .map(StoredPerson::row).filter(row -> row.findDate() == null || !row.findDate().isAfter(date)).toList();
    }

    @Override
    public synchronized List<Person> pendingIntake() {
        return people.values().stream().filter(row -> row.district() == null && "YEOBEAK".equals(row.row().source()))
                .map(StoredPerson::row).toList();
    }

    @Override
    public synchronized Person assignIntake(DistrictKey district, LocalDate date, long personId, Employee employee,
            String revision, AuditStamp stamp) {
        Person before = pendingIntake().stream().filter(row -> row.id() == personId).findFirst()
                .orElseThrow(() -> ApiException.notFound("미배정 여백 접수를 찾을 수 없습니다."));
        if (!before.revision().equals(revision)) throw DailyEvangelismService.stale();
        var row = new Person(before.id(), employee.id(), before.name(), employee.name(), employee.className(),
                before.stageCode(), before.findDate(), before.failDate(), before.failReason(), before.source(),
                Long.toString(Long.parseLong(before.revision()) + 1), before.type1(), before.type2(),before.teacher());
        people.put(row.id(), new StoredPerson(district, row));
        return row;
    }

    @Override
    public synchronized Person lockTarget(DistrictKey district, LocalDate date, long id) {
        StoredPerson current = people.get(id);
        return current != null && district.equals(current.district()) ? current.row() : null;
    }

    @Override
    public synchronized Person createTarget(NewPerson input, AuditStamp stamp) {
        long id = ++sequence;
        var row = new Person(id, input.employee().id(), input.name(), input.employee().name(),
                input.employee().className(), input.stageCode(), input.findDate(), null, null,
                "MANUAL", "1", input.type1(), input.type2());
        people.put(id, new StoredPerson(input.district(), row));
        if ("bokshinDate".equals(DailyTargetHistory.milestoneField(row.stageCode()))) {
            profiles.computeIfAbsent(id,ignored->new java.util.HashMap<>()).put("bokshinDate",DailyEvangelismRules.databaseDate(input.date()));
        }
        changes.add(new StoredChange(input.district(), new Change(input.date(), Long.toString(id), row.name(),
                "NEW", null, row.stageCode(), null, row.employeeName(), row.className(), row.findDate(),
                row.type1(), row.type2())));
        return row;
    }

    @Override public synchronized Promotion lastPromotion(DistrictKey district,long personId) {
        int last=-1;
        LocalDate previous=null;
        for(int i=0;i<changes.size();i++) {
            if(!changes.get(i).change().personId().equals(Long.toString(personId))) continue;
            if(last>=0) previous=DailyEvangelismService.laterDate(previous,changes.get(last).change().date());
            last=i;
        }
        if(last<0 || !district.equals(changes.get(last).district()))return null;
        var e=changes.get(last).change();
        return "STAGE".equals(e.action()) && e.toStage()!=null ? new Promotion(last,e.date(),e.fromStage(),e.toStage(),previous) : null;
    }

    @Override public synchronized Map<String,Promotion> promotionsOn(DistrictKey district,LocalDate day) {
        var result=new LinkedHashMap<String,Promotion>();
        for(var entry:changes) {
            if(!district.equals(entry.district()) || !day.equals(entry.change().date()))continue;
            String id=entry.change().personId();
            var last=lastPromotion(district,Long.parseLong(id));
            if(last!=null && day.equals(last.date()))result.put(id,last);
        }
        return result;
    }

    @Override public synchronized void correctPromotion(DistrictKey district,Person p,Promotion promotion,LocalDate newDate,
            boolean adjustMilestone,AuditStamp stamp) {
        if(!promotion.equals(lastPromotion(district,p.id())) || !p.equals(lockTarget(district,promotion.date(),p.id())))
            throw DailyEvangelismService.stale();
        int index=Math.toIntExact(promotion.logId());
        var e=changes.get(index).change();
        if(newDate==null) changes.remove(index);
        else changes.set(index,new StoredChange(district,new Change(newDate,e.personId(),e.name(),e.action(),e.fromStage(),
                e.toStage(),e.dropReason(),e.employeeName(),e.className(),e.findDate(),e.type1(),e.type2())));
        if(adjustMilestone) profiles.get(p.id()).put(DailyTargetHistory.milestoneField(promotion.to()),
                newDate==null?"":DailyEvangelismRules.databaseDate(newDate));
        people.put(p.id(),new StoredPerson(district,new Person(p.id(),p.employeeId(),p.name(),p.employeeName(),p.className(),
                newDate==null ? promotion.from() : p.stageCode(),p.findDate(),p.failDate(),p.failReason(),p.source(),
                Long.toString(Long.parseLong(p.revision())+1),p.type1(),p.type2(),p.teacher())));
    }

    @Override
    public synchronized Person updateTarget(TargetChange input, AuditStamp stamp) {
        if(input.restore())throw DailyEvangelismRules.newSubmissionRequired();
        Person before = lockTarget(input.district(), input.date(), input.person().id());
        if (before == null || !before.revision().equals(input.person().revision())) throw DailyEvangelismService.stale();
        boolean drop = input.dropReason() != null;
        boolean preserveLifecycle=!drop && input.preserveLifecycle();
        LocalDate found = before.findDate() == null && "NEW".equals(before.stageCode())
                && DailyEvangelismRules.findingStage(input.nextStage())
                ? input.date() : before.findDate();
        var row = new Person(before.id(), before.employeeId(), before.name(), before.employeeName(), before.className(),
                drop || input.restore() || input.preserveStage() ? before.stageCode() : input.nextStage(), found,
                preserveLifecycle || !drop && !input.restore() ? before.failDate() : drop ? input.date() : null,
                preserveLifecycle || !drop && !input.restore() ? before.failReason() : input.dropReason(), before.source(),
                Long.toString(Long.parseLong(before.revision()) + 1), before.type1(), before.type2(),
                input.teacher()==null ? before.teacher() : DailyEvangelismRules.blank(input.teacher()) ? null : input.teacher());
        if (input.teacher()!=null) profiles.computeIfAbsent(row.id(),ignored->new java.util.HashMap<>()).put("teacher",input.teacher());
        var profile=profiles.computeIfAbsent(row.id(),ignored->new java.util.HashMap<>());
        if(!drop && !input.restore()) {
            String field=DailyTargetHistory.milestoneField(input.nextStage());
            if(field!=null && !"findDate".equals(field) && DailyEvangelismRules.blank(java.util.Objects.toString(profile.get(field),"")))
                profile.put(field,DailyEvangelismRules.databaseDate(input.date()));
        }
        input.clearedMilestones().forEach(profile::put);
        people.put(row.id(), new StoredPerson(input.district(), row));
        changes.add(new StoredChange(input.district(), new Change(input.date(), Long.toString(row.id()), row.name(),
                drop ? "DROP" : "STAGE", input.person().stageCode(), drop || input.restore() ? null : input.nextStage(), input.dropReason(),
                row.employeeName(), row.className(), row.findDate(), row.type1(), row.type2())));
        return row;
    }

    @Override
    public synchronized List<Change> changes(DistrictKey district, LocalDate from, LocalDate to) {
        record DropDay(String personId, LocalDate date) {}
        var seenDrops = new java.util.HashSet<DropDay>();
        var result = new java.util.ArrayDeque<Change>();
        for (int i = changes.size() - 1; i >= 0; i--) {
            var stored = changes.get(i);
            var event = stored.change();
            var person = people.get(Long.parseLong(event.personId()));
            if (person!=null && "NEW".equals(event.action()) && "CB".equals(event.toStage())
                    && person.row().findDate()!=null && person.row().findDate().isBefore(event.date())) {
                event=new Change(person.row().findDate(),event.personId(),event.name(),event.action(),event.fromStage(),
                        event.toStage(),event.dropReason(),event.employeeName(),event.className(),person.row().findDate(),event.type1(),event.type2());
            }
            if (isReturn(event) || event.date().isBefore(from) || event.date().isAfter(to)) continue;
            var terminal=firstDropDate(Long.parseLong(event.personId()));
            if(terminal!=null && (event.date().isAfter(terminal) || "DROP".equals(event.action()) && !event.date().equals(terminal)))continue;
            if(!"DROP".equals(event.action()) && terminal!=null && event.date().equals(terminal)) {
                boolean afterDrop=false;
                for(int earlier=0;earlier<i;earlier++) {
                    var previous=changes.get(earlier).change();
                    if(previous.personId().equals(event.personId()) && "DROP".equals(previous.action()) && terminal.equals(previous.date())) {afterDrop=true;break;}
                }
                if(afterDrop)continue;
            }
            if ("DROP".equals(event.action()) && !seenDrops.add(new DropDay(event.personId(),event.date()))) continue;
            if (stored.district().equals(district)) result.addFirst(event);
        }
        return DailyTargetHistory.effectiveChanges(result.stream().sorted(java.util.Comparator.comparing(Change::date)).toList(),
                event->{
                    long id=Long.parseLong(event.personId());var values=new java.util.HashMap<String,Object>(profiles.getOrDefault(id,Map.of()));
                    var person=people.get(id);if(person!=null)values.put("canonicalStage",person.row().stageCode());
                    return values;
                });
    }

    @Override
    public int weekStart() {
        return 0;
    }
}
