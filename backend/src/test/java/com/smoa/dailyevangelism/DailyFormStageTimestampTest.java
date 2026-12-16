package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.audit.AuditStamp;
import com.smoa.config.SmoaProperties;
import com.smoa.crypto.ContactVault;
import com.smoa.dailyevangelism.DailyEvangelismData.*;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.memory.MemoryReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

class DailyFormStageTimestampTest {
    private static final LocalDate DAY = LocalDate.of(2026,11,27);
    private static final DistrictKey KEY = new DistrictKey("R1","D1");

    /** Reproduce SQL's observedDate: profile saves change SYS_MUSR_DTTM even without a stage change. */
    private static final class TimestampRepository extends MemoryDailyEvangelismRepository {
        long migratedId;
        LocalDate observed = DAY.minusDays(1);
        final List<TargetChange> stageWrites = new java.util.ArrayList<>();

        @Override public synchronized Person updateTarget(TargetChange input,AuditStamp stamp) {
            if (input.person().id()==migratedId) stageWrites.add(input);
            return super.updateTarget(input,stamp);
        }

        @Override public synchronized void saveTargetForm(Map<String,Object> values) {
            super.saveTargetForm(values);
            if (values.get("personId").equals(migratedId)) observed = DAY.plusDays(1);
        }

        @Override public synchronized List<DatedTarget> reportTargets(DistrictKey key,LocalDate day) {
            return targets(key,day).stream().map(person -> {
                if (person.id()!=migratedId) return super.reportTargets(key,day).stream()
                        .filter(row -> row.person().id()==person.id()).findFirst().orElse(null);
                var fields = new HashMap<>(targetForm(key,person.id()));
                fields.put("observedDate",observed.toString().replace("-",""));
                // Imported stage observations have no NEW journal entry for the current BA/SD stage.
                var journal = changes(key,LocalDate.of(2000,1,1),LocalDate.of(2100,1,1)).stream()
                        .filter(row -> row.personId().equals(Long.toString(person.id())) && !"NEW".equals(row.action())).toList();
                return DailyTargetHistory.at(person,fields,journal,day);
            }).filter(java.util.Objects::nonNull).toList();
        }
    }

    @Test void confirmingAnEarlierReportKeepsTheRequestedStageInTheMasterAndNextDay() {
        exercise(false);
    }

    @Test void confirmingAnEarlierReportStillPreservesAGenuineLaterStage() {
        exercise(true);
    }

    private void exercise(boolean laterStage) {
        var repo = new TimestampRepository();
        var reference = new MemoryReferenceRepository();
        var environment = new MockEnvironment(); environment.setActiveProfiles("local-memory");
        var vault = new ContactVault(new SmoaProperties(null,null,null,null,new SmoaProperties.Contact("")),environment);
        var daily = new DailyEvangelismService(repo,reference,new ScopeEnforcer(reference),vault);
        var editor = new TargetEditorService(daily,repo,vault);
        var drafts = new DailyReportDraftService(daily,repo,editor,vault);
        var permit = new ActionPermission(true,true,true,true);
        var grant = new AccessGrant(new Account("actor","user","가상 사람","pkg","hash",true,1),"pkg","테스트",true,true,
                Map.of("people",permit,"dailyEvangelism",permit),Map.of(),DataScope.all());
        var initial = new HashMap<>(Map.of("date",DAY.toString(),"regionCode","R1","districtCode","D1",
                "name","가상 이전 일보 대상","employeeId","101","findDate","2026-11-01","stageCode",laterStage?"SD":"BA"));
        initial.put("bokshinDate","2026-11-10");
        initial.put("cardReceivedDate","2026-11-20");
        long id = Long.parseLong(editor.save(grant,"people",null,initial));
        repo.migratedId = id;
        if (laterStage) {
            // A real future milestone is distinct from a later profile modification timestamp.
            var row = new HashMap<String,Object>();
            row.put("personId",id); row.put("revision",repo.targetForm(KEY,id).get("revision"));
            row.put("name",initial.get("name")); row.put("employeeId",101L); row.put("employeeName","가상 활동자 1");
            row.put("className","1반"); row.put("findDate","20261101");
            row.put("fields",Map.of("centerRegisteredDate",DAY.plusDays(1).toString().replace("-","")));
            repo.saveTargetForm(row);
        }
        var before = drafts.readForm(grant,DAY.toString(),"R1","D1",id);
        var update = new HashMap<String,String>();
        before.forEach((key,value) -> update.put(key,java.util.Objects.toString(value,"")));
        update.putAll(Map.of("date",DAY.toString(),"regionCode","R1","districtCode","D1","stageCode","SC",
                "name","가상 수정 이름","notes","가상 상세 변경"));
        for (var field : DailyTargetHistory.DATE_FIELDS.subList(1,DailyTargetHistory.DATE_FIELDS.size())) update.remove(field);
        drafts.saveForm(grant,id,update);
        drafts.confirm(grant,new ConfirmRequest(DAY.toString(),"R1","D1"));
        assertThat(repo.targetForm(KEY,id)).containsEntry("stageCode",laterStage?"SD":"SC")
                .containsEntry("cardReceivedDate","20261120").containsEntry("notes","가상 상세 변경")
                .containsEntry("name","가상 수정 이름");
        if (!laterStage) assertThat(repo.stageWrites).anySatisfy(change -> {
            assertThat(change.person().stageCode()).isEqualTo("BA");
            assertThat(change.nextStage()).isEqualTo("SC");
            assertThat(change.person().name()).isEqualTo("가상 수정 이름");
        });
        assertThat(drafts.context(grant,DAY.plusDays(1).toString(),"R1","D1").targets())
                .filteredOn(row -> row.personId().equals(Long.toString(id))).singleElement()
                .satisfies(row -> assertThat(row.stageCode()).isEqualTo(laterStage?"SD":"SC"));
    }
}
