package com.smoa.dailyevangelism;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.common.ApiException;
import com.smoa.config.SmoaProperties;
import com.smoa.crypto.ContactVault;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.memory.MemoryReferenceRepository;
import com.smoa.scope.ScopeEnforcer;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class TargetEditorServiceTest {
    private final DistrictKey district = new DistrictKey("R1","D1");
    private final MemoryDailyEvangelismRepository repository = new MemoryDailyEvangelismRepository();
    private final DailyEvangelismService daily;
    private final TargetEditorService editor;
    private final AccessGrant writer = grant(true,district);

    TargetEditorServiceTest() {
        var environment = new MockEnvironment();
        environment.setActiveProfiles("local-memory");
        var reference = new MemoryReferenceRepository();
        var vault = new ContactVault(new SmoaProperties(null,null,null,null,new SmoaProperties.Contact("")),environment);
        daily = new DailyEvangelismService(repository,reference,new ScopeEnforcer(reference),vault);
        editor = new TargetEditorService(daily,repository,vault);
    }

    private AccessGrant grant(boolean write, DistrictKey key) {
        var user = new Account("actor","test","가상 계정","pkg","hash",true,1);
        var permission = new ActionPermission(true,true,write,false);
        return new AccessGrant(user,"pkg","테스트",true,false,Map.of("people",permission,"dailyEvangelism",permission),
                Map.of(),DataScope.org(List.of(key)));
    }

    @Test
    void 신규_만픽은_찾B일과_만픽일이_같아도_원본과_일보_이력에_저장된다() {
        String day="2026-11-27";
        var fields=new HashMap<>(Map.of("date",day,"regionCode","R1","districtCode","D1","employeeId","101",
                "name","가상 신규 만픽","stageCode","MP","findDate",day,"manpikDate",day));
        long id=Long.parseLong(editor.save(writer,"people",null,fields));
        assertThat(editor.read(writer,"people","R1","D1",id)).containsEntry("findDate",day)
                .containsEntry("manpikDate",day).containsEntry("stageCode","MP");
        assertThat(repository.changes(district,java.time.LocalDate.parse(day),java.time.LocalDate.parse(day)))
                .anySatisfy(change->{assertThat(change.personId()).isEqualTo(Long.toString(id));
                    assertThat(change.toStage()).isEqualTo("MP");});
    }

    @Test
    void 탈락일을_등록하고_정정하며_복귀하더라도_독립된_일보_이력을_보존한다() {
        String day = "2026-11-28";
        var fields = new HashMap<>(Map.of("date",day,"regionCode","R1","districtCode","D1","employeeId","101",
                "name","가상 대상","stageCode","CB","findDate","2026-11-20","failDate","2026-11-24","dropReason","가상 사유"));
        long id = Long.parseLong(editor.save(writer,"people",null,fields));
        var form = editor.read(writer,"dailyEvangelism","R1","D1",id);
        assertThat(form).containsEntry("failDate","2026-11-24").containsEntry("dropReason","가상 사유");
        fields.put("revision",form.get("revision").toString());
        fields.remove("failDate"); fields.remove("dropReason");
        editor.save(writer,"people",id,fields);
        form = editor.read(writer,"people","R1","D1",id);
        assertThat(form).containsEntry("failDate","2026-11-24").containsEntry("dropReason","가상 사유");
        fields.put("revision",form.get("revision").toString());
        fields.put("failDate","2026-02-30");
        assertThatThrownBy(() -> editor.save(writer,"people",id,fields)).isInstanceOf(ApiException.class);
        fields.put("failDate","2026-11-19");
        assertThatThrownBy(() -> editor.save(writer,"people",id,fields)).isInstanceOf(ApiException.class);
        fields.put("failDate","2026-11-25");
        editor.save(writer,"people",id,fields);
        var from = java.time.LocalDate.parse("2026-11-20");
        var to = java.time.LocalDate.parse(day);
        assertThat(repository.changes(district,from,to)).filteredOn(e -> "DROP".equals(e.action()))
                .extracting(DailyEvangelismData.Change::date).containsExactly(java.time.LocalDate.parse("2026-11-25"));
        fields.put("revision",editor.read(writer,"people","R1","D1",id).get("revision").toString());
        fields.put("failDate",""); fields.put("returnDate","2026-11-24");
        assertThatThrownBy(() -> editor.save(writer,"people",id,fields)).isInstanceOf(ApiException.class);
        fields.put("stageCode","MP"); fields.put("stageApplyDate","2026-11-27"); fields.put("returnDate","2026-11-26");
        editor.save(writer,"people",id,fields);
        assertThat(editor.read(writer,"people","R1","D1",id)).containsEntry("failDate","").containsEntry("stageCode","MP");
        assertThat(repository.latestReturnDate(id)).isEqualTo(java.time.LocalDate.parse("2026-11-26"));
        fields.put("revision",editor.read(writer,"people","R1","D1",id).get("revision").toString());
        fields.put("failDate","2026-11-25");
        assertThatThrownBy(() -> editor.save(writer,"people",id,fields)).isInstanceOf(ApiException.class);
        assertThat(repository.changes(district,from,to)).filteredOn(e -> "DROP".equals(e.action())).hasSize(1);
        assertThat(repository.changes(district,from,to)).filteredOn(e -> "STAGE".equals(e.action()))
                .extracting(DailyEvangelismData.Change::date).containsExactly(java.time.LocalDate.parse("2026-11-27"));
    }

    @Test
    void 탈락_복귀_재탈락의_날짜가_겹쳐도_일보는_하루_한명이고_이후_정정하면_과거_일자를_살린다() {
        var day = java.time.LocalDate.parse("2026-11-28");
        var fields = new HashMap<>(Map.of("date",day.toString(),"regionCode","R1","districtCode","D1","employeeId","101",
                "name","가상 대상","stageCode","CB","findDate","2026-11-20","failDate","2026-11-24","dropReason","이전 사유"));
        long id = Long.parseLong(editor.save(writer,"people",null,fields));
        for (String fail : List.of("", "2026-11-24", "2026-11-25", "2026-11-24")) {
            fields.put("revision",editor.read(writer,"people","R1","D1",id).get("revision").toString());
            fields.put("failDate",fail);
            if (fail.isEmpty()) fields.put("returnDate","2026-11-24");
            else fields.remove("returnDate");
            fields.put("dropReason","최근 사유");
            editor.save(writer,"people",id,fields);
            var drops = repository.changes(district,day.minusDays(8),day).stream().filter(e -> e.action().equals("DROP")).toList();
            assertThat(drops).extracting(DailyEvangelismData.Change::date).doesNotHaveDuplicates();
            if (fail.equals("2026-11-25")) {
                assertThat(drops).extracting(DailyEvangelismData.Change::dropReason).containsExactly("이전 사유","최근 사유");
            } else {
                assertThat(drops).hasSize(1);
                if (!fail.isEmpty()) assertThat(drops.get(0).dropReason()).isEqualTo("최근 사유");
            }
        }
    }

    @Test
    void 이관한_탈락_날짜만_있는_경우_복귀_전_해당_시점의_정보를_일보_이력에_남긴다() {
        var mapper = mock(DailyEvangelismMapper.class);
        when(mapper.journalAvailable()).thenReturn(true);
        when(mapper.currentDropLog(anyMap())).thenReturn(null);
        var storage = new MyBatisDailyEvangelismRepository(mapper,mock(com.smoa.config.LibraryContext.class),
                new MemoryReferenceRepository(),mock(com.smoa.module.mapper.RecordsMapper.class),mock(DailyDeletionMapper.class),mock(com.smoa.crypto.ContactVault.class));
        var row = new HashMap<String,Object>(Map.of("personId",1L,"name","수정 이름","priorDropDate","20261110",
                "priorReason","과거 사유","dropReason","","priorDropSnapshot",Map.of("name","과거 이름","employeeName","과거 인도자")));
        row.put("returnDate","20261116");
        row.put("fromStage","MP");
        storage.saveDropout(row);
        var calls = inOrder(mapper);
        calls.verify(mapper).currentDropLog(row);
        calls.verify(mapper).insertChange(argThat(snapshot -> snapshot.get("name").equals("과거 이름")
                && snapshot.get("employeeName").equals("과거 인도자") && snapshot.get("kind").equals("DROP")
                && snapshot.get("date").equals("20261110") && snapshot.get("dropReason").equals("과거 사유")));
        calls.verify(mapper).insertChange(argThat(snapshot -> "STAGE".equals(snapshot.get("kind")) && snapshot.get("toStage") == null
                && "MP".equals(snapshot.get("fromStage")) && "20261116".equals(snapshot.get("date"))));
        calls.verify(mapper).saveDropout(row);
    }

    @Test
    void 기본정보_편집폼에서_과거_상신을_정정해도_이후_단계를_유지한다() {
        var fields=new HashMap<>(Map.of("date","2026-11-26","regionCode","R1","districtCode","D1","employeeId","101",
                "name","가상 편집","stageCode","CB","findDate","2026-11-26"));
        long id=Long.parseLong(editor.save(writer,"dailyEvangelism",null,fields));
        fields.put("date","2026-11-29"); fields.put("stageCode","MP");
        fields.put("revision",editor.read(writer,"people","R1","D1",id).get("revision").toString());
        editor.save(writer,"people",id,fields);
        fields.put("stageCode","CA"); fields.put("stageApplyDate","2026-11-27");
        fields.put("revision",editor.read(writer,"people","R1","D1",id).get("revision").toString());
        editor.save(writer,"people",id,fields);
        assertThat(editor.read(writer,"people","R1","D1",id)).containsEntry("stageCode","MP");
        assertThat(daily.context(writer,"2026-11-27","R1","D1").targets()).filteredOn(t->t.personId().equals(Long.toString(id)))
                .extracting(DailyEvangelismData.Target::stageCode).containsExactly("CA");
    }

    @Test
    void 대상자_관리도_확정일_정정을_막고_후일_복귀는_기존_일보를_보존한다() {
        var fields=new HashMap<>(Map.of("date","2026-11-27","regionCode","R1","districtCode","D1","employeeId","101",
                "name","가상 확정","stageCode","CB","findDate","2026-11-25","failDate","2026-11-27"));
        long id=Long.parseLong(editor.save(writer,"people",null,fields));
        var admin=new AccessGrant(writer.account(),"pkg","관리",true,true,writer.permissions(),Map.of(),DataScope.all());
        daily.confirm(admin,new DailyEvangelismData.ConfirmRequest("2026-11-27","R1","D1"));
        fields.put("date","2026-11-28");
        fields.put("revision",editor.read(writer,"people","R1","D1",id).get("revision").toString());
        fields.put("failDate","2026-11-26");
        assertThatThrownBy(()->editor.save(writer,"people",id,fields)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_BEFORE_LATEST_CONFIRMATION");
        fields.put("failDate",""); fields.put("returnDate","2026-11-28");
        editor.save(writer,"people",id,fields);
        assertThat(daily.context(writer,"2026-11-27","R1","D1").targets()).filteredOn(t->t.personId().equals(Long.toString(id)))
                .extracting(DailyEvangelismData.Target::reportGroup).containsExactly("DROP");
        assertThat(daily.context(writer,"2026-11-28","R1","D1").targets()).filteredOn(t->t.personId().equals(Long.toString(id)))
                .extracting(DailyEvangelismData.Target::reportGroup).containsExactly("KEEP");
    }

    @Test
    void 일보에서_만든_대상자를_관리에서_같은_정보로_편집하고_명단에서_연락처를_숨긴다() {
        var fields = new HashMap<>(Map.of("date","2026-11-28","regionCode","R1","districtCode","D1",
                "employeeId","101","name","가상 대상","stageCode","CB","findDate","2026-11-24",
                "phone","010-0000-1234","foundTime","12:35","age","20000101"));
        fields.put("manpikDate","2026-11-27");
        long id = Long.parseLong(editor.save(writer,"dailyEvangelism",null,fields));
        var form = editor.read(writer,"people","R1","D1",id);
        assertThat(form).containsEntry("phoneLast4","1234").doesNotContainKey("phone").containsEntry("foundTime","12:35")
                .containsEntry("manpikDate","2026-11-27").containsEntry("age","20000101").containsEntry("className","1B")
                .doesNotContainKeys("intakePhone","phoneEnc","legacyPhone","migKey");
        assertThat(repository.targetForm(district,id).get("phoneEnc")).isNotEqualTo("010-0000-1234");
        assertThat(daily.context(writer,"2026-11-28","R1","D1").targets().toString()).doesNotContain("010-0000-1234");
        fields.put("revision",form.get("revision").toString());
        fields.remove("phone");
        fields.put("name","수정 대상"); fields.put("stageCode","MP");
        editor.save(writer,"people",id,fields);
        assertThat(editor.read(writer,"dailyEvangelism","R1","D1",id)).containsEntry("name","수정 대상")
                .containsEntry("stageCode","MP").containsEntry("phone","010-0000-1234");
        assertThatThrownBy(() -> editor.save(writer,"people",id,fields)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("TARGET_CHANGED");
        assertThatThrownBy(() -> editor.read(grant(false,district),"people","R1","D1",id)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("TARGET_EDIT_DENIED");
        assertThatThrownBy(() -> editor.read(writer,"people","R2","D1",id)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> editor.read(grant(true,new DistrictKey("R2","D1")),"people","R2","D1",id))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("NOT_FOUND");
    }
}
