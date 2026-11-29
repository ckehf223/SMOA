package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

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
                before.failReason(), before.source(), String.valueOf(Long.parseLong(before.revision()) + 1), (String) values.get("type1"), (String) values.get("type2"));
        people.put(id, new StoredPerson(stored.district(), row));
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
    private final List<StoredChange> changes = new ArrayList<>();
    private long sequence = 1000;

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
        return roster.getOrDefault(district, List.of());
    }

    @Override
    public synchronized List<RecordedActivity> activity(DistrictKey district, LocalDate from, LocalDate to) {
        return activity.entrySet().stream().filter(entry -> entry.getKey().district().equals(district)
                        && !entry.getKey().day().isBefore(from) && !entry.getKey().day().isAfter(to))
                .map(entry -> new RecordedActivity(entry.getKey().day(), entry.getKey().employee().id(),
                        entry.getKey().employee().name(), entry.getKey().employee().className(), entry.getValue()))
                .sorted(java.util.Comparator.comparing(RecordedActivity::date).thenComparingLong(RecordedActivity::employeeId))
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
                Long.toString(Long.parseLong(before.revision()) + 1), before.type1(), before.type2());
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
        changes.add(new StoredChange(input.district(), new Change(input.date(), Long.toString(id), row.name(),
                "NEW", null, row.stageCode(), null, row.employeeName(), row.className(), row.findDate(),
                row.type1(), row.type2())));
        return row;
    }

    @Override
    public synchronized Person updateTarget(TargetChange input, AuditStamp stamp) {
        Person before = lockTarget(input.district(), input.date(), input.person().id());
        if (before == null || !before.revision().equals(input.person().revision())) throw DailyEvangelismService.stale();
        boolean drop = input.dropReason() != null;
        LocalDate found = before.findDate() == null && "NEW".equals(before.stageCode())
                && DailyEvangelismRules.findingStage(input.nextStage())
                ? input.date() : before.findDate();
        var row = new Person(before.id(), before.employeeId(), before.name(), before.employeeName(), before.className(),
                input.nextStage(), found, drop ? input.date() : null, input.dropReason(), before.source(),
                Long.toString(Long.parseLong(before.revision()) + 1), before.type1(), before.type2());
        people.put(row.id(), new StoredPerson(input.district(), row));
        changes.add(new StoredChange(input.district(), new Change(input.date(), Long.toString(row.id()), row.name(),
                drop ? "DROP" : "STAGE", before.stageCode(), drop ? null : row.stageCode(), input.dropReason(),
                row.employeeName(), row.className(), row.findDate(), row.type1(), row.type2())));
        return row;
    }

    @Override
    public synchronized List<Change> changes(DistrictKey district, LocalDate from, LocalDate to) {
        return changes.stream().filter(row -> row.district().equals(district)).map(StoredChange::change)
                .filter(row -> !row.date().isBefore(from) && !row.date().isAfter(to))
                .sorted(java.util.Comparator.comparing(Change::date)).toList();
    }

    @Override
    public int weekStart() {
        return 0;
    }
}
