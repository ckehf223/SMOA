package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.ByteArrayInputStream;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.config.SmoaProperties;
import com.smoa.crypto.ContactVault;
import com.smoa.dailyevangelism.DailyEvangelismData.ConfirmRequest;
import com.smoa.dailyevangelism.DailyEvangelismData.Change;
import com.smoa.dailyevangelism.DailyEvangelismData.Member;
import com.smoa.dailyevangelism.DailyEvangelismData.RecordedActivity;
import com.smoa.dailyevangelism.DailyEvangelismData.Snapshot;
import com.smoa.dailyevangelism.DailyEvangelismData.Target;
import com.smoa.dailyevangelism.DailyEvangelismData.UpdateTargetRequest;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.memory.MemoryReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

/** Exercises the actual draft, confirmation, history and workbook pipeline using virtual records only. */
class StageRollbackIntegrationTest {
    private static final String DAY = "2026-12-13";
    private static final String HB_DAY = "2026-12-03";
    private static final String FOUND = "2026-12-01";
    private static final DistrictKey KEY = new DistrictKey("R1", "D1");
    private final MemoryDailyEvangelismRepository repo = new MemoryDailyEvangelismRepository();
    private final DailyEvangelismService daily;
    private final TargetEditorService editor;
    private final DailyReportDraftService drafts;
    private final DailyFinalizationService finalization;
    private final AccessGrant district = grant(false);
    private final AccessGrant admin = grant(true);

    StageRollbackIntegrationTest() {
        var reference = new MemoryReferenceRepository();
        var environment = new MockEnvironment();
        environment.setActiveProfiles("local-memory");
        var vault = new ContactVault(new SmoaProperties(null, null, null, null,
                new SmoaProperties.Contact("")), environment);
        daily = new DailyEvangelismService(repo, reference, new ScopeEnforcer(reference),vault);
        editor = new TargetEditorService(daily, repo, vault);
        drafts = new DailyReportDraftService(daily, repo, editor, vault);
        finalization = new DailyFinalizationService(repo, daily, drafts);
    }

    @Test
    void canceledAndReversedDayIsKeepAndReappliesOldHbDateWhileRemovingOnlyTheCanceledHaDate() throws Exception {
        long id = historicalHb();
        assertThat(target(id, DAY).reportGroup()).isEqualTo("KEEP");
        assertThat(change(id, DAY, "HA").reportGroup()).isEqualTo("NEW");
        drafts.confirm(district, scope(DAY));
        finalizeDay(DAY, true);
        assertThat(master(id)).containsEntry("stageCode", "HA").containsEntry("habADate", DAY);
        byte[] oldHaWorkbook = daily.export(admin, DAY, DAY, "R1", "D1");

        // Canceling confirmation opens editing; it deliberately retains the committed source record.
        finalizeDay(DAY, false);
        finalization.cancelDistrict(district, scope(DAY));
        assertThat(master(id)).containsEntry("stageCode", "HA");
        assertThat(change(id, DAY, "HB").reportGroup()).isEqualTo("KEEP");
        assertThat(drafts.readForm(district, DAY, "R1", "D1", id))
                .containsEntry("habBDate", HB_DAY).containsEntry("habADate", "");

        drafts.confirm(district, scope(DAY));
        finalizeDay(DAY, true);
        assertThat(master(id)).containsEntry("stageCode", "HB")
                .containsEntry("habBDate", HB_DAY).containsEntry("habADate", "")
                .containsEntry("teacher", "가상 원본 교사");
        assertThat(target(id, DAY).reportGroup()).isEqualTo("KEEP");
        assertNoNewStageFor(id, DAY);
        var snapshot = repo.snapshots(KEY, LocalDate.parse(DAY), LocalDate.parse(DAY)).get(LocalDate.parse(DAY));
        assertThat(snapshot.details().get(Long.toString(id))).containsEntry("_stageRollback", "true")
                .containsEntry("합B", HB_DAY).containsEntry("합A", "");

        byte[] corrected = daily.applyWorkbook(admin, DAY, DAY, "R1", "D1",
                new ByteArrayInputStream(oldHaWorkbook), null);
        try (var workbook = new XSSFWorkbook(new ByteArrayInputStream(corrected))) {
            var teacher = workbook.getSheet("교사DB");
            assertThat(teacher.getLastRowNum()).isOne();
            assertThat(cell(teacher, 1, "현재단계").getStringCellValue()).isEqualTo("합B");
            assertThat(cell(teacher, 1, "합B").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(LocalDate.parse(HB_DAY));
            assertThat(cell(teacher, 1, "합A").getCellType()).isEqualTo(CellType.BLANK);
            assertThat(cell(teacher, 1, "상담사").getStringCellValue()).isEqualTo("가상 원본 교사");
        }
    }

    @Test
    void fullInformationEditorCanReverseAnOpenDayWithoutResettingTheOriginalMilestone() {
        long id = historicalHb();
        change(id, DAY, "HA");
        drafts.confirm(district, scope(DAY));
        finalization.cancelDistrict(district, scope(DAY));
        var input = draftInput(id, DAY);
        input.put("stageCode", "HB");
        input.put("stageApplyDate", DAY);
        drafts.saveForm(district, id, input);
        assertThat(target(id, DAY).reportGroup()).isEqualTo("KEEP");
        drafts.confirm(district, scope(DAY));
        assertThat(master(id)).containsEntry("stageCode", "HB")
                .containsEntry("habBDate", HB_DAY).containsEntry("habADate", "");
        assertNoNewStageFor(id, DAY);
    }

    @Test
    void directInformationCorrectionRetainsItsBackwardMeaningForCumulativeReapplication() throws Exception {
        long id = historicalHb();
        change(id, DAY, "HA");
        drafts.confirm(district, scope(DAY));
        finalizeDay(DAY, true);
        byte[] oldHaWorkbook = daily.export(admin, DAY, DAY, "R1", "D1");
        finalizeDay(DAY, false);
        finalization.cancelDistrict(district, scope(DAY));
        var input = stringValues(master(id));
        input.putAll(Map.of("date", DAY, "regionCode", "R1", "districtCode", "D1",
                "stageCode", "HB", "stageApplyDate", DAY));
        editor.save(district, "people", id, input);
        assertThat(master(id)).containsEntry("stageCode", "HB").containsEntry("habBDate", HB_DAY).containsEntry("habADate", "");
        assertThat(repo.changes(KEY, LocalDate.parse(DAY), LocalDate.parse(DAY)))
                .anyMatch(row -> row.personId().equals(Long.toString(id)) && row.action().equals("DETAIL")
                        && "HA".equals(row.fromStage()) && "HB".equals(row.toStage()));
        drafts.confirm(district, scope(DAY));
        finalizeDay(DAY, true);
        assertNoNewStageFor(id, DAY);
        byte[] corrected = daily.applyWorkbook(admin, DAY, DAY, "R1", "D1",
                new ByteArrayInputStream(oldHaWorkbook), null);
        try (var workbook = new XSSFWorkbook(new ByteArrayInputStream(corrected))) {
            var teacher = workbook.getSheet("교사DB");
            assertThat(cell(teacher, 1, "현재단계").getStringCellValue()).isEqualTo("합B");
            assertThat(cell(teacher, 1, "합B").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(LocalDate.parse(HB_DAY));
            assertThat(cell(teacher, 1, "합A").getCellType()).isEqualTo(CellType.BLANK);
        }
    }

    @Test
    void discardingUnconfirmedInformationAndStageEditsRestoresTheOriginalFormAndDoesNotWriteSourceData() {
        long id = historicalHb();
        var before = master(id);
        var input = draftInput(id, DAY);
        input.put("name", "가상 임시 이름");
        input.put("place", "가상 임시 장소");
        input.put("teacher", "가상 임시 교사");
        input.put("stageCode", "HA");
        input.put("stageApplyDate", DAY);
        drafts.saveForm(district, id, input);
        assertThat(drafts.readForm(district, DAY, "R1", "D1", id)).containsEntry("name", "가상 임시 이름")
                .containsEntry("place", "가상 임시 장소").containsEntry("teacher", "가상 임시 교사")
                .containsEntry("stageCode", "HA");
        assertThat(master(id)).isEqualTo(before);
        drafts.discard(district, Long.toString(id), scope(DAY));
        assertThat(repo.draft(KEY, LocalDate.parse(DAY))).isEmpty();
        assertThat(drafts.readForm(district, DAY, "R1", "D1", id)).containsEntry("name", "가상 단계 정정")
                .containsEntry("place", "가상 원본 장소").containsEntry("teacher", "가상 원본 교사")
                .containsEntry("stageCode", "HB").containsEntry("habBDate", HB_DAY);
        assertThat(master(id)).isEqualTo(before);
    }

    @Test
    void aPriorConfirmedMilestoneCannotBeClearedByRollbackEvenForAnAdministrator() {
        long id = historicalHb();
        String prior = "2026-12-12";
        change(id, prior, "HA");
        drafts.confirm(district, scope(prior));
        finalizeDay(prior, true);
        var before = master(id);
        var snapshot = repo.snapshots(KEY, LocalDate.parse(prior), LocalDate.parse(prior));
        var current = target(id, DAY);
        assertThatThrownBy(() -> drafts.change(admin, Long.toString(id),
                new UpdateTargetRequest(DAY, "R1", "D1", "HB", null, current.revision()), false))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_CONFIRMED");
        assertThat(repo.draft(KEY, LocalDate.parse(DAY))).isEmpty();
        assertThat(master(id)).isEqualTo(before);
        assertThat(repo.snapshots(KEY, LocalDate.parse(prior), LocalDate.parse(prior))).isEqualTo(snapshot);
    }

    @Test
    void aFutureMilestonePreventsBackwardChangesFromTheEarlierReportEvenForAnAdministrator() {
        long id = historicalHb();
        String future = "2026-12-14";
        daily.changeTarget(district,KEY,LocalDate.parse(future),id,
                new UpdateTargetRequest(future,"R1","D1","HA",null,target(id,future).revision()));
        var before = master(id);
        var current = target(id, DAY);
        assertThat(current.stageCode()).isEqualTo("HB");
        assertThatThrownBy(() -> drafts.change(admin, Long.toString(id),
                new UpdateTargetRequest(DAY, "R1", "D1", "CA", null, current.revision()), false))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("LATER_STAGE_EXISTS");
        assertThat(repo.draft(KEY, LocalDate.parse(DAY))).isEmpty();
        assertThat(master(id)).isEqualTo(before);
        assertThat(master(id)).containsEntry("stageCode", "HA").containsEntry("habADate", future)
                .containsEntry("habBDate", HB_DAY);
    }

    @Test
    void peopleEditSupersedesThatPersonsDraftButRejectsStaleInputAndPreservesOtherPeople() {
        long id = historicalHb();
        long other = historicalHb();
        var old = target(id, DAY);
        change(id, DAY, "HA");
        change(other,DAY,"HA");
        change(id,"2026-12-12","HA");
        assertThatThrownBy(() -> drafts.change(district, Long.toString(id),
                new UpdateTargetRequest(DAY, "R1", "D1", "CA", null, old.revision()), false))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("TARGET_CHANGED");
        var outside = stringValues(master(id));
        outside.putAll(Map.of("date", DAY, "regionCode", "R1", "districtCode", "D1", "tool", "가상 동시 수정"));
        editor.save(admin, "people", id, outside);
        assertThat(repo.draft(KEY,LocalDate.parse("2026-12-12"))).isEmpty();
        assertThat(drafts.context(district,DAY,"R1","D1").pendingChanges()).containsExactly(Long.toString(other));
        assertThat(target(id,DAY).stageCode()).isEqualTo("HB");
        assertThat(drafts.readForm(district,DAY,"R1","D1",id)).containsEntry("tool","가상 동시 수정");
        drafts.confirm(district, scope(DAY));
        assertThat(repo.isConfirmed(KEY, LocalDate.parse(DAY))).isTrue();
        assertThat(master(other)).containsEntry("stageCode","HA");
        assertThat(master(id)).containsEntry("stageCode", "HB").containsEntry("habADate", "")
                .containsEntry("habBDate", HB_DAY).containsEntry("tool", "가상 동시 수정");
    }

    @Test
    void anOldFrozenBackwardCycleIsProjectedCorrectlyWithoutRewritingItsStoredSnapshotOrOtherFrozenFields() throws Exception {
        long id = historicalHb();
        change(id, DAY, "HA");
        drafts.confirm(district, scope(DAY));
        finalizeDay(DAY, true);
        byte[] oldHaWorkbook = daily.export(admin, DAY, DAY, "R1", "D1");
        finalizeDay(DAY, false);
        finalization.cancelDistrict(district, scope(DAY));
        change(id, DAY, "HB");
        drafts.confirm(district, scope(DAY));
        var current = target(id, DAY);
        finalization.cancelDistrict(district, scope(DAY));

        var otherForm = new HashMap<String, String>(Map.of("date", FOUND, "regionCode", "R1", "districtCode", "D1",
                "name", "가상 동결 유지", "employeeId", "102", "stageCode", "CB", "findDate", FOUND));
        long otherId = Long.parseLong(editor.save(district, "people", null, otherForm));
        var other = target(otherId, DAY);
        var incorrect = new Target(current.personId(), current.name(), "HB", "합B", current.status(), current.dropReason(),
                current.source(), current.findDate(), current.revision(), current.introducer(), "NEW", current.teacher());
        var rawForward = new Change(LocalDate.parse(DAY), Long.toString(id), current.name(), "STAGE", "HB", "HA",
                null, current.introducer(), "1반", LocalDate.parse(FOUND), null, null);
        var rawBackward = new Change(LocalDate.parse(DAY), Long.toString(id), current.name(), "STAGE", "HA", "HB",
                null, current.introducer(), "1반", LocalDate.parse(FOUND), null, null);
        var untouched = new Change(LocalDate.parse(DAY), Long.toString(otherId), other.name(), "DETAIL", null, "CB",
                null, other.introducer(), "1반", LocalDate.parse(FOUND), null, null);
        var unrelatedDuplicate = new Change(LocalDate.parse(DAY),Long.toString(otherId),other.name(),"STAGE","CB","MP",
                null,other.introducer(),"1반",LocalDate.parse(FOUND),null,null);
        var frozenMembers = List.of(new Member("101", "가상 동결 구성원", "1반", 2));
        var frozenActivity = List.of(new RecordedActivity(LocalDate.parse(DAY), 101, "가상 동결 구성원", "1반", 2));
        var oldDetails = Map.of(Long.toString(id), Map.of("_stageDates", "v1", "합B", HB_DAY, "합A", DAY,
                        "상담사", "가상 원본 교사"),
                Long.toString(otherId), Map.of("도구", "가상 확정 당시 도구", "메모", "가상 보존 메모"));
        var stored = new Snapshot(frozenMembers, List.of(incorrect, other), frozenActivity,
                List.of(rawForward, rawBackward, untouched,unrelatedDuplicate,unrelatedDuplicate), oldDetails);
        repo.confirm(KEY, LocalDate.parse(DAY), stored, AuditStamp.system());
        repo.setFinalized("R1", LocalDate.parse(DAY), true, AuditStamp.system());

        var visible = drafts.context(district, DAY, "R1", "D1");
        assertThat(visible.targets()).filteredOn(row -> row.personId().equals(Long.toString(id))).singleElement()
                .satisfies(row -> { assertThat(row.stageCode()).isEqualTo("HB"); assertThat(row.reportGroup()).isEqualTo("KEEP"); });
        assertThat(visible.members()).isEqualTo(frozenMembers);
        assertNoNewStageFor(id, DAY);
        assertThat(daily.summary(admin, DAY, "R1", "D1").day().changes())
                .anyMatch(row -> row.personId().equals(Long.toString(otherId)) && row.action().equals("DETAIL")
                        && row.name().equals("가상 동결 유지"));
        assertThat(daily.summary(admin,DAY,"R1","D1").day().changes().stream()
                .filter(row->row.personId().equals(Long.toString(otherId)) && row.action().equals("STAGE")))
                .hasSize(2);
        byte[] corrected = daily.applyWorkbook(admin, DAY, DAY, "R1", "D1",
                new ByteArrayInputStream(oldHaWorkbook), null);
        try (var workbook = new XSSFWorkbook(new ByteArrayInputStream(corrected))) {
            var teacher = workbook.getSheet("교사DB");
            assertThat(cell(teacher, 1, "현재단계").getStringCellValue()).isEqualTo("합B");
            assertThat(cell(teacher, 1, "합B").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(LocalDate.parse(HB_DAY));
            assertThat(cell(teacher, 1, "합A").getCellType()).isEqualTo(CellType.BLANK);
        }
        assertThat(repo.snapshots(KEY, LocalDate.parse(DAY), LocalDate.parse(DAY)).get(LocalDate.parse(DAY)))
                .isEqualTo(stored);
        assertThat(master(id)).containsEntry("stageCode", "HB").containsEntry("habBDate", HB_DAY).containsEntry("habADate", "");
    }

    @Test
    void anOldFrozenRollbackDoesNotImportTheNextDaysReadvanceWhenExportingTheEarlierDay() throws Exception {
        long id=historicalHb();
        change(id,DAY,"HA");drafts.confirm(district,scope(DAY));finalizeDay(DAY,true);
        byte[] oldHaWorkbook=daily.export(admin,DAY,DAY,"R1","D1");
        finalizeDay(DAY,false);finalization.cancelDistrict(district,scope(DAY));
        change(id,DAY,"HB");drafts.confirm(district,scope(DAY));
        var current=target(id,DAY);
        var incorrect=new Target(current.personId(),current.name(),"HB","합B",current.status(),current.dropReason(),
                current.source(),current.findDate(),current.revision(),current.introducer(),"NEW",current.teacher());
        var stored=new Snapshot(List.of(),List.of(incorrect),List.of(),List.of(
                new Change(LocalDate.parse(DAY),Long.toString(id),current.name(),"STAGE","HB","HA",null,current.introducer(),"1반",LocalDate.parse(FOUND),null,null),
                new Change(LocalDate.parse(DAY),Long.toString(id),current.name(),"STAGE","HA","HB",null,current.introducer(),"1반",LocalDate.parse(FOUND),null,null)),
                Map.of(Long.toString(id),Map.of("_stageDates","v1","합B",HB_DAY,"합A",DAY,"상담사","가상 원본 교사")));
        repo.confirm(KEY,LocalDate.parse(DAY),stored,AuditStamp.system());repo.setFinalized("R1",LocalDate.parse(DAY),true,AuditStamp.system());
        String next="2026-12-14";
        change(id,next,"HA");drafts.confirm(district,scope(next));
        assertThat(master(id)).containsEntry("stageCode","HA").containsEntry("habADate",next);

        byte[] corrected=daily.applyWorkbook(admin,DAY,DAY,"R1","D1",new ByteArrayInputStream(oldHaWorkbook),null);
        try(var workbook=new XSSFWorkbook(new ByteArrayInputStream(corrected))) {
            var teacher=workbook.getSheet("교사DB");
            assertThat(cell(teacher,1,"현재단계").getStringCellValue()).isEqualTo("합B");
            assertThat(cell(teacher,1,"합B").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(LocalDate.parse(HB_DAY));
            assertThat(cell(teacher,1,"합A").getCellType()).isEqualTo(CellType.BLANK);
        }
        assertThat(repo.snapshots(KEY,LocalDate.parse(DAY),LocalDate.parse(DAY)).get(LocalDate.parse(DAY))).isEqualTo(stored);
        assertThat(master(id)).containsEntry("stageCode","HA").containsEntry("habADate",next);
    }

    @Test
    void aPriorDayClosedAfterAFormRollbackDraftWasSavedIsRecheckedBeforeAnAdministratorConfirmsIt() {
        long id=historicalHb();String prior="2026-12-12";
        change(id,prior,"HA");drafts.confirm(district,scope(prior));finalization.cancelDistrict(district,scope(prior));
        var input=draftInput(id,DAY);input.put("stageCode","HB");input.put("stageApplyDate",DAY);
        drafts.saveForm(district,id,input);
        assertThat(drafts.readForm(district,DAY,"R1","D1",id)).containsEntry("habADate","");
        drafts.confirm(district,scope(prior));
        var before=master(id);var frozen=repo.snapshots(KEY,LocalDate.parse(prior),LocalDate.parse(prior));
        assertThatThrownBy(()->drafts.confirm(admin,scope(DAY))).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_CONFIRMED");
        assertThat(master(id)).isEqualTo(before).containsEntry("stageCode","HA").containsEntry("habADate",prior);
        assertThat(repo.draft(KEY,LocalDate.parse(DAY))).hasSize(1);
        assertThat(repo.isConfirmed(KEY,LocalDate.parse(DAY))).isFalse();
        assertThat(repo.snapshots(KEY,LocalDate.parse(prior),LocalDate.parse(prior))).isEqualTo(frozen);
    }

    @Test
    void aPastInformationOnlyEditPreservesTheLaterStageAndDoesNotCopyItsFutureDateIntoTheEarlierWorkbook() throws Exception {
        long id=historicalHb();
        drafts.confirm(district,scope(HB_DAY));finalizeDay(HB_DAY,true);
        byte[] oldHbWorkbook=daily.export(admin,HB_DAY,HB_DAY,"R1","D1");
        String next="2026-12-14";
        daily.changeTarget(district,KEY,LocalDate.parse(next),id,
                new UpdateTargetRequest(next,"R1","D1","HA",null,target(id,next).revision()));
        var input=draftInput(id,DAY);input.put("place","가상 과거 정보 정정");
        drafts.saveForm(district,id,input);
        assertThat(master(id)).containsEntry("stageCode","HA").containsEntry("habADate",next);
        drafts.confirm(district,scope(DAY));finalizeDay(DAY,true);

        assertThat(master(id)).containsEntry("stageCode","HA").containsEntry("habADate",next)
                .containsEntry("place","가상 과거 정보 정정");
        assertThat(target(id,DAY)).extracting(Target::stageCode,Target::reportGroup).containsExactly("HB","KEEP");
        assertNoNewStageFor(id,DAY);
        var snapshot=repo.snapshots(KEY,LocalDate.parse(DAY),LocalDate.parse(DAY)).get(LocalDate.parse(DAY));
        assertThat(snapshot.details().get(Long.toString(id))).containsEntry("합B",HB_DAY).containsEntry("합A","");
        byte[] applied=daily.applyWorkbook(admin,DAY,DAY,"R1","D1",new ByteArrayInputStream(oldHbWorkbook),null);
        try(var workbook=new XSSFWorkbook(new ByteArrayInputStream(applied))) {
            var teacher=workbook.getSheet("교사DB");
            assertThat(cell(teacher,1,"현재단계").getStringCellValue()).isEqualTo("합B");
            assertThat(cell(teacher,1,"합B").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(LocalDate.parse(HB_DAY));
            assertThat(cell(teacher,1,"합A").getCellType()).isEqualTo(CellType.BLANK);
        }
        assertThat(master(id)).containsEntry("stageCode","HA").containsEntry("habADate",next);
    }

    private void correct(long id,String day,String source,String newDay) {
        drafts.correctStage(district,Long.toString(id),new DailyReportDraftService.Correction(day,"R1","D1",
                target(id,day).revision(),source,newDay==null?"UNDO":"MOVE",newDay));
    }

    @Test void temporaryStageCanMoveToYesterdayOrBeDiscardedBeforeConfirmation() {
        long id=historicalHb();
        var before=master(id);
        String prior="2026-12-12";
        var edit=change(id,DAY,"HA");
        assertThat(drafts.context(district,DAY,"R1","D1").stageCorrections()).containsEntry(""+id,
                new DailyEvangelismData.StageCorrection("DRAFT",true,"합B"));
        correct(id,DAY,"DRAFT",prior);
        assertThat(repo.draft(KEY,LocalDate.parse(DAY))).isEmpty();
        assertThat(target(id,prior).stageCode()).isEqualTo("HA");
        assertThat(master(id)).isEqualTo(before);
        assertThatThrownBy(()->drafts.correctStage(district,""+id,new DailyReportDraftService.Correction(
                DAY,"R1","D1",edit.revision(),"DRAFT","UNDO",null))).isInstanceOf(ApiException.class);
        correct(id,prior,"DRAFT",null);
        assertThat(target(id,prior).stageCode()).isEqualTo("HB");
        assertThat(master(id)).isEqualTo(before);
        assertNoNewStageFor(id,prior);
    }

    @Test void onlyTheLastConfirmedDayCanBeCorrectedByAnAdministratorWithoutReopeningIt() {
        long id=historicalHb();
        change(id,DAY,"HA");
        drafts.confirm(district,scope(DAY));
        assertThat(drafts.context(district,DAY,"R1","D1").stageCorrections()).isEmpty();
        var context=drafts.context(admin,DAY,"R1","D1");
        assertThat(context.stageCorrections()).containsEntry(""+id,new DailyEvangelismData.StageCorrection("STAGE",true,"합B"));
        var rev=target(id,DAY).revision();
        var undo=new DailyReportDraftService.Correction(DAY,"R1","D1",rev,"STAGE","UNDO",null);
        assertThatThrownBy(()->drafts.correctStage(district,""+id,undo)).isInstanceOf(ApiException.class);
        assertThatThrownBy(()->drafts.correctStage(admin,""+id,new DailyReportDraftService.Correction(
                DAY,"R1","D1",rev,"STAGE","MOVE","2026-12-12"))).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_BEFORE_LATEST_CONFIRMATION");
        drafts.correctStage(admin,""+id,undo);
        var after=drafts.context(admin,DAY,"R1","D1");
        assertThat(after.confirmed()).isTrue();
        assertThat(after.changedTargets()).doesNotContain(""+id);
        assertThat(after.stageCorrections()).doesNotContainKey(""+id);
        assertThat(target(id,DAY).stageCode()).isEqualTo("HB");
        assertNoNewStageFor(id,DAY);
    }

    @Test void correctionsProtectOtherDaysMixedEditsAndOtherDistricts() {
        long id=historicalHb();
        String prior="2026-12-12";
        var original=change(id,DAY,"HA");
        assertThatThrownBy(()->drafts.correctStage(district,""+id,new DailyReportDraftService.Correction(
                DAY,"R1","D2",original.revision(),"DRAFT","UNDO",null))).isInstanceOf(ApiException.class);
        change(id,prior,"HA");
        assertThatThrownBy(()->correct(id,DAY,"DRAFT",prior)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("DESTINATION_DRAFT");
        change(id,DAY,"YD");
        assertThat(drafts.context(district,DAY,"R1","D1").stageCorrections().get(""+id).canMove()).isFalse();
        assertThatThrownBy(()->correct(id,DAY,"DRAFT","2026-12-11")).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("NOT_SINGLE_STAGE");
        correct(id,DAY,"DRAFT",null);
        drafts.confirm(district,scope(prior));
        finalization.cancelDistrict(district,scope(prior));
        change(id,DAY,"YD");
        assertThatThrownBy(()->correct(id,prior,"STAGE",null)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("OTHER_DRAFT");
        assertThat(target(id,DAY).stageCode()).isEqualTo("YD");
        assertThat(master(id)).containsEntry("stageCode","HA");
    }

    @Test void correctingAnAppliedPromotionMovesOneLogThenUndoRemovesItWithoutAReverseLog() {
        long id=historicalHb();
        String prior="2026-12-12";
        change(id,DAY,"HA");
        drafts.confirm(district,scope(DAY));
        assertThatThrownBy(()->correct(id,DAY,"STAGE",prior)).isInstanceOf(ApiException.class);
        finalization.cancelDistrict(district,scope(DAY));
        assertThatThrownBy(()->correct(id,DAY,"STAGE","2026-12-02")).isInstanceOf(ApiException.class);
        correct(id,DAY,"STAGE",prior);
        assertThat(master(id)).containsEntry("stageCode","HA").containsEntry("habADate",prior);
        assertThat(target(id,prior).reportGroup()).isEqualTo("NEW");
        assertThat(target(id,DAY).reportGroup()).isEqualTo("KEEP");
        var from=LocalDate.parse(prior);var through=LocalDate.parse(DAY);
        assertThat(repo.changes(KEY,from,through)).filteredOn(e->e.personId().equals(""+id))
                .singleElement().satisfies(e->assertThat(e.date()).isEqualTo(from));
        correct(id,prior,"STAGE",null);
        assertThat(master(id)).containsEntry("stageCode","HB").containsEntry("habADate","").containsEntry("habBDate",HB_DAY);
        assertThat(repo.changes(KEY,from,through)).noneMatch(e->e.personId().equals(""+id));
        assertThat(repo.lastPromotion(KEY,id)).isNull();
        assertThat(target(id,DAY).stageCode()).isEqualTo("HB");
        assertThatThrownBy(()->correct(id,prior,"STAGE",null)).isInstanceOf(ApiException.class);
    }

    @Test void aDirectBokAPromotionCanMoveToThePreviousDayAndUndoBackToYoungTta() {
        long id=historicalHb();
        String base="2026-12-08", prior="2026-12-12";
        daily.changeTarget(district,KEY,LocalDate.parse(base),id,
                new UpdateTargetRequest(base,"R1","D1","YD",null,target(id,base).revision()));
        change(id,DAY,"BA");
        drafts.confirm(district,scope(DAY));
        finalization.cancelDistrict(district,scope(DAY));
        correct(id,DAY,"STAGE",prior);
        assertThat(master(id)).containsEntry("stageCode","BA").containsEntry("bokshinDate",prior);
        assertThat(target(id,prior).stageCode()).isEqualTo("BA");
        assertNoNewStageFor(id,DAY);
        correct(id,prior,"STAGE",null);
        assertThat(master(id)).containsEntry("stageCode","YD").containsEntry("youngTtaDate",base)
                .containsEntry("bokshinDate","").containsEntry("teacher","가상 원본 교사");
        assertNoNewStageFor(id,prior);
        assertThat(target(id,DAY).stageCode()).isEqualTo("YD");
    }

    @Test void undoOfBokAAfterBokBRetainsSharedFirstArrivalAndLaterRecordsProtectEarlierPromotions() {
        long id=historicalHb();
        String prior="2026-12-12";
        daily.changeTarget(district,KEY,LocalDate.parse(prior),id,
                new UpdateTargetRequest(prior,"R1","D1","BB",null,target(id,prior).revision()));
        daily.changeTarget(district,KEY,LocalDate.parse(DAY),id,
                new UpdateTargetRequest(DAY,"R1","D1","BA",null,target(id,DAY).revision()));
        assertThatThrownBy(()->correct(id,prior,"STAGE",null)).isInstanceOf(ApiException.class);
        correct(id,DAY,"STAGE",null);
        assertThat(master(id)).containsEntry("stageCode","BB").containsEntry("bokshinDate",prior);
        assertNoNewStageFor(id,DAY);
    }

    private long historicalHb() {
        var fields = new HashMap<String, String>(Map.of("date", HB_DAY, "regionCode", "R1", "districtCode", "D1",
                "name", "가상 단계 정정", "employeeId", "101", "stageCode", "HB", "findDate", FOUND,
                "habBDate", HB_DAY, "teacher", "가상 원본 교사", "place", "가상 원본 장소"));
        return Long.parseLong(editor.save(district, "people", null, fields));
    }

    private Map<String, Object> master(long id) { return editor.read(admin, "people", "R1", "D1", id); }
    private Target target(long id, String day) {
        return drafts.context(district, day, "R1", "D1").targets().stream()
                .filter(row -> row.personId().equals(Long.toString(id))).findFirst().orElseThrow();
    }
    private Target change(long id, String day, String stage) {
        return drafts.change(district, Long.toString(id),
                new UpdateTargetRequest(day, "R1", "D1", stage, null, target(id, day).revision()), false);
    }
    private Map<String, String> draftInput(long id, String day) {
        var input = stringValues(drafts.readForm(district, day, "R1", "D1", id));
        // The real shared editor omits every unchanged milestone before posting the form.
        StageRollback.DATES.keySet().forEach(input::remove);
        input.putAll(Map.of("date", day, "regionCode", "R1", "districtCode", "D1"));
        return input;
    }
    private static Map<String, String> stringValues(Map<String, Object> fields) {
        var values = new HashMap<String, String>();
        fields.forEach((key, value) -> values.put(key, value == null ? "" : value.toString()));
        return values;
    }
    private void assertNoNewStageFor(long id, String day) {
        assertThat(daily.summary(admin, day, "R1", "D1").day().changes())
                .noneMatch(row -> row.personId().equals(Long.toString(id)) && List.of("NEW", "STAGE").contains(row.action()));
    }
    private void finalizeDay(String day, boolean value) {
        finalization.finalizeRegion(admin, new DailyFinalizationService.Request(day, "R1"), value);
    }
    private static ConfirmRequest scope(String day) { return new ConfirmRequest(day, "R1", "D1"); }
    private static Cell cell(Sheet sheet, int row, String label) {
        String normalized = label.replaceAll("\\s|\\(육따\\)", "");
        for (Cell header : sheet.getRow(0)) if (header.toString().replaceAll("\\s|\\(육따\\)", "").equals(normalized))
            return sheet.getRow(row).getCell(header.getColumnIndex(), Row.MissingCellPolicy.CREATE_NULL_AS_BLANK);
        throw new AssertionError(label);
    }
    private static AccessGrant grant(boolean admin) {
        var permit = new ActionPermission(true, true, true, true);
        return new AccessGrant(new Account("actor", "user", "가상 검증자", "pkg", "unused", true, 1),
                "pkg", "가상", true, admin, Map.of("dailyEvangelism", permit, "people", permit), Map.of(),
                admin ? DataScope.all() : DataScope.org(List.of(KEY)));
    }
}
