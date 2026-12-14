package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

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
import com.smoa.common.ApiException;
import com.smoa.config.SmoaProperties;
import com.smoa.crypto.ContactVault;
import com.smoa.dailyevangelism.DailyEvangelismData.ConfirmRequest;
import com.smoa.dailyevangelism.DailyEvangelismData.UpdateTargetRequest;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.memory.MemoryReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

class DailyReportDraftServiceTest {
    private static final String DAY = "2026-11-27";
    private static final String NEXT = "2026-11-28";
    private static final DistrictKey KEY = new DistrictKey("R1","D1");
    private final MemoryDailyEvangelismRepository repo = new MemoryDailyEvangelismRepository();
    private final DailyEvangelismService daily;
    private final TargetEditorService editor;
    private final DailyReportDraftService drafts;
    private final ContactVault vault;
    private final AccessGrant admin = grant(true);
    private final AccessGrant district = grant(false);

    DailyReportDraftServiceTest() {
        var reference = new MemoryReferenceRepository();
        var environment = new MockEnvironment();
        environment.setActiveProfiles("local-memory");
        vault = new ContactVault(new SmoaProperties(null,null,null,null,new SmoaProperties.Contact("")),environment);
        daily = new DailyEvangelismService(repo,reference,new ScopeEnforcer(reference),vault);
        editor = new TargetEditorService(daily,repo,vault);
        drafts = new DailyReportDraftService(daily,repo,editor,vault);
    }

    @Test
    void 초안은_일보에만_보이고_확정이_대상자와_누적_엑셀에_동일한_행으로_남는다() throws Exception {
        var fields = base(DAY,"가상 확정");
        fields.put("phone","010-0000-0123");
        fields.put("tool","가상 도구");
        long temporary = Long.parseLong(drafts.saveForm(district,null,fields));
        assertThat(temporary).isNegative();
        assertThat(repo.targets(KEY,LocalDate.parse(DAY))).noneMatch(row -> "가상 확정".equals(row.name()));
        assertThat(repo.draft(KEY,LocalDate.parse(DAY)).getFirst().values().get("phone")).doesNotContain("010-0000-0123");
        assertThat(drafts.readForm(district,DAY,"R1","D1",temporary)).containsEntry("phone","010-0000-0123");
        assertThat(drafts.context(district,DAY,"R1","D1").pendingChanges()).containsExactly(Long.toString(temporary));
        assertThat(drafts.context(district,NEXT,"R1","D1").pendingChanges()).isEmpty();
        assertThatThrownBy(() -> daily.export(admin,DAY,DAY,"R1","D1")).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("NO_CONFIRMED_REPORTS");
        var row = drafts.context(district,DAY,"R1","D1").targets().stream().filter(x -> x.personId().equals(Long.toString(temporary))).findFirst().orElseThrow();
        drafts.change(district,row.personId(),new UpdateTargetRequest(DAY,"R1","D1","MP",null,row.revision()),false);
        var confirmed = drafts.confirm(district,scope(DAY));
        var person = confirmed.targets().stream().filter(x -> "가상 확정".equals(x.name())).findFirst().orElseThrow();
        assertThat(confirmed.pendingChanges()).isEmpty();
        assertThat(confirmed.confirmed()).isTrue();
        assertThat(person.stageCode()).isEqualTo("MP");
        assertThat(editor.read(district,"people","R1","D1",Long.parseLong(person.personId())))
                .containsEntry("tool","가상 도구").containsEntry("phoneLast4","0123").doesNotContainKey("phone");
        assertThat(editor.read(district,"dailyEvangelism","R1","D1",Long.parseLong(person.personId())))
                .containsEntry("phone","010-0000-0123");
        assertThat(drafts.confirm(admin,scope(DAY)).targets()).isEqualTo(confirmed.targets());
        drafts.confirm(admin,new ConfirmRequest(DAY,"R1","D2"));
        new DailyFinalizationService(repo,daily,drafts).finalizeRegion(admin,new DailyFinalizationService.Request(DAY,"R1"),true);
        byte[] first = daily.export(admin,DAY,DAY,"R1","D1");
        byte[] reapplied = daily.applyWorkbook(admin,DAY,DAY,"R1","D1",new ByteArrayInputStream(first),null);
        try (var book = new XSSFWorkbook(new ByteArrayInputStream(reapplied))) {
            var finding = book.getSheet("찾기DB");
            assertThat(finding.getLastRowNum()).isEqualTo(1);
            assertThat(finding.getRow(1).getCell(3).getStringCellValue()).isEqualTo("가상 확정");
            assertThat(finding.getRow(1).getCell(22).getStringCellValue()).isEqualTo("가상 도구");
            assertThat(book.getSheet("변경내역").getLastRowNum()).isEqualTo(2);
        }
    }

    @Test
    void 나중_일보를_확정하면_이전_일보의_미확정_초안을_조회할_수_있지만_수정은_할_수_없다() {
        var initial = base("2026-11-25","가상 이력");
        long id = Long.parseLong(editor.save(district,"people",null,initial));
        var earlier = base(DAY,"가상 이력");
        earlier.put("findDate","2026-11-25");
        earlier.put("stageCode","CA");
        earlier.put("revision",drafts.readForm(district,DAY,"R1","D1",id).get("revision").toString());
        drafts.saveForm(district,id,earlier);
        assertThat(drafts.context(district,DAY,"R1","D1").pendingChanges()).containsExactly(Long.toString(id));

        var later = base(NEXT,"가상 이력");
        later.put("findDate","2026-11-25");
        later.put("stageCode","MP");
        later.put("revision",editor.read(district,"people","R1","D1",id).get("revision").toString());
        drafts.saveForm(district,id,later);
        var latest = drafts.confirm(admin,scope(NEXT));
        assertThat(latest.latestConfirmedDate()).isEqualTo(LocalDate.parse(NEXT));

        var history = drafts.context(admin,DAY,"R1","D1");
        assertThat(history.writable()).isFalse();
        assertThat(history.confirmed()).isFalse();
        assertThat(history.latestConfirmedDate()).isEqualTo(LocalDate.parse(NEXT));
        assertThat(history.pendingChanges()).containsExactly(Long.toString(id));
        assertThat(history.targets()).filteredOn(row -> row.personId().equals(Long.toString(id)))
                .extracting(DailyEvangelismData.Target::stageCode).containsExactly("CA");
        assertThatThrownBy(()->drafts.saveForm(district,id,earlier)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_BEFORE_LATEST_CONFIRMATION");
        assertThatThrownBy(()->drafts.confirm(admin,scope(DAY))).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_BEFORE_LATEST_CONFIRMATION");
        assertThat(repo.draft(KEY,LocalDate.parse(DAY))).hasSize(1);
        assertThat(editor.read(district,"people","R1","D1",id)).containsEntry("stageCode","MP");
    }

    @Test
    void 신카_센터를_일보에서_입력하고_확정하면_단계와_상신일이_누적에_남는다() throws Exception {
        var all = editor.options(district,"people",DAY,"R1","D1");
        var report = editor.options(district,"dailyEvangelism",DAY,"R1","D1");
        var expected = new DailyEvangelismData.Stage("SC","신카접수");
        assertThat((List<?>) all.get("stages")).anyMatch(expected::equals);
        assertThat((List<?>) report.get("stages")).anyMatch(expected::equals)
                .anyMatch(new DailyEvangelismData.Stage("SD","센터등록")::equals);
        var form = base(DAY,"가상 신카");
        form.put("stageCode","SC");
        form.put("cardReceivedDate",DAY);
        var temporary = Long.parseLong(drafts.saveForm(district,null,form));
        assertThat(drafts.readForm(district,DAY,"R1","D1",temporary)).containsEntry("cardReceivedDate",DAY);
        drafts.confirm(admin,scope(DAY));
        var id = repo.targets(KEY,LocalDate.parse(DAY)).stream().filter(row->row.name().equals("가상 신카")).findFirst().orElseThrow().id();
        assertThat(editor.read(district,"people","R1","D1",id)).containsEntry("stageCode","SC").containsEntry("cardReceivedDate",DAY);
        var current=drafts.context(district,NEXT,"R1","D1").targets().stream().filter(row->row.personId().equals(Long.toString(id))).findFirst().orElseThrow();
        drafts.change(district,Long.toString(id),new UpdateTargetRequest(NEXT,"R1","D1","센터등록",null,current.revision()),false);
        drafts.confirm(admin,scope(NEXT));
        assertThat(editor.read(district,"people","R1","D1",id)).containsEntry("stageCode","SD").containsEntry("centerRegisteredDate",NEXT);
        assertThat(drafts.context(district,DAY,"R1","D1").targets()).filteredOn(row -> row.personId().equals(Long.toString(id)))
                .extracting(DailyEvangelismData.Target::stageCode).containsExactly("SC");
        assertThat(drafts.context(district,NEXT,"R1","D1").targets()).filteredOn(row -> row.personId().equals(Long.toString(id)))
                .extracting(DailyEvangelismData.Target::stageCode).containsExactly("SD");
        var correction=base(NEXT,"가상 신카");correction.put("stageCode","SC");correction.put("cardReceivedDate",NEXT);
        correction.put("revision",editor.read(district,"people","R1","D1",id).get("revision").toString());
        assertThatThrownBy(()->editor.save(district,"people",id,correction)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_CONFIRMED");
        repo.setFinalized("R1",LocalDate.parse(DAY),true,com.smoa.audit.AuditStamp.system());
        repo.setFinalized("R1",LocalDate.parse(NEXT),true,com.smoa.audit.AuditStamp.system());
        byte[] first=daily.export(admin,DAY,DAY,"R1","D1");
        byte[] applied=daily.applyWorkbook(admin,NEXT,NEXT,"R1","D1",new ByteArrayInputStream(first),"");
        try(var book=new XSSFWorkbook(new ByteArrayInputStream(applied))) {
            var sheet=book.getSheet("교사DB");
            var columns=new HashMap<String,Integer>();sheet.getRow(0).forEach(cell->columns.put(cell.toString(),cell.getColumnIndex()));
            assertThat(sheet.getLastRowNum()).isOne();
            assertThat(sheet.getRow(1).getCell(columns.get("현재단계")).getStringCellValue()).isEqualTo("센터등록");
            assertThat(sheet.getRow(1).getCell(columns.get("신카접수")).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(LocalDate.parse(DAY));
            assertThat(sheet.getRow(1).getCell(columns.get("센터등록")).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(LocalDate.parse(NEXT));
        }
    }

    @Test
    void 사유_줄바꿈과_다른_구역_일자의_초안_조작을_막는다() {
        long id = Long.parseLong(drafts.saveForm(district,null,base(DAY,"가상 탈락")));
        String revision = drafts.readForm(district,DAY,"R1","D1",id).get("revision").toString();
        assertThatThrownBy(() -> drafts.change(district,Long.toString(id),
                new UpdateTargetRequest(DAY,"R1","D1",null,"가상\n줄바꿈",revision),false)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("INVALID_REPORT_FIELD");
        assertThatThrownBy(() -> drafts.readForm(district,NEXT,"R1","D1",id)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("NOT_FOUND");
        assertThatThrownBy(() -> drafts.readForm(district,DAY,"R1","D2",id)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("OUT_OF_SCOPE");
        assertThatThrownBy(() -> drafts.discard(district,Long.toString(id),scope(DAY))).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("DELETE_APPROVAL_REQUIRED");
        assertThat(drafts.context(district,DAY,"R1","D1").pendingChanges()).contains(Long.toString(id));
    }

    @Test
    void 단계변경의_교사는_초안에_표시되고_확정할때만_대상자와_스냅샷에_반영한다() {
        var fields=base("2026-11-25","가상 교사 변경");fields.put("teacher","가상 기존 교사");
        long id=Long.parseLong(editor.save(district,"people",null,fields));
        var before=drafts.context(district,DAY,"R1","D1").targets().stream().filter(t->t.personId().equals(""+id)).findFirst().orElseThrow();
        assertThat(before.teacher()).isEqualTo("가상 기존 교사");
        var changed=drafts.change(district,""+id,new UpdateTargetRequest(DAY,"R1","D1","CA",null,before.revision(),"  가상 새 교사  "),false);
        assertThat(changed.teacher()).isEqualTo("가상 새 교사");
        assertThat(drafts.readForm(district,DAY,"R1","D1",id)).containsEntry("teacher","가상 새 교사");
        assertThat(editor.read(district,"people","R1","D1",id)).containsEntry("teacher","가상 기존 교사");
        var next=drafts.change(district,""+id,new UpdateTargetRequest(DAY,"R1","D1","HB",null,changed.revision()),false);
        assertThat(next.teacher()).isEqualTo("가상 새 교사");
        var confirmed=drafts.confirm(district,scope(DAY));
        assertThat(confirmed.targets()).filteredOn(t->t.personId().equals(""+id)).singleElement()
                .satisfies(t->{assertThat(t.teacher()).isEqualTo("가상 새 교사");assertThat(t.stageCode()).isEqualTo("HB");});
        assertThat(editor.read(district,"people","R1","D1",id)).containsEntry("teacher","가상 새 교사");
        assertThat(repo.snapshots(KEY,LocalDate.parse(DAY),LocalDate.parse(DAY)).get(LocalDate.parse(DAY)).details().get(""+id))
                .containsEntry("상담사","가상 새 교사");
    }

    @Test
    void 기존_초안과_생략된_교사는_보존하고_명시적으로_비운_교사만_지운다() {
        var fields=base("2026-11-25","가상 교사 보존");fields.put("teacher","가상 유지 교사");
        long id=Long.parseLong(editor.save(district,"people",null,fields));
        var before=drafts.context(district,DAY,"R1","D1").targets().stream().filter(t->t.personId().equals(""+id)).findFirst().orElseThrow();
        var legacy=new DailyEvangelismData.Target(before.personId(),before.name(),"CA","찾A",before.status(),before.dropReason(),
                before.source(),before.findDate(),"old-draft",before.introducer(),"NEW");
        repo.saveDraft(KEY,LocalDate.parse(DAY),List.of(new DailyEvangelismData.DraftEdit(id,DailyEvangelismData.DraftAction.STAGE,
                Map.of("stageCode","CA","dropReason",""),before.revision(),legacy)),com.smoa.audit.AuditStamp.system());
        assertThat(drafts.context(district,DAY,"R1","D1").targets()).filteredOn(t->t.personId().equals(""+id))
                .singleElement().satisfies(t->assertThat(t.teacher()).isEqualTo("가상 유지 교사"));
        assertThat(drafts.readForm(district,DAY,"R1","D1",id)).containsEntry("teacher","가상 유지 교사");
        var cleared=drafts.change(district,""+id,new UpdateTargetRequest(DAY,"R1","D1","HB",null,"old-draft",""),false);
        assertThat(cleared.teacher()).isEmpty();
        assertThat(drafts.readForm(district,DAY,"R1","D1",id)).containsEntry("teacher","");
        drafts.confirm(district,scope(DAY));
        assertThat(editor.read(district,"people","R1","D1",id)).containsEntry("teacher","");
    }

    @Test
    void 신규_임시대상도_교사와_단계를_함께_확정하고_취소하면_기존교사를_유지한다() {
        var fields=base("2026-11-25","가상 취소 교사");fields.put("teacher","가상 기존 교사");
        long id=Long.parseLong(editor.save(district,"people",null,fields));
        long temporary=Long.parseLong(drafts.saveForm(district,null,base(DAY,"가상 신규 교사")));
        String revision=drafts.readForm(district,DAY,"R1","D1",temporary).get("revision").toString();
        drafts.change(district,""+temporary,new UpdateTargetRequest(DAY,"R1","D1","CA",null,revision,"가상 등록 교사"),false);
        var confirmed=drafts.confirm(district,scope(DAY));
        assertThat(confirmed.targets()).filteredOn(t->t.name().equals("가상 신규 교사")).singleElement()
                .satisfies(t->{assertThat(Long.parseLong(t.personId())).isPositive();assertThat(t.teacher()).isEqualTo("가상 등록 교사");});
        var old=drafts.context(district,NEXT,"R1","D1").targets().stream().filter(t->t.personId().equals(""+id)).findFirst().orElseThrow();
        drafts.change(district,""+id,new UpdateTargetRequest(NEXT,"R1","D1","CA",null,old.revision(),"가상 미확정 교사"),false);
        drafts.discard(district,""+id,scope(NEXT));
        assertThat(editor.read(district,"people","R1","D1",id)).containsEntry("teacher","가상 기존 교사");
    }

    @Test
    void 낮은단계_잘못된교사명과_변경된버전은_교사초안을_남기지_않는다() {
        long id=Long.parseLong(editor.save(district,"people",null,base("2026-11-25","가상 교사 검증")));
        String revision=editor.read(district,"people","R1","D1",id).get("revision").toString();
        assertThatThrownBy(()->drafts.change(district,""+id,new UpdateTargetRequest(DAY,"R1","D1","MP",null,revision,"가상 교사"),false))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("INVALID_TEACHER_STAGE");
        for(String name:List.of("가".repeat(101),"가상\n교사"))
            assertThatThrownBy(()->drafts.change(district,""+id,new UpdateTargetRequest(DAY,"R1","D1","CA",null,revision,name),false))
                    .isInstanceOf(ApiException.class).extracting("code").isEqualTo("INVALID_REPORT_FIELD");
        assertThatThrownBy(()->drafts.change(district,""+id,new UpdateTargetRequest(DAY,"R1","D1","CA",null,"stale","가상 교사"),false))
                .isInstanceOf(ApiException.class);
        assertThat(repo.draft(KEY,LocalDate.parse(DAY))).isEmpty();
    }

    @Test
    void 관리자는_미확정구역의_저장초안까지_최종확정하고_미기록활동은_비워둔다() {
        long temporary=Long.parseLong(drafts.saveForm(district,null,base(DAY,"가상 강제 확정")));
        var before=drafts.context(district,DAY,"R1","D1").targets().stream().filter(t->t.personId().equals(""+temporary)).findFirst().orElseThrow();
        drafts.change(district,""+temporary,new UpdateTargetRequest(DAY,"R1","D1","CA",null,before.revision(),"가상 확정 교사"),false);
        new DailyFinalizationService(repo,daily,drafts).finalizeRegion(admin,new DailyFinalizationService.Request(DAY,"R1"),true);
        assertThat(repo.isFinalized("R1",LocalDate.parse(DAY))).isTrue();
        assertThat(repo.isConfirmed(new DistrictKey("R1","D2"),LocalDate.parse(DAY))).isTrue();
        assertThat(repo.draft(KEY,LocalDate.parse(DAY))).isEmpty();
        var frozen=drafts.context(district,DAY,"R1","D1");
        assertThat(frozen.confirmed()).isTrue();
        assertThat(frozen.members()).allSatisfy(m->assertThat(m.status()).isNull());
        assertThat(frozen.targets()).filteredOn(t->t.name().equals("가상 강제 확정")).singleElement().satisfies(t->{
            assertThat(Long.parseLong(t.personId())).isPositive();assertThat(t.stageCode()).isEqualTo("CA");assertThat(t.teacher()).isEqualTo("가상 확정 교사");
        });
        assertThatThrownBy(()->drafts.saveForm(district,null,base(DAY,"가상 차단")))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_CONFIRMED");
    }

    @Test
    void 최종확정후_관리자교사초안은_보이고_수정반영시에만_확정원본도_갱신한다() {
        long temporary=Long.parseLong(drafts.saveForm(district,null,base(DAY,"가상 확정 수정")));
        var finalization=new DailyFinalizationService(repo,daily,drafts);
        finalization.finalizeRegion(admin,new DailyFinalizationService.Request(DAY,"R1"),true);
        var before=drafts.context(admin,DAY,"R1","D1").targets().stream().filter(t->t.name().equals("가상 확정 수정")).findFirst().orElseThrow();
        drafts.change(admin,before.personId(),new UpdateTargetRequest(DAY,"R1","D1","CA",null,before.revision(),"가상 관리자 교사"),false);
        var projected=drafts.context(admin,DAY,"R1","D1");
        assertThat(projected.confirmed()).isTrue();
        assertThat(projected.pendingChanges()).contains(before.personId());
        assertThat(projected.targets()).filteredOn(t->t.personId().equals(before.personId())).singleElement().satisfies(t->assertThat(t.teacher()).isEqualTo("가상 관리자 교사"));
        assertThat(drafts.context(district,DAY,"R1","D1").targets()).filteredOn(t->t.personId().equals(before.personId()))
                .singleElement().satisfies(t->assertThat(t.stageCode()).isEqualTo("CB"));
        assertThatThrownBy(()->drafts.change(district,before.personId(),new UpdateTargetRequest(DAY,"R1","D1","MP",null,before.revision()),false))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_CONFIRMED");
        drafts.confirm(admin,scope(DAY));
        var changed=drafts.context(district,DAY,"R1","D1");
        assertThat(changed.targets()).filteredOn(t->t.personId().equals(before.personId())).singleElement().satisfies(t->{
            assertThat(t.stageCode()).isEqualTo("CA");assertThat(t.teacher()).isEqualTo("가상 관리자 교사");
        });
        assertThat(repo.isFinalized("R1",LocalDate.parse(DAY))).isTrue();
        assertThat(repo.snapshots(KEY,LocalDate.parse(DAY),LocalDate.parse(DAY)).get(LocalDate.parse(DAY)).details().get(before.personId()))
                .containsEntry("상담사","가상 관리자 교사");
        var latest=drafts.context(admin,DAY,"R1","D1").targets().stream().filter(t->t.personId().equals(before.personId())).findFirst().orElseThrow();
        drafts.change(admin,latest.personId(),new UpdateTargetRequest(DAY,"R1","D1","HB",null,latest.revision()),false);
        drafts.discard(admin,latest.personId(),scope(DAY));
        assertThat(drafts.context(admin,DAY,"R1","D1").pendingChanges()).isEmpty();
        assertThat(repo.isFinalized("R1",LocalDate.parse(DAY))).isTrue();
    }

    @Test
    void 관리자_대상자관리_상세수정은_확정일보의_상세와_단계일자표식도_보존한다() {
        long id=Long.parseLong(editor.save(district,"people",null,base("2026-11-25","가상 상세 수정")));
        var form=base(DAY,"가상 상세 수정");form.put("findDate","2026-11-25");form.put("tool","가상 첫 도구");
        form.put("revision",drafts.readForm(district,DAY,"R1","D1",id).get("revision").toString());
        drafts.saveForm(district,id,form);
        new DailyFinalizationService(repo,daily,drafts).finalizeRegion(admin,new DailyFinalizationService.Request(DAY,"R1"),true);
        var update=new HashMap<String,String>();
        editor.read(admin,"people","R1","D1",id).forEach((k,v)->update.put(k,v==null?"":v.toString()));
        update.putAll(Map.of("date",DAY,"regionCode","R1","districtCode","D1","tool","가상 변경 도구"));
        editor.save(admin,"people",id,update);
        var detail=repo.snapshots(KEY,LocalDate.parse(DAY),LocalDate.parse(DAY)).get(LocalDate.parse(DAY)).details().get(""+id);
        assertThat(detail).containsEntry("도구","가상 변경 도구").containsEntry("_stageDates","v1");
        assertThat(repo.isFinalized("R1",LocalDate.parse(DAY))).isTrue();
    }

    @Test
    void 최종확정일의_일보제외단계도_비관리자수정을_막고_다음날진행은_허용한다() {
        var first=base(DAY,"가상 최종일 단계");
        long id=Long.parseLong(editor.save(district,"people",null,first));
        new DailyFinalizationService(repo,daily,drafts).finalizeRegion(admin,new DailyFinalizationService.Request(DAY,"R1"),true);
        var advance=new HashMap<>(first);advance.put("stageCode","SC");advance.put("cardReceivedDate",DAY);
        advance.put("revision",editor.read(district,"people","R1","D1",id).get("revision").toString());
        assertThatThrownBy(()->editor.save(district,"people",id,advance)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_CONFIRMED");
        advance.put("date",NEXT);
        assertThatThrownBy(()->editor.save(district,"people",id,advance)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_CONFIRMED");
        advance.put("cardReceivedDate",NEXT);
        editor.save(district,"people",id,advance);
        assertThat(editor.read(district,"people","R1","D1",id)).containsEntry("stageCode","SC");
        var rewrite=new HashMap<>(advance);rewrite.put("stageCode","SD");rewrite.put("centerRegisteredDate",DAY);rewrite.put("stageApplyDate",DAY);
        rewrite.put("revision",editor.read(admin,"people","R1","D1",id).get("revision").toString());
        assertThatThrownBy(()->editor.save(district,"people",id,rewrite)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_CONFIRMED");
        editor.save(admin,"people",id,rewrite);
        assertThat(editor.read(admin,"people","R1","D1",id)).containsEntry("centerRegisteredDate",DAY)
                .containsEntry("stageCode","SC"); // A correction to an earlier day must retain the later recorded stage.
        assertThat(repo.isFinalized("R1",LocalDate.parse(DAY))).isTrue();
    }

    private static Map<String,String> base(String day,String name) {
        return new HashMap<>(Map.of("date",day,"regionCode","R1","districtCode","D1","name",name,"employeeId","101",
                "stageCode","CB","findDate",day));
    }

    private static final String CREATE_REQUEST="a62ca2e8-9830-4e8e-8a12-6e9cb7ab7416";
    private static Map<String,String> createFields(String name) {
        var input=base(DAY,name);input.put("requestId",CREATE_REQUEST);return input;
    }

    @Test void retryingAnUncertainCreateReturnsTheSameDraftAndStoresNoApplicantDataInItsLedger() {
        var input=createFields("가상 재시도 대상");input.put("phone","01000000123");
        String first=drafts.saveForm(district,null,input),again=drafts.saveForm(district,null,input);
        assertThat(again).isEqualTo(first);assertThat(repo.draft(KEY,LocalDate.parse(DAY))).hasSize(1);
        String key=DailyReportDraftService.createRequestKey(district,CREATE_REQUEST),stored=repo.createRequest(key);
        assertThat(key).matches("DC1_[a-f0-9]{64}");
        assertThat(stored).doesNotContain("가상 재시도 대상","01000000123","phone","name","actor",CREATE_REQUEST)
                .contains("digest","draftId","regionCode","districtCode","date");
        assertThat(drafts.readForm(district,DAY,"R1","D1",Long.parseLong(first)))
                .containsEntry("phone","01000000123").doesNotContainKey("_createRequestKey");
    }

    @Test void aUsedCreateRequestCannotChangeItsFieldsDateOrDistrict() {
        var input=createFields("가상 원본");String first=drafts.saveForm(district,null,input);
        var changed=new HashMap<>(input);changed.put("name","다른 이름");
        assertThatThrownBy(()->drafts.saveForm(district,null,changed)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_CREATE_REQUEST_CHANGED");
        var anotherDay=new HashMap<>(input);anotherDay.put("date",NEXT);anotherDay.put("findDate",NEXT);
        assertThatThrownBy(()->drafts.saveForm(district,null,anotherDay)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_CREATE_REQUEST_CHANGED");
        var otherDistrict=new HashMap<>(input);otherDistrict.put("districtCode","D2");otherDistrict.put("employeeId","201");
        assertThatThrownBy(()->drafts.saveForm(admin,null,otherDistrict)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_CREATE_REQUEST_CHANGED");
        assertThat(repo.draft(KEY,LocalDate.parse(DAY))).hasSize(1);
        assertThat(repo.draft(KEY,LocalDate.parse(NEXT))).isEmpty();
        assertThat(repo.draft(new DistrictKey("R1","D2"),LocalDate.parse(DAY))).isEmpty();
        assertThat(drafts.saveForm(district,null,input)).isEqualTo(first);
    }

    @Test void anotherActorCannotUseARequestIdToReadTheFirstActorsDraft() {
        var input=createFields("가상 별도 작성");String first=drafts.saveForm(district,null,input);
        var account=new Account("second-actor","user2","다른 가상 사람","pkg","hash",true,1);
        var another=new AccessGrant(account,"pkg","테스트",true,false,district.permissions(),Map.of(),district.scope());
        String second=drafts.saveForm(another,null,input);
        assertThat(second).isNotEqualTo(first);assertThat(repo.draft(KEY,LocalDate.parse(DAY))).hasSize(2);
        assertThat(DailyReportDraftService.createRequestKey(another,CREATE_REQUEST))
                .isNotEqualTo(DailyReportDraftService.createRequestKey(district,CREATE_REQUEST));
    }

    @Test void aConfirmedAndReopenedCreateRequestCannotCreateThePersonAgain() {
        var input=createFields("가상 한 번만 확정");drafts.saveForm(district,null,input);drafts.confirm(district,scope(DAY));
        assertThatThrownBy(()->drafts.saveForm(district,null,input)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_CONFIRMED");
        repo.cancelConfirmation(KEY,LocalDate.parse(DAY),com.smoa.audit.AuditStamp.current());
        assertThatThrownBy(()->drafts.saveForm(district,null,input)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_CREATE_REQUEST_CONSUMED");
        assertThat(repo.draft(KEY,LocalDate.parse(DAY))).isEmpty();
        assertThat(repo.targets(KEY,LocalDate.parse(DAY))).filteredOn(p->p.name().equals("가상 한 번만 확정")).hasSize(1);
    }

    @Test void aConsumedRequestCannotReturnAnUnrelatedReusedNegativeDraftId() {
        var first=createFields("가상 취소 대상");String old=drafts.saveForm(district,null,first);
        repo.saveDraft(KEY,LocalDate.parse(DAY),List.of(),com.smoa.audit.AuditStamp.current());
        var second=createFields("가상 다른 대상");second.put("requestId","ddf45d77-f646-4eb4-a738-937eb2c36092");
        assertThat(drafts.saveForm(district,null,second)).isEqualTo(old);
        assertThatThrownBy(()->drafts.saveForm(district,null,first)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_CREATE_REQUEST_CONSUMED");
        assertThat(repo.draft(KEY,LocalDate.parse(DAY))).singleElement().satisfies(e->assertThat(e.target().name()).isEqualTo("가상 다른 대상"));
    }

    @Test void invalidCreateKeysAndAnOutsideDistrictCannotAppendDrafts() {
        var input=createFields("가상 잘못된 키");input.put("requestId","not-a-uuid");
        assertThatThrownBy(()->drafts.saveForm(district,null,input)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("INVALID_REPORT_REQUEST_ID");
        input.put("requestId",CREATE_REQUEST);input.put("districtCode","D2");input.put("employeeId","201");
        assertThatThrownBy(()->drafts.saveForm(district,null,input)).isInstanceOf(ApiException.class);
        assertThat(repo.draft(KEY,LocalDate.parse(DAY))).isEmpty();
        assertThat(repo.createRequest(DailyReportDraftService.createRequestKey(district,CREATE_REQUEST))).isNull();
    }

    @Test void aFailedDraftSaveCannotConsumeTheCreateRequest() {
        var broken=org.mockito.Mockito.spy(repo);
        org.mockito.Mockito.doThrow(new IllegalStateException("가상 저장 실패")).when(broken)
                .saveDraft(org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.any(),org.mockito.ArgumentMatchers.anyList(),org.mockito.ArgumentMatchers.any());
        var service=new DailyReportDraftService(daily,broken,editor,vault);
        assertThatThrownBy(()->service.saveForm(district,null,createFields("가상 실패 대상"))).isInstanceOf(IllegalStateException.class);
        org.mockito.Mockito.verify(broken,org.mockito.Mockito.never()).recordCreateRequest(
                org.mockito.ArgumentMatchers.anyString(),org.mockito.ArgumentMatchers.anyString(),org.mockito.ArgumentMatchers.any());
        assertThat(repo.createRequest(DailyReportDraftService.createRequestKey(district,CREATE_REQUEST))).isNull();
    }

    private static ConfirmRequest scope(String day) { return new ConfirmRequest(day,"R1","D1"); }

    private static AccessGrant grant(boolean admin) {
        var account = new Account("actor","user","가상 사람","pkg","hash",true,1);
        var permit = new ActionPermission(true,true,true,true);
        return new AccessGrant(account,"pkg","테스트",true,admin,Map.of("people",permit,"dailyEvangelism",permit),
                Map.of(),admin ? DataScope.all() : DataScope.org(List.of(KEY)));
    }
}
