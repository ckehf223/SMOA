package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.*;

import java.io.ByteArrayInputStream;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.config.SmoaProperties;
import com.smoa.crypto.ContactVault;
import com.smoa.dailyevangelism.DailyEvangelismData.*;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.memory.MemoryReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

class TerminalDropoutPolicyTest {
    private static final DistrictKey KEY=new DistrictKey("R1","D1");
    private static final String FIRST="2026-12-15",NEXT="2026-12-16";
    private final MemoryDailyEvangelismRepository repo=new MemoryDailyEvangelismRepository();
    private final AccessGrant admin=grant();
    private final DailyEvangelismService daily;
    private final TargetEditorService editor;
    private final DailyReportDraftService drafts;

    TerminalDropoutPolicyTest() {
        var env=new MockEnvironment();env.setActiveProfiles("local-memory");
        var vault=new ContactVault(new SmoaProperties(null,null,null,null,new SmoaProperties.Contact("")),env);
        var reference=new MemoryReferenceRepository();
        daily=new DailyEvangelismService(repo,reference,new ScopeEnforcer(reference),vault);
        editor=new TargetEditorService(daily,repo,vault);
        drafts=new DailyReportDraftService(daily,repo,editor,vault);
    }

    @Test void aBackdatedDropTerminatesTheOldIdAndFiltersLiveAndFrozenReportsWithoutRewritingTheirDocuments() throws Exception {
        var initial=create("가상 종료 대상","2026-12-14");
        var later=daily.update(admin,initial.personId(),change(NEXT,null,"가상 사유",initial.revision()));
        daily.confirm(admin,scope(NEXT));
        var originalSnapshot=repo.snapshots(KEY,date(NEXT),date(NEXT)).get(date(NEXT));
        new DailyFinalizationService(repo,daily,drafts).cancelDistrict(admin,scope(NEXT));
        daily.update(admin,initial.personId(),change(FIRST,null,"정정 사유",later.revision()));
        assertThat(repo.lockTarget(KEY,date(FIRST),Long.parseLong(initial.personId())).failDate()).isEqualTo(date(FIRST));
        assertThat(target(initial.personId(),FIRST).reportGroup()).isEqualTo("DROP");
        for(var day:List.of(NEXT,"2026-12-17")) {
            assertThat(daily.context(admin,day,"R1","D1").targets()).noneMatch(t->t.personId().equals(initial.personId()));
            assertThat(daily.summary(admin,day,"R1","D1").day().changes()).noneMatch(t->t.personId().equals(initial.personId()));
            assertThat(daily.summary(admin,day,"R1","D1").day().reportText()).doesNotContain("가상 종료 대상");
        }
        assertThat(repo.changes(KEY,date(FIRST),date(NEXT))).filteredOn(e->e.personId().equals(initial.personId()) && "DROP".equals(e.action()))
                .extracting(Change::date).containsExactly(date(FIRST));
        // An old closed document is interpreted under the policy; its saved JSON-equivalent value is unchanged.
        repo.confirm(KEY,date(NEXT),originalSnapshot,AuditStamp.system());
        repo.setFinalized("R1",date(NEXT),true,AuditStamp.system());
        assertThat(daily.context(admin,NEXT,"R1","D1").targets()).noneMatch(t->t.personId().equals(initial.personId()));
        assertThat(daily.summary(admin,NEXT,"R1","D1").day().changes()).noneMatch(t->t.personId().equals(initial.personId()));
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(daily.export(admin,NEXT,NEXT,"R1","D1")))) {
            assertThat(book.getSheet("찾기DB").getLastRowNum()).isZero();
            assertThat(book.getSheet("변경내역").getLastRowNum()).isZero();
        }
        assertThat(repo.snapshots(KEY,date(NEXT),date(NEXT)).get(date(NEXT))).isEqualTo(originalSnapshot);
    }

    @Test void legacyReturnsAndLaterPromotionsCannotReopenTheFirstDropEvenOnTheSameDay() {
        var p=new Person(7L,101L,"가상","가상 인도자","1B","MP",date("2026-12-14"),date(NEXT),"오래된 사유","EXISTING","1",null,null);
        var events=List.of(event(FIRST,"DROP","CB",null),event(FIRST,"STAGE","CB",null),
                event(FIRST,"STAGE","CB","MP"),event(NEXT,"DROP","MP",null));
        var dated=DailyTargetHistory.at(p,Map.of("manpikDate","20261215"),events,date(FIRST));
        assertThat(dated.person().stageCode()).isEqualTo("CB");
        assertThat(dated.person().failDate()).isEqualTo(date(FIRST));
        assertThat(dated.group()).isEqualTo("DROP");
        assertThat(DailyTargetHistory.at(p,Map.of("manpikDate","20261215"),events,date(NEXT))).isNull();
        var legacyActive=new Person(7L,101L,"가상","가상 인도자","1B","MP",date("2026-12-14"),null,null,"EXISTING","1",null,null);
        assertThat(DailyTargetHistory.at(legacyActive,Map.of("manpikDate","20261215"),events,date("2026-12-17"))).isNull();
    }

    @Test void obsoleteReturnAndPostDropFormDraftsStayHiddenAndDoNotBlockOtherEditsOrConfirmation() {
        var old=create("가상 이전 대상","2026-12-14");
        var dropped=daily.update(admin,old.personId(),change(FIRST,null,"가상 사유",old.revision()));
        var revived=new Target(old.personId(),old.name(),"MP","만픽","ACTIVE",null,"EXISTING",old.findDate(),"legacy",old.introducer(),"KEEP");
        var edits=List.of(new DraftEdit(Long.parseLong(old.personId()),DraftAction.RETURN,Map.of(),dropped.revision(),revived),
                new DraftEdit(Long.parseLong(old.personId()),DraftAction.FORM,Map.of("name",old.name()),dropped.revision(),revived));
        repo.saveDraft(KEY,date(NEXT),edits,AuditStamp.system());
        assertThat(drafts.context(admin,NEXT,"R1","D1").targets()).noneMatch(t->t.personId().equals(old.personId()));
        assertThat(drafts.context(admin,NEXT,"R1","D1").pendingChanges()).isEmpty();
        String newId=drafts.saveForm(admin,null,form(NEXT,"가상 새 대상"));
        assertThat(drafts.context(admin,NEXT,"R1","D1").pendingChanges()).containsExactly(newId);
        var confirmed=drafts.confirm(admin,scope(NEXT));
        assertThat(confirmed.targets()).anyMatch(t->"가상 새 대상".equals(t.name()));
        assertThat(confirmed.targets()).noneMatch(t->t.personId().equals(old.personId()));
        assertThat(repo.draft(KEY,date(NEXT))).isEmpty();
    }

    @Test void sameDayLegacyReturnAndPromotionCannotClearTheDropThroughAFrozenWorkbook() throws Exception {
        var old=create("가상 같은날 종료","2026-12-14");
        var dropped=daily.update(admin,old.personId(),change(FIRST,null,"가상 사유",old.revision()));
        var revived=new Target(old.personId(),old.name(),"MP","만픽","ACTIVE",null,"EXISTING",old.findDate(),dropped.revision(),old.introducer(),"NEW");
        var drop=new Change(date(FIRST),old.personId(),old.name(),"DROP","CB",null,"가상 사유",old.introducer(),"1B",old.findDate(),null,null);
        var returning=new Change(date(FIRST),old.personId(),old.name(),"STAGE","CB",null,null,old.introducer(),"1B",old.findDate(),null,null);
        var promotion=new Change(date(FIRST),old.personId(),old.name(),"STAGE","CB","MP",null,old.introducer(),"1B",old.findDate(),null,null);
        var saved=new Snapshot(List.of(),List.of(revived),List.of(),List.of(drop,returning,promotion),Map.of());
        repo.confirm(KEY,date(FIRST),saved,AuditStamp.system());repo.setFinalized("R1",date(FIRST),true,AuditStamp.system());
        assertThat(target(old.personId(),FIRST).status()).isEqualTo("DROPPED");
        assertThat(target(old.personId(),FIRST).stageCode()).isEqualTo("CB");
        assertThat(daily.summary(admin,FIRST,"R1","D1").day().changes()).extracting(Change::action).containsExactly("DROP");
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(daily.export(admin,FIRST,FIRST,"R1","D1")))) {
            assertThat(book.getSheet("교사DB").getLastRowNum()).isZero();
            assertThat(book.getSheet("변경내역").getLastRowNum()).isEqualTo(1);
            var row=book.getSheet("변경내역").getRow(1);
            var values=new java.util.ArrayList<String>();row.forEach(cell->values.add(cell.toString()));
            assertThat(values).contains("탈락").doesNotContain("복귀","만픽");
        }
        assertThat(repo.snapshots(KEY,date(FIRST),date(FIRST)).get(date(FIRST))).isEqualTo(saved);
    }

    @Test void aLegacyTemporaryDraftDropCannotBeReopenedBeforeItsFirstConfirmation() {
        String temporary=drafts.saveForm(admin,null,form(NEXT,"가상 임시 종료"));
        var row=drafts.context(admin,NEXT,"R1","D1").targets().stream().filter(t->t.personId().equals(temporary)).findFirst().orElseThrow();
        drafts.change(admin,temporary,change(NEXT,null,"가상 사유",row.revision()),false);
        var revived=new Target(temporary,row.name(),"MP","만픽","ACTIVE",null,row.source(),row.findDate(),"legacy",row.introducer(),"NEW");
        var edits=new java.util.ArrayList<>(repo.draft(KEY,date(NEXT)));
        edits.add(new DraftEdit(Long.parseLong(temporary),DraftAction.RETURN,Map.of(),null,revived));
        edits.add(new DraftEdit(Long.parseLong(temporary),DraftAction.STAGE,Map.of("stageCode","MP","dropReason",""),null,revived));
        repo.saveDraft(KEY,date(NEXT),edits,AuditStamp.system());
        assertThat(drafts.context(admin,NEXT,"R1","D1").targets()).filteredOn(t->t.personId().equals(temporary))
                .extracting(Target::status).containsExactly("DROPPED");
        var confirmed=drafts.confirm(admin,scope(NEXT));
        var saved=confirmed.targets().stream().filter(t->"가상 임시 종료".equals(t.name())).findFirst().orElseThrow();
        assertThat(saved.personId()).isNotEqualTo(temporary);assertThat(saved.status()).isEqualTo("DROPPED");
        assertThat(saved.stageCode()).isEqualTo("CB");
        assertThat(daily.context(admin,"2026-12-17","R1","D1").targets()).noneMatch(t->t.personId().equals(saved.personId()));
    }

    @Test void directAndDraftReturnAndBlankDropDatesAreRejectedButANewIdAndDateCorrectionAreAllowed() {
        var old=create("가상 같은 이름","2026-12-14");
        var dropped=daily.update(admin,old.personId(),change(FIRST,null,"가상 사유",old.revision()));
        assertThatThrownBy(()->daily.restore(admin,old.personId(),change(FIRST,null,null,dropped.revision())))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("DROPPED_TARGET_REQUIRES_NEW");
        assertThatThrownBy(()->drafts.change(admin,old.personId(),change(FIRST,null,null,dropped.revision()),true))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("DROPPED_TARGET_REQUIRES_NEW");
        var clear=form(FIRST,old.name());clear.put("findDate","2026-12-14");clear.put("revision",dropped.revision());clear.put("failDate","");
        assertThatThrownBy(()->drafts.saveForm(admin,Long.parseLong(old.personId()),clear))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("DROPPED_TARGET_REQUIRES_NEW");
        assertThatThrownBy(()->editor.save(admin,"people",Long.parseLong(old.personId()),clear))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("DROPPED_TARGET_REQUIRES_NEW");
        var replacement=create(old.name(),NEXT);
        assertThat(replacement.personId()).isNotEqualTo(old.personId());
        assertThat(target(replacement.personId(),NEXT).status()).isEqualTo("ACTIVE");
        var current=repo.lockTarget(KEY,date(FIRST),Long.parseLong(old.personId()));
        daily.correctReportDropReason(admin,KEY,date(FIRST),current.id(),"사유 정정");
        var milestone=form(NEXT,old.name());milestone.put("findDate","2026-12-14");milestone.put("failDate",FIRST);milestone.put("manpikDate",NEXT);
        milestone.put("revision",editor.read(admin,"people","R1","D1",current.id()).get("revision").toString());
        assertThatThrownBy(()->editor.save(admin,"people",current.id(),milestone))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("DROPPED_TARGET_REQUIRES_NEW");
        var correction=form(NEXT,old.name());correction.put("findDate","2026-12-14");correction.put("failDate",NEXT);
        correction.put("revision",editor.read(admin,"people","R1","D1",current.id()).get("revision").toString());
        editor.save(admin,"people",current.id(),correction);
        assertThat(repo.firstDropDate(current.id())).isEqualTo(date(NEXT));
        assertThat(repo.changes(KEY,date(FIRST),date(NEXT))).filteredOn(e->e.personId().equals(old.personId()) && "DROP".equals(e.action()))
                .extracting(Change::date).containsExactly(date(NEXT));
    }

    private Target create(String name,String day) {return daily.create(admin,new NewTargetRequest(day,"R1","D1",name,"101","CB",day,"GC","노방"));}
    private Target target(String id,String day) {return daily.context(admin,day,"R1","D1").targets().stream().filter(t->t.personId().equals(id)).findFirst().orElseThrow();}
    private static LocalDate date(String value) {return LocalDate.parse(value);}
    private static ConfirmRequest scope(String day) {return new ConfirmRequest(day,"R1","D1");}
    private static UpdateTargetRequest change(String day,String stage,String reason,String revision) {return new UpdateTargetRequest(day,"R1","D1",stage,reason,revision);}
    private static Change event(String day,String kind,String from,String to) {return new Change(date(day),"7","가상",kind,from,to,"가상 사유","가상 인도자","1B",date("2026-12-14"),null,null);}
    private static HashMap<String,String> form(String day,String name) {return new HashMap<>(Map.of("date",day,"regionCode","R1","districtCode","D1","employeeId","101","name",name,"stageCode","CB","findDate",day));}
    private static AccessGrant grant() {
        var permit=new ActionPermission(true,true,true,true);
        return new AccessGrant(new Account("actor","user","가상 계정","pkg","hash",true,1),"pkg","가상 권한",true,true,
                Map.of("people",permit,"dailyEvangelism",permit),Map.of(),DataScope.all());
    }
}
