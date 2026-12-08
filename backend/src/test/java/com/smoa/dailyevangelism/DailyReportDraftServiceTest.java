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
    private final AccessGrant admin = grant(true);
    private final AccessGrant district = grant(false);

    DailyReportDraftServiceTest() {
        var reference = new MemoryReferenceRepository();
        var environment = new MockEnvironment();
        environment.setActiveProfiles("local-memory");
        var vault = new ContactVault(new SmoaProperties(null,null,null,null,new SmoaProperties.Contact("")),environment);
        daily = new DailyEvangelismService(repo,reference,new ScopeEnforcer(reference));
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
        new DailyFinalizationService(repo,daily).finalizeRegion(admin,new DailyFinalizationService.Request(DAY,"R1"),true);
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
    void 다른_일자의_먼저_확정된_상신은_과거_일보를_확정해도_유지한다() throws Exception {
        var initial = base("2026-11-25","가상 이력");
        long id = Long.parseLong(editor.save(district,"people",null,initial));
        var later = base(NEXT,"가상 이력");
        later.put("findDate","2026-11-25");
        later.put("stageCode","MP");
        later.put("revision",editor.read(district,"people","R1","D1",id).get("revision").toString());
        drafts.saveForm(district,id,later);
        drafts.confirm(admin,scope(NEXT));
        var earlier = base(DAY,"가상 이력");
        earlier.put("findDate","2026-11-25");
        earlier.put("stageCode","CA");
        earlier.put("revision",drafts.readForm(district,DAY,"R1","D1",id).get("revision").toString());
        drafts.saveForm(district,id,earlier);
        assertThat(editor.read(district,"people","R1","D1",id)).containsEntry("stageCode","MP");
        drafts.confirm(admin,scope(DAY));
        assertThat(drafts.context(district,DAY,"R1","D1").targets()).filteredOn(row -> row.personId().equals(Long.toString(id)))
                .extracting(DailyEvangelismData.Target::stageCode).containsExactly("CA");
        assertThat(editor.read(district,"people","R1","D1",id)).containsEntry("stageCode","MP");
    }

    @Test
    void 신카_센터는_일보와_일보_엑셀에서_빠지며_확정일에도_대상자_관리에서만_수정된다() throws Exception {
        var form = base(DAY,"가상 별도");
        var id = Long.parseLong(editor.save(district,"people",null,form));
        drafts.confirm(admin,scope(DAY));
        var all = editor.options(district,"people",DAY,"R1","D1");
        var report = editor.options(district,"dailyEvangelism",DAY,"R1","D1");
        var expected = new DailyEvangelismData.Stage("SC","신카접수");
        assertThat((List<?>) all.get("stages")).anyMatch(expected::equals);
        assertThat((List<?>) report.get("stages")).noneMatch(expected::equals);
        var bad = base(NEXT,"가상 별도");
        bad.put("stageCode","SC");
        assertThatThrownBy(() -> drafts.saveForm(district,null,bad)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("INVALID_REPORT_CODE");
        form.put("stageCode","SC");
        form.put("cardReceivedDate",DAY);
        form.put("revision",editor.read(district,"people","R1","D1",id).get("revision").toString());
        editor.save(district,"people",id,form);
        assertThat(editor.read(district,"people","R1","D1",id)).containsEntry("stageCode","SC").containsEntry("cardReceivedDate",DAY);
        assertThat(drafts.context(district,DAY,"R1","D1").targets()).filteredOn(row -> row.personId().equals(Long.toString(id)))
                .extracting(DailyEvangelismData.Target::stageCode).containsExactly("CB");
        assertThat(drafts.context(district,NEXT,"R1","D1").targets()).noneMatch(row -> row.personId().equals(Long.toString(id)));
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

    private static Map<String,String> base(String day,String name) {
        return new HashMap<>(Map.of("date",day,"regionCode","R1","districtCode","D1","name",name,"employeeId","101",
                "stageCode","CB","findDate",day));
    }

    private static ConfirmRequest scope(String day) { return new ConfirmRequest(day,"R1","D1"); }

    private static AccessGrant grant(boolean admin) {
        var account = new Account("actor","user","가상 사람","pkg","hash",true,1);
        var permit = new ActionPermission(true,true,true,true);
        return new AccessGrant(account,"pkg","테스트",true,admin,Map.of("people",permit,"dailyEvangelism",permit),
                Map.of(),admin ? DataScope.all() : DataScope.org(List.of(KEY)));
    }
}
