package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import org.apache.poi.poifs.crypt.Decryptor;
import org.apache.poi.poifs.crypt.EncryptionInfo;
import org.apache.poi.poifs.crypt.EncryptionMode;
import org.apache.poi.poifs.filesystem.FileMagic;
import org.apache.poi.poifs.filesystem.POIFSFileSystem;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;

import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.common.ApiException;
import com.smoa.dailyevangelism.DailyEvangelismData.ActivityInput;
import com.smoa.dailyevangelism.DailyEvangelismData.ActivityRequest;
import com.smoa.dailyevangelism.DailyEvangelismData.AssignIntakeRequest;
import com.smoa.dailyevangelism.DailyEvangelismData.NewTargetRequest;
import com.smoa.dailyevangelism.DailyEvangelismData.UpdateTargetRequest;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.memory.MemoryReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

class DailyEvangelismServiceTest {
    private static final String DAY = "2026-11-30";
    private static final String PREVIOUS = "2026-11-29";
    private static final DistrictKey FIRST = new DistrictKey("R1", "D1");
    private final AccessGrant district = grant(DataScope.org(List.of(FIRST)));
    private final AccessGrant administrator = grant(DataScope.all());
    private final DailyEvangelismService service;
    private final MemoryDailyEvangelismRepository records=new MemoryDailyEvangelismRepository();

    DailyEvangelismServiceTest() {
        var reference = new MemoryReferenceRepository();
        this.service = new DailyEvangelismService(records, reference, new ScopeEnforcer(reference),org.mockito.Mockito.mock(com.smoa.crypto.ContactVault.class));
    }

    @Test
    void gospelCIsSelectableBeforeGospelBAndAAndStageChangesAreRecorded() {
        var context = service.context(district, DAY, "R1", "D1");
        var codes = context.stages().stream().map(DailyEvangelismData.Stage::code).toList();
        assertThat(codes.subList(codes.indexOf("YD"), codes.indexOf("BA") + 1)).containsExactly("YD", "BC", "BB", "BA");
        var created = service.create(district, new NewTargetRequest(DAY, "R1", "D1", "가상 복C", "101", "BC", DAY, "개척", "노방"));
        assertThat(created.stageCode()).isEqualTo("BC");
        assertThat(created.stageName()).isEqualTo("복C");
        var updated = service.update(district, created.personId(), new UpdateTargetRequest(DAY, "R1", "D1", "BB", null, created.revision()));
        assertThat(updated.stageCode()).isEqualTo("BB");
        assertThat(service.summary(administrator, DAY, "R1", "D1").day().changes()).extracting(DailyEvangelismData.Change::toStage)
                .contains("복C", "복B");
    }

    @Test
    void gospelCPromotionSavesTeacherAndKeepsFirstDateAcrossSubsequentDays() {
        var created=service.create(district,new NewTargetRequest(PREVIOUS,"R1","D1","가상 단계","101","YD",PREVIOUS,"개척","노방"));
        var bc=service.update(district,created.personId(),new UpdateTargetRequest(PREVIOUS,"R1","D1","BC",null,created.revision(),"가상 교사"));
        assertThat(bc.teacher()).isEqualTo("가상 교사");
        var bb=service.update(district,bc.personId(),new UpdateTargetRequest(DAY,"R1","D1","BB",null,bc.revision()));
        assertThat(records.targetForm(FIRST,Long.parseLong(bb.personId())).get("bokshinDate")).isEqualTo("20261129");
        assertThat(service.summary(administrator,DAY,"R1","D1").day().changes()).extracting(DailyEvangelismData.Change::toStage)
                .contains("복B").doesNotContain("복C");
    }

    @Test
    void intakeAndReportWritesShareTheSameConfirmationGuard() {
        var day=LocalDate.parse(DAY);
        assertThat(service.lockUnconfirmedDay(FIRST,day)).isTrue();
        service.confirm(administrator,new DailyEvangelismData.ConfirmRequest(DAY,"R1","D1"));
        assertThat(service.lockUnconfirmedDay(FIRST,day)).isFalse();
        assertThat(service.lockUnconfirmedDay(FIRST,day.plusDays(1))).isTrue();
        assertThatThrownBy(()->service.requireEditable(FIRST,day)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_CONFIRMED");
    }

    @Test
    void 활동_저장_취소와_주간_집계는_날짜별_기록에서_계산한다() {
        save("2026-11-24", new ActivityInput("101", 3));
        save("2026-11-29", new ActivityInput("101", 1), new ActivityInput("102", 2));
        var response = save(DAY, new ActivityInput("101", 4), new ActivityInput("102", 3), new ActivityInput("103", 4));
        assertThat(response.members()).extracting(DailyEvangelismData.Member::status).containsExactly(4, 3, 4);
        var summary = service.summary(administrator, DAY, "R1", "D1");
        assertThat(summary.day().activeCount()).isEqualTo(1);
        assertThat(summary.week().statusCounts()).isEqualTo(Map.of(1, 1, 2, 1, 3, 0, 4, 1));
        assertThat(summary.weeklyComparison().activeDifference()).isEqualTo(1);
        assertThat(summary.weeklyComparison().activeToInactive()).isEmpty();
        assertThat(service.summary(district,DAY,"R1","D1").week()).isNull();
        assertThatThrownBy(() -> service.export(district, DAY,DAY,"R1","D1")).isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_ADMIN_REQUIRED");
        assertThat(save(DAY, new ActivityInput("103", null)).members().getLast().status()).isNull();
        assertThatThrownBy(() -> save(DAY, new ActivityInput("201", 1))).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> service.summary(district, DAY, "R2", "D1")).isInstanceOf(ApiException.class);
    }

    @Test
    void 두_주에_모두_기록된_활동자만_비활동_전환에_포함한다() {
        save("2026-11-25", new ActivityInput("101",2), new ActivityInput("102",1));
        save("2026-11-30", new ActivityInput("101",4), new ActivityInput("103",4));
        assertThat(service.summary(administrator,DAY,"R1","D1").weeklyComparison().activeToInactive())
                .containsExactly("가상 활동자 1");
    }

    @Test
    void 신규_단계_탈락을_저장하며_이전_버전과_다른_구역은_차단한다() {
        var target = service.create(district, new NewTargetRequest(DAY, "R1", "D1", "가상 신규",
                "101", "찾B", DAY, "개척", "노방"));
        var updated = service.update(district, target.personId(), new UpdateTargetRequest(DAY, "R1", "D1", "만픽",
                null, target.revision()));
        assertThatThrownBy(() -> service.update(district, target.personId(),
                new UpdateTargetRequest(DAY, "R1", "D1", null, "연락 두절", target.revision())))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("TARGET_CHANGED");
        var dropped = service.update(district, target.personId(),
                new UpdateTargetRequest(DAY, "R1", "D1", null, "연락 두절", updated.revision()));
        assertThat(dropped.status()).isEqualTo("DROPPED");
        assertThat(service.summary(administrator, DAY, "R1", "D1").day().changes()).extracting(DailyEvangelismData.Change::action)
                .containsExactly("NEW", "STAGE", "DROP");
        assertThatThrownBy(() -> service.update(administrator, target.personId(),
                new UpdateTargetRequest(DAY, "R2", "D1", "콜링", null, dropped.revision())))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("NOT_FOUND");
    }

    @Test
    void 미배정_여백은_전체_범위만_배정하며_찾기일은_최초_찾B를_저장할_때_정한다() {
        assertThat(service.context(district, DAY, "R1", "D1").pendingIntake()).isEmpty();
        var pending = service.context(administrator, DAY, "R1", "D1").pendingIntake().getFirst();
        var assignment = new AssignIntakeRequest(DAY, "R1", "D1", "101", pending.revision());
        assertThatThrownBy(() -> service.assignIntake(district, pending.personId(), assignment))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("INTAKE_SCOPE_DENIED");
        var assigned = service.assignIntake(administrator, pending.personId(), assignment);
        assertThat(assigned.source()).isEqualTo("YEOBEAK");
        assertThat(assigned.findDate()).isNull();
        assertThat(service.context(district, DAY, "R1", "D1").targets())
                .extracting(DailyEvangelismData.Target::personId).contains(assigned.personId());
        assertThat(service.context(administrator, DAY, "R1", "D1").pendingIntake()).isEmpty();
        var found = service.update(district, assigned.personId(),
                new UpdateTargetRequest(DAY, "R1", "D1", "찾B", null, assigned.revision()));
        assertThat(found.findDate()).isEqualTo(LocalDate.parse(DAY));
    }

    @Test
    void 누적_엑셀을_다시_반영해도_반복_행을_만들지_않는다() throws Exception {
        save(DAY, new ActivityInput("101", 1));
        service.create(district, new NewTargetRequest(DAY, "R1", "D1", "가상 대상",
                "101", "찾B", DAY, "개척", "노방"));
        assertThatThrownBy(() -> service.export(administrator, DAY, DAY, "R1", "D1"))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("NO_CONFIRMED_REPORTS");
        confirm(DAY);
        byte[] first = service.export(administrator, DAY, DAY, "R1", "D1");
        byte[] reapplied = apply(first, null, DAY, DAY);
        try (var book = new XSSFWorkbook(new ByteArrayInputStream(reapplied))) {
            assertThat(book.getSheet("활동수").getLastRowNum()).isEqualTo(1);
            assertThat(book.getSheet("찾기DB").getLastRowNum()).isEqualTo(1);
            assertThat(book.getSheet("교사DB").getLastRowNum()).isZero();
            assertThat(book.getSheet("변경내역").getLastRowNum()).isEqualTo(1);
        }
    }

    @Test
    void 암호화_엑셀_상신은_같은_비밀번호와_수식을_보존하고_재반영해도_중복되지_않는다() throws Exception {
        var target = service.create(district, new NewTargetRequest(PREVIOUS, "R1", "D1", "가상 상신",
                "101", "CA", PREVIOUS, "GC", "노방"));
        String password = " 가상-파일-비밀번호  ";
        confirm(PREVIOUS);
        byte[] base = service.export(administrator, PREVIOUS, PREVIOUS, "R1", "D1");
        byte[] encrypted;
        try (var book = new XSSFWorkbook(new ByteArrayInputStream(base))) {
            book.getSheet("교사DB").getRow(0).createCell(30).setCellFormula("1+1");
            encrypted = fixtureEncryption(book, password);
        }
        service.update(district, target.personId(),
                new UpdateTargetRequest(DAY, "R1", "D1", "HB", null, target.revision()));
        confirm(DAY);
        assertThatThrownBy(() -> apply(encrypted, null, DAY, DAY))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("WORKBOOK_PASSWORD_REQUIRED");
        assertThatThrownBy(() -> apply(encrypted, password.strip(), DAY, DAY))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("WORKBOOK_PASSWORD_INVALID");
        byte[] first = apply(encrypted, password, DAY, DAY);
        byte[] replay = apply(first, password, DAY, DAY);
        assertThat(FileMagic.valueOf(first)).isEqualTo(FileMagic.OLE2);
        try (var book = openFixtureEncryption(replay, password)) {
            Sheet finding = book.getSheet("찾기DB");
            Sheet teacher = book.getSheet("교사DB");
            assertThat(finding.getLastRowNum()).isEqualTo(1);
            assertThat(teacher.getLastRowNum()).isEqualTo(1);
            assertThat(cell(finding, 1, "탈락사유").getStringCellValue()).isEqualTo("상신");
            assertThat(cell(finding, 1, "탈락일").getLocalDateTimeCellValue().toLocalDate()).isEqualTo(LocalDate.parse(DAY));
            var teacherDate = cell(teacher, 1, "합B");
            assertThat(teacherDate.getCellType()).isEqualTo(CellType.NUMERIC);
            // POI's date-format heuristic does not recognize Korean literal month/day formats.
            // Verify the numeric Excel date and the intended visible format directly.
            assertThat(teacherDate.getCellStyle().getDataFormatString()).isEqualTo("m\"월\" d\"일\"");
            assertThat(teacherDate.getLocalDateTimeCellValue().toLocalDate()).isEqualTo(LocalDate.parse(DAY));
            assertThat(teacher.getRow(0).getCell(30).getCellFormula()).isEqualTo("1+1");
            assertThat(book.getSheet("SMOA 반영 확인")).isNull();
        }
        assertThat(service.context(district, DAY, "R1", "D1").targets()).filteredOn(row -> row.personId().equals(target.personId()))
                .extracting(DailyEvangelismData.Target::status).containsExactly("ACTIVE");
    }

    @Test
    void 상신은_기존_실제_탈락과_수식을_덮지_않고_검토_행을_중복_기록하지_않는다() throws Exception {
        var first = service.create(district, new NewTargetRequest(PREVIOUS, "R1", "D1", "가상 실제 탈락",
                "101", "CA", PREVIOUS, "GC", "노방"));
        var second = service.create(district, new NewTargetRequest(PREVIOUS, "R1", "D1", "가상 수식",
                "101", "CA", PREVIOUS, "GC", "노방"));
        confirm(PREVIOUS);
        byte[] base = service.export(administrator, PREVIOUS, PREVIOUS, "R1", "D1");
        byte[] existing;
        try (var book = new XSSFWorkbook(new ByteArrayInputStream(base)); var bytes = new ByteArrayOutputStream()) {
            Sheet finding = book.getSheet("찾기DB");
            cell(finding, 1, "탈락사유").setCellValue("실제 거절");
            cell(finding, 2, "탈락일").setCellFormula("TODAY()");
            book.write(bytes);
            existing = bytes.toByteArray();
        }
        for (var target : List.of(first, second)) {
            service.update(district, target.personId(),
                    new UpdateTargetRequest(DAY, "R1", "D1", "HB", null, target.revision()));
        }
        confirm(DAY);
        byte[] firstApply = apply(existing, null, DAY, DAY);
        try (var book = new XSSFWorkbook(new ByteArrayInputStream(apply(firstApply, null, DAY, DAY)))) {
            Sheet finding = book.getSheet("찾기DB");
            assertThat(cell(finding, 1, "탈락사유").getStringCellValue()).isEqualTo("실제 거절");
            assertThat(cell(finding, 2, "탈락일").getCellFormula()).isEqualTo("TODAY()");
            assertThat(book.getSheet("교사DB").getLastRowNum()).isZero();
            assertThat(book.getSheet("SMOA 반영 확인").getLastRowNum()).isEqualTo(2);
        }
    }

    @Test
    void 누적은_보고일_하루만_내려받거나_반영한다() throws Exception {
        save("2026-11-29", new ActivityInput("101", 1));
        save(DAY, new ActivityInput("101", 3));
        confirm(PREVIOUS);
        confirm(DAY);
        assertThatThrownBy(()->service.export(administrator,PREVIOUS,DAY,"R1","D1"))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("INVALID_REPORT_RANGE");
        byte[] base;
        try (var book = new XSSFWorkbook(); var bytes = new ByteArrayOutputStream()) {
            headers(book.createSheet("활동수"), "부", "구역", "반", "이름", "활동여부", "note");
            headers(book.createSheet("찾기DB"), "구역", "대상자", "인도자", "단계", "찾B", "탈락", "탈락사유");
            headers(book.createSheet("교사DB"), "인도자지역", "인도자 구역", "인도반", "대상자", "인도자", "단계",
                    "합B", "합A\r\n(육따)", "복신");
            book.write(bytes);
            base = bytes.toByteArray();
        }
        assertThatThrownBy(() -> apply(base, null, "2026-11-29", DAY))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("INVALID_REPORT_RANGE");
        try (var book = new XSSFWorkbook(new ByteArrayInputStream(apply(base, null, DAY, DAY)))) {
            assertThat(cell(book.getSheet("활동수"), 1, "활동여부").getNumericCellValue()).isEqualTo(3);
        }
    }

    @Test
    void 늦게_기록된_찾B_등록은_찾은_날만_신규이며_이후_일보와_집계는_유지한다() {
        var target=service.create(district,new NewTargetRequest(DAY,"R1","D1","가상 지연등록","101","CB",PREVIOUS,"GC","노방"));
        assertThat(onDay(target.personId(),PREVIOUS).reportGroup()).isEqualTo("NEW");
        confirm(PREVIOUS);
        assertThat(onDay(target.personId(),PREVIOUS).reportGroup()).isEqualTo("NEW");
        assertThat(onDay(target.personId(),DAY).reportGroup()).isEqualTo("KEEP");
        assertThat(service.summary(administrator,PREVIOUS,"R1","D1").day().changes())
                .filteredOn(c->c.personId().equals(target.personId())).singleElement()
                .satisfies(c->{assertThat(c.action()).isEqualTo("NEW");assertThat(c.date()).isEqualTo(LocalDate.parse(PREVIOUS));});
        assertThat(service.summary(administrator,DAY,"R1","D1").day().changes())
                .noneMatch(c->c.personId().equals(target.personId()));
    }

    @Test
    void 찾B_승인후_찾기일을_전날로_정정해도_승인일에_중복_신규로_세지_않는다() {
        var approvalDay=LocalDate.parse(DAY);var findingDay=LocalDate.parse(PREVIOUS);
        var person=new DailyEvangelismData.Person(1L,101L,"가상","가상 인도자","1B","CB",findingDay,null,null,"YEOBEAK","1",null,null);
        var event=new DailyEvangelismData.Change(approvalDay,"1","가상","NEW",null,"CB",null,null,null,approvalDay,null,null);
        var history=List.of(event);
        assertThat(DailyTargetHistory.at(person,Map.of(),history,findingDay).group()).isEqualTo("NEW");
        assertThat(DailyTargetHistory.at(person,Map.of(),history,approvalDay).group()).isEqualTo("KEEP");
        assertThat(DailyTargetHistory.at(person,Map.of(),history,approvalDay.plusDays(1)).group()).isEqualTo("KEEP");
        assertThat(event.date()).isEqualTo(approvalDay);
        assertThat(event.findDate()).isEqualTo(approvalDay);
    }

    @Test
    void 지연된_최초_등록이_같은날_단계진행과_실제_탈락을_덮어쓰지_않는다() {
        var found=LocalDate.parse(PREVIOUS);var registered=LocalDate.parse(DAY);
        var person=new DailyEvangelismData.Person(1L,101L,"가상","가상 인도자","1B","MP",found,null,null,"MANUAL","1",null,null);
        var events=List.of(new DailyEvangelismData.Change(registered,"1","가상","NEW",null,"CB",null,null,null,registered,null,null));
        var arrival=Map.of("manpikDate","20261130");
        var current=DailyTargetHistory.at(person,arrival,events,registered);
        assertThat(current.person().stageCode()).isEqualTo("MP");assertThat(current.group()).isEqualTo("NEW");
        assertThat(DailyTargetHistory.at(person,arrival,events,registered.plusDays(1)).group()).isEqualTo("KEEP");
        var dropped=new DailyEvangelismData.Person(1L,101L,"가상","가상 인도자","1B","CB",found,registered,"가상 사유","MANUAL","1",null,null);
        assertThat(DailyTargetHistory.at(dropped,Map.of(),events,registered).group()).isEqualTo("DROP");
        assertThat(DailyTargetHistory.at(dropped,Map.of(),events,registered.plusDays(1))).isNull();
    }

    @Test
    void 과거_도달일_없는_이관_단계는_관측일_이후_유지로_본다() {
        var p=new DailyEvangelismData.Person(1L,101L,"가상","인도자","1B","MP",LocalDate.parse("2026-11-25"),null,null,"EXISTING","1",null,null);
        var fields=Map.of("observedDate","20261128");
        assertThat(DailyTargetHistory.at(p,fields,List.of(),LocalDate.parse("2026-11-27")).person().stageCode()).isEqualTo("CB");
        var observed=DailyTargetHistory.at(p,fields,List.of(),LocalDate.parse("2026-11-28"));
        assertThat(observed.person().stageCode()).isEqualTo("MP");
        assertThat(observed.group()).isEqualTo("KEEP");
    }

    @Test
    void 기준일_신규_유지_탈락과_과거_단계_정정이_뒤의_상신을_보존한다() {
        var t=service.create(district,new NewTargetRequest("2026-11-27","R1","D1","가상 날짜","101","CB","2026-11-27","GC","노방"));
        String id=t.personId();
        assertThat(onDay(id,"2026-11-27").reportGroup()).isEqualTo("NEW");
        assertThat(onDay(id,"2026-11-28").reportGroup()).isEqualTo("KEEP");
        t=service.update(district,id,new UpdateTargetRequest("2026-11-29","R1","D1","MP",null,t.revision()));
        assertThat(onDay(id,"2026-11-28").stageCode()).isEqualTo("CB");
        t=service.update(district,id,new UpdateTargetRequest("2026-11-28","R1","D1","CA",null,t.revision()));
        assertThat(onDay(id,"2026-11-28").stageCode()).isEqualTo("CA");
        assertThat(onDay(id,"2026-11-29").stageCode()).isEqualTo("MP");
        t=service.update(district,id,new UpdateTargetRequest("2026-11-28","R1","D1",null,"가상 탈락",t.revision()));
        assertThat(onDay(id,"2026-11-28").reportGroup()).isEqualTo("DROP");
        assertThat(service.context(district,"2026-11-29","R1","D1").targets()).noneMatch(row->row.personId().equals(id));
        String droppedRevision=t.revision();
        assertThatThrownBy(()->service.restore(district,id,new UpdateTargetRequest("2026-11-28","R1","D1",null,null,droppedRevision)))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("DROPPED_TARGET_REQUIRES_NEW");
        assertThat(onDay(id,"2026-11-28").reportGroup()).isEqualTo("DROP");
        assertThat(service.context(district,"2026-11-29","R1","D1").targets()).noneMatch(row->row.personId().equals(id));
    }

    private DailyEvangelismData.Target onDay(String id,String date) {
        return service.context(district,date,"R1","D1").targets().stream().filter(t->t.personId().equals(id)).findFirst().orElseThrow();
    }

    @Test
    void 관리자만_각_구역_일자를_확정하고_확정한_구성원과_대상자의_재작성을_막는다() {
        var selected=new DailyEvangelismData.ConfirmRequest(DAY,"R1","D1");
        var t=service.create(district,new NewTargetRequest(DAY,"R1","D1","확정 가상","101","CB",DAY,"GC","노방"));
        save(DAY,new ActivityInput("101",1));
        assertThat(service.confirm(district,selected).confirmed()).isTrue();
        var confirmed=service.confirm(administrator,selected);
        assertThat(confirmed.confirmed()).isTrue();
        assertThat(service.confirm(administrator,selected).targets()).isEqualTo(confirmed.targets());
        assertThatThrownBy(()->save(DAY,new ActivityInput("101",4))).isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_CONFIRMED");
        assertThatThrownBy(()->service.update(district,t.personId(),new UpdateTargetRequest(DAY,"R1","D1","MP",null,t.revision())))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("REPORT_CONFIRMED");
        service.update(district,t.personId(),new UpdateTargetRequest("2026-12-01","R1","D1","MP",null,t.revision()));
        assertThat(onDay(t.personId(),DAY).stageCode()).isEqualTo("CB");
        assertThat(service.summary(administrator,DAY,"R1","D1").day().statusCounts().get(1)).isEqualTo(1);
        assertThat(service.context(administrator,DAY,"R1","D2").confirmed()).isFalse();
    }

    private byte[] apply(byte[] input, String password, String from, String to) throws Exception {
        return service.applyWorkbook(administrator, from, to, "R1", "D1", new ByteArrayInputStream(input), password);
    }

    private void confirm(String day) {
        service.confirm(administrator,new DailyEvangelismData.ConfirmRequest(day,"R1","D1"));
        service.confirm(administrator,new DailyEvangelismData.ConfirmRequest(day,"R1","D2"));
        records.setFinalized("R1",LocalDate.parse(day),true,com.smoa.audit.AuditStamp.current());
    }

    private static byte[] fixtureEncryption(XSSFWorkbook book, String password) throws Exception {
        try (var fs = new POIFSFileSystem(); var bytes = new ByteArrayOutputStream()) {
            var encryptor = new EncryptionInfo(EncryptionMode.agile).getEncryptor();
            encryptor.confirmPassword(password);
            try (var data = encryptor.getDataStream(fs)) {
                book.write(data);
            }
            fs.writeFilesystem(bytes);
            return bytes.toByteArray();
        }
    }

    private static XSSFWorkbook openFixtureEncryption(byte[] input, String password) throws Exception {
        try (var fs = new POIFSFileSystem(new ByteArrayInputStream(input))) {
            var decryptor = Decryptor.getInstance(new EncryptionInfo(fs));
            assertThat(decryptor.verifyPassword(password)).isTrue();
            try (var data = decryptor.getDataStream(fs)) {
                return new XSSFWorkbook(data);
            }
        }
    }

    private static void headers(Sheet sheet, String... labels) {
        var row = sheet.createRow(0);
        for (int i = 0; i < labels.length; i++) row.createCell(i).setCellValue(labels[i]);
    }

    private static Cell cell(Sheet sheet, int rowIndex, String label) {
        for (Cell heading : sheet.getRow(0)) {
            if (heading.getCellType() == CellType.STRING && label.equals(heading.getStringCellValue())) {
                return sheet.getRow(rowIndex).getCell(heading.getColumnIndex(), org.apache.poi.ss.usermodel.Row.MissingCellPolicy.CREATE_NULL_AS_BLANK);
            }
        }
        throw new IllegalArgumentException(label);
    }

    private DailyEvangelismData.Context save(String date, ActivityInput... activity) {
        return service.saveActivities(district, new ActivityRequest(date, "R1", "D1", List.of(activity)));
    }

    private static AccessGrant grant(DataScope scope) {
        var user = new Account("actor", "tester", "가상 계정", "pkg", "test-hash", true, 1);
        return new AccessGrant(user, "pkg", "가상 권한", true, scope.type() == com.smoa.permission.ScopeType.ALL,
                Map.of(DailyEvangelismRules.PROGRAM, new ActionPermission(true, true, true, true)), Map.of(), scope);
    }
}
