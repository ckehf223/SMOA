package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import java.util.Map;
import com.smoa.access.AccessGrant;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.imports.DailyImportMapper;
import com.smoa.imports.DailySheets;
import com.smoa.imports.DailyWorkbookController;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.organization.RegionalActivityStore;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.program.ProgramAction;
import com.smoa.records.ActivityTimeService;
import com.smoa.reference.ReferenceRepository;
import com.smoa.security.CurrentAccount;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockMultipartFile;

class DailyWorkbookImportTest {
    final LocalDate day=LocalDate.of(2026,11,29);
    final DistrictKey district=new DistrictKey("R","D");
    final ActionPermission permission=new ActionPermission(true,true,true,true);
    final AccessGrant grant=new AccessGrant(null,"","",true,false,
            Map.of("regionalActivity",permission,"activities",permission,"people",permission),Map.of(),DataScope.all());
    final DailyEvangelismService daily=mock(DailyEvangelismService.class);
    final DailyEvangelismRepository repo=mock(DailyEvangelismRepository.class);
    final DailyImportMapper mapper=mock(DailyImportMapper.class);
    final TargetEditorService editor=mock(TargetEditorService.class);
    final ActivityTimeService times=mock(ActivityTimeService.class);
    final RecordsMapper records=mock(RecordsMapper.class);
    final RegionalActivityStore rules=mock(RegionalActivityStore.class);
    final DailyWorkbookImport importer=new DailyWorkbookImport(daily,repo,mapper,editor,times,
            records,mock(LibraryContext.class),mock(ReferenceRepository.class),rules);

    @BeforeEach void setup() {
        when(daily.districts(grant)).thenReturn(visibleDistricts());
        when(rules.readRules()).thenReturn(new RegionalActivityStore.Rules(Map.of(),Map.of()));
        when(mapper.roster(anyMap())).thenReturn(List.of(member("7","D"),member("8","E")));
        when(repo.codes("JD01")).thenReturn(DailyEvangelismRules.STAGES);
    }
    private List<DailyEvangelismData.DistrictOption> visibleDistricts() {
        return List.of(new DailyEvangelismData.DistrictOption("R","D","1구역","3지역"),
                new DailyEvangelismData.DistrictOption("R","E","2구역","3지역"));
    }
    private Map<String,Object> member(String id,String district) {
        return Map.of("id",id,"name","가상활동자","region","R","district",district,"className","1반","status","AT2");
    }
    private DailySheets.Entry row(String sheet,int line,Map<String,String> fields) {
        return new DailySheets.Entry(sheet,line,"3지역","1구역",fields);
    }
    @Test void gospelImportAllowsCThenBAndIdentifiesReplaysByJournal() {
        var person=new DailyEvangelismData.Person(91,7L,"가상대상","가상활동자","1반","YD",day.minusDays(2),null,null,"MANUAL","r1","","");
        when(repo.targets(district,day)).thenReturn(List.of(person));
        var bc=row("업데이트",2,Map.of("대상자","가상대상","인도자","가상활동자","단계","복C","복신",day.minusDays(1).toString()));
        var bb=row("업데이트",3,Map.of("대상자","가상대상","인도자","가상활동자","단계","복B","복신",day.toString()));
        var data=new DailySheets.Data(day,List.of(bc,bb));
        var view=importer.preview(grant,data,"R");
        assertThat(view.errors()).isZero();
        assertThat(view.changes()).isEqualTo(2);
        when(repo.targets(district,day)).thenReturn(List.of(new DailyEvangelismData.Person(91,7L,"가상대상","가상활동자","1반","BB",person.findDate(),null,null,"MANUAL","r3","","")));
        when(repo.changes(district,day.minusDays(1),day.minusDays(1))).thenReturn(List.of(new DailyEvangelismData.Change(
                day.minusDays(1),"91",person.name(),"STAGE","YD","BC",null,person.employeeName(),"1반",person.findDate(),"","")));
        when(repo.changes(district,day,day)).thenReturn(List.of(new DailyEvangelismData.Change(
                day,"91",person.name(),"STAGE","BC","BB",null,person.employeeName(),"1반",person.findDate(),"","")));
        var replay=importer.preview(grant,data,"R");
        assertThat(replay.changes()).isZero();
        assertThat(replay.skipped()).isEqualTo(2);
    }

    @Test void legacyGospelLabelDoesNotPromoteAnExistingGospelC() {
        var person=new DailyEvangelismData.Person(91,7L,"가상대상","가상활동자","1반","BC",day.minusDays(2),null,null,"MANUAL","r1","","");
        when(repo.targets(district,day)).thenReturn(List.of(person));
        when(editor.read(grant,"people","R","D",91)).thenReturn(Map.of("bokshinDate",day.minusDays(1).toString()));
        var row=row("업데이트",2,Map.of("대상자","가상대상","인도자","가상활동자","단계","복음방","복신",day.toString()));
        var view=importer.preview(grant,new DailySheets.Data(day,List.of(row)),"R");
        assertThat(view.changes()).isZero();
        assertThat(view.warnings()).isOne();
    }

    @Test void aliasPrefersCurrentSpellingAndPreservesDistinctNamesakes() {
        when(rules.readRules()).thenReturn(new RegionalActivityStore.Rules(
            Map.of(district,Map.of("이전이름","현재이름","첫별칭","통합이름","둘별칭","통합이름")),Map.of()));
        when(mapper.roster(anyMap())).thenReturn(List.of(
            Map.of("id","1","district","D","name","이전이름"),Map.of("id","2","district","D","name","현재이름"),
            Map.of("id","3","district","D","name","현재이름"),Map.of("id","4","district","E","name","이전이름"),
            Map.of("id","5","district","D","name","첫별칭"),Map.of("id","6","district","D","name","둘별칭")));
        var roster=importer.members(grant,day,"R");
        assertThat(roster).extracting(DailyWorkbookImport.Member::id).containsExactly("5","2","3","4");
        assertThat(roster).extracting(DailyWorkbookImport.Member::name).containsExactly("통합이름","현재이름","현재이름","이전이름");
    }

    @Test void firstManpikInEitherSheetCreatesOneTargetWithSameFindingAndManpikDateAndSuffixOwner() {
        when(mapper.roster(anyMap())).thenReturn(List.of(Map.of("id","7","name","가상활동자D","district","D","className","1반","status","AT2")));
        when(editor.save(eq(grant),eq("people"),isNull(),anyMap())).thenReturn("91");
        when(repo.lockTarget(eq(district),eq(day),eq(91L))).thenReturn(new DailyEvangelismData.Person(91,7L,"가상만픽","가상활동자D","1반","MP",day,null,null,"MANUAL","rev1","",""));
        for(String sheet:List.of("찾기","업데이트")) {
            var entry=row(sheet,2,Map.of("대상자","가상만픽","인도자","가상활동자","단계","만픽","만픽",day.minusDays(1).toString()));
            var data=new DailySheets.Data(day,List.of(entry,entry));
            var preview=importer.preview(grant,data,"R");
            assertThat(preview.errors()).isZero();assertThat(preview.warnings()).isZero();assertThat(preview.changes()).isOne();
            assertThat(preview.skipped()).isOne();
            assertThat(preview.rows().getFirst().action()).isEqualTo("신규 만픽");
            importer.apply(grant,data,"R",preview.version());
        }
        verify(editor,times(2)).save(eq(grant),eq("people"),isNull(),argThat(fields->fields.get("stageCode").equals("MP")
                && fields.get("findDate").equals(day.minusDays(1).toString())&&fields.get("manpikDate").equals(day.minusDays(1).toString())&&fields.get("employeeId").equals("7")));
    }

    @Test void existingFindingAndManpikOnSameDayPromotesAndSameFileReplayIsSkipped() {
        var person=new DailyEvangelismData.Person(91,7L,"가상같은날","가상활동자","1반","CB",day,null,null,"MANUAL","rev1","","");
        when(repo.targets(district,day)).thenReturn(List.of(person));
        var entry=row("찾기",2,Map.of("대상자","가상같은날","인도자","가상활동자","단계","찾B","찾B",day.toString(),"만픽",day.toString()));
        var view=importer.preview(grant,new DailySheets.Data(day,List.of(entry,entry)),"R");
        assertThat(view.errors()).isZero();assertThat(view.warnings()).isZero();assertThat(view.changes()).isOne();assertThat(view.skipped()).isOne();
        assertThat(view.rows().getFirst().action()).isEqualTo("단계 향상");
    }
    @Test void statusUsesCanonicalCodeAndRejectsAChangedOrConfirmedPreview() {
        var data=new DailySheets.Data(day,List.of(row("활동자",2,Map.of("이름","가상활동자","활동여부","1"))));
        var preview=importer.preview(grant,data,"R");
        assertThat(preview.changes()).isOne();
        importer.apply(grant,data,"R",preview.version());
        verify(mapper).saveStatus(argThat(m->"AT1".equals(m.get("status")) && "7".equals(m.get("id"))));
        verify(daily).requireEditable(grant,district,day);
        when(repo.readConfirmation(district,day)).thenReturn(true);
        assertThat(importer.preview(grant,data,"R").errors()).isOne();
        assertThatThrownBy(()->importer.apply(grant,data,"R",preview.version())).isInstanceOf(ApiException.class);
        verify(mapper,times(1)).saveStatus(anyMap());
    }
    @Test void finalizedPreviewBlocksDistrictWritersButAdminCanApplyAndRefreshTheConfirmedDay() {
        var data=new DailySheets.Data(day,List.of(row("활동자",2,Map.of("이름","가상활동자","활동여부","1"))));
        when(repo.isFinalized("R",day)).thenReturn(true);
        assertThat(importer.preview(grant,data,"R").errors()).isOne();
        var admin=new AccessGrant(null,"","",true,true,grant.permissions(),Map.of(),DataScope.all());
        var visible=daily.districts(grant);
        when(daily.districts(admin)).thenReturn(visible);
        when(repo.readConfirmation(district,day)).thenReturn(true);
        var preview=importer.preview(admin,data,"R");
        assertThat(preview.errors()).isZero();assertThat(preview.changes()).isOne();
        importer.apply(admin,data,"R",preview.version());
        verify(daily).requireEditable(admin,district,day);
        verify(daily).refreshConfirmed(admin,district,day);
        verify(mapper).saveStatus(anyMap());
    }
    private DailySheets.Entry timeRow(LocalDate date) {
        return row(DailySheets.TIMES,2,Map.of("활동자","가상활동자","날짜",date.toString(),"활동장소","가상장소",
                "시작시간","09:00","종료시간","10:30","회차ID","test-session"));
    }

    @Test void convertedActivityCanBeAppliedBeforeLatestConfirmationWithoutTouchingTheReport() {
        var latest=day.plusDays(1);
        doAnswer(inv -> {
            DailyEvangelismService.requireCurrentReport(inv.getArgument(2,LocalDate.class),latest);
            return null;
        }).when(daily).requireEditable(any(),any(),any());
        var controller=new DailyWorkbookController(importer);
        var session=new MockHttpSession();
        var data=new DailySheets.Data(day,List.of(timeRow(day)));
        try(var account=mockStatic(CurrentAccount.class)) {
            account.when(CurrentAccount::require).thenReturn(grant);
            var preview=controller.previewText(session,new DailyWorkbookController.Export("R",data,true));
            assertThat(preview.token()).isNotEmpty();
            var confirmation=new DailyWorkbookController.Confirmation(preview.token());
            assertThat(controller.apply(session,confirmation).changes()).isOne();
            assertThat(controller.apply(session,confirmation).changes()).isOne();
        }
        verify(times).create(eq(grant),argThat(fields->day.toString().equals(fields.get("date"))
                && "7".equals(fields.get("workerId")) && "test-session".equals(fields.get("sessionKey"))));
        verify(daily,never()).requireEditable(any(),any(),any());
        verify(daily,never()).refreshConfirmed(any(),any(),any());
        verify(mapper,never()).saveStatus(anyMap());
        verifyNoInteractions(editor);
    }

    @Test void confirmedExcelActivityUsesTheActualDayAndSkipsAlreadySavedSegments() throws Exception {
        var earlier=day.minusDays(2);
        when(repo.readConfirmation(district,day)).thenReturn(true);
        when(repo.isFinalized("R",earlier)).thenReturn(true);
        var data=new DailySheets.Data(day,List.of(timeRow(earlier)));
        var file=new MockMultipartFile("file","활동기록.xlsx","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                DailySheets.write(data,true));
        var controller=new DailyWorkbookController(importer);
        var session=new MockHttpSession();
        try(var account=mockStatic(CurrentAccount.class)) {
            account.when(CurrentAccount::require).thenReturn(grant);
            var preview=controller.preview(session,file,day,"R","1구역",Set.of(DailySheets.TIMES));
            assertThat(preview.result().errors()).isZero();
            assertThat(controller.apply(session,new DailyWorkbookController.Confirmation(preview.token())).changes()).isOne();
            when(mapper.times(anyMap())).thenReturn(List.of(Map.of("worker","7","startTime","0900","endTime","1030",
                    "place","가상장소","sessionKey","test-session")));
            var replay=controller.preview(session,file,day,"R","1구역",Set.of(DailySheets.TIMES));
            assertThat(replay.result().skipped()).isOne();
            assertThat(replay.token()).isEmpty();
        }
        verify(times).create(eq(grant),argThat(fields->earlier.toString().equals(fields.get("date"))));
        verify(daily,never()).refreshConfirmed(any(),any(),any());
        verify(mapper,never()).saveStatus(anyMap());
    }

    @Test void timeRowsCannotUnlockAttendanceInAMixedImport() {
        var data=new DailySheets.Data(day,List.of(timeRow(day),row(DailySheets.ACTIVITY,3,Map.of("이름","가상활동자","활동여부","1"))));
        when(repo.readConfirmation(district,day)).thenReturn(true);
        var preview=importer.preview(grant,data,"R");
        assertThat(preview.errors()).isOne();
        assertThat(preview.rows()).extracting(DailyWorkbookImport.Result::action).containsExactly("활동시간","입력 오류");
        assertThatThrownBy(()->importer.apply(grant,data,"R",preview.version())).isInstanceOf(ApiException.class);
        verifyNoInteractions(times);
        verify(mapper,never()).saveStatus(anyMap());
    }

    @Test void qualifiedActivitySelectsTheCorrectDistrictAndRejectsAnotherDefault() {
        Map<String,String> fields=Map.of("활동자","가상활동자 · 3지역 / 2구역 / 1반","날짜",day.toString(),"활동장소","가상장소","활동메모","주관자");
        var valid=new DailySheets.Data(day,List.of(new DailySheets.Entry("활동기록",2,"","",fields)));
        var preview=importer.preview(grant,valid,"R");
        assertThat(preview.errors()).isZero();
        importer.apply(grant,valid,"R",preview.version());
        verify(times).create(eq(grant),argThat(m->"8".equals(m.get("workerId")) && "E".equals(m.get("districtCode")) && m.get("startTime").isEmpty()));
        assertThat(importer.preview(grant,new DailySheets.Data(day,List.of(row("활동기록",2,fields))),"R").errors()).isOne();
        var ambiguous=new DailySheets.Data(day,List.of(new DailySheets.Entry("활동기록",2,"","",Map.of("활동자","가상활동자","활동장소","가상장소"))));
        assertThat(importer.preview(grant,ambiguous,"R").errors()).isOne();
    }
    @Test void newFindingCanAdvanceAndDropInSameWorkbookUsingLatestRevision() {
        var data=new DailySheets.Data(day,List.of(row("찾기",2,Map.of("대상자","가상대상","인도자","가상활동자","찾B",day.toString(),"단계","찾B")),
                row("업데이트",2,Map.of("대상자","가상대상","인도자","가상활동자","만픽",day.toString(),"단계","만픽")),
                row("업데이트",3,Map.of("대상자","가상대상","인도자","가상활동자","탈락",day.toString(),"단계","만픽","탈락사유","종료"))));
        when(editor.save(eq(grant),eq("people"),isNull(),anyMap())).thenReturn("41");
        var initial=new DailyEvangelismData.Person(41,7L,"가상대상","가상활동자","1B","CB",day,null,null,"MANUAL","rev0","","");
        when(repo.lockTarget(district,day,41)).thenReturn(initial);
        when(daily.changeTarget(eq(grant),eq(district),eq(day),eq(41L),any())).thenAnswer(call->{
            DailyEvangelismData.UpdateTargetRequest req=call.getArgument(4);
            return new DailyEvangelismData.Target("41","가상대상","MP","만픽","","","MANUAL",day,
                    req.dropReason()==null?"rev1":"rev2","가상활동자","");
        });
        var preview=importer.preview(grant,data,"R");
        assertThat(preview.errors()).isZero();
        assertThat(preview.changes()).isEqualTo(3);
        importer.apply(grant,data,"R",preview.version());
        verify(daily).changeTarget(eq(grant),eq(district),eq(day),eq(41L),argThat(r->"MP".equals(r.stageCode()) && "rev0".equals(r.revision())));
        verify(daily).changeTarget(eq(grant),eq(district),eq(day),eq(41L),argThat(r->"종료".equals(r.dropReason()) && "rev1".equals(r.revision())));
    }
    @Test void conflictingFindingDateOrContactNeverFallsBackToName() {
        var existing=new DailyEvangelismData.Person(41,7L,"가상대상","가상활동자","1B","CB",day.minusDays(5),null,null,"MANUAL","rev","","");
        when(repo.targets(district,day)).thenReturn(List.of(existing));
        var mismatch=row("업데이트",2,Map.of("대상자","가상대상","인도자","가상활동자","단계","찾B","탈락",day.toString(),"찾B",day.minusDays(3).toString()));
        assertThat(importer.preview(grant,new DailySheets.Data(day,List.of(mismatch)),"R").errors()).isOne();
        when(editor.read(grant,"people","R","D",41)).thenReturn(Map.of("phone","010-0000-1111"));
        var wrongPhone=row("업데이트",2,Map.of("대상자","가상대상","인도자","가상활동자","단계","찾B","탈락",day.toString(),"연락처","010-0000-2222"));
        assertThat(importer.preview(grant,new DailySheets.Data(day,List.of(wrongPhone)),"R").errors()).isOne();
        verify(daily,never()).changeTarget(any(),any(),any(),anyLong(),any());
    }

    @Test void onlyRequestedScopedPeopleSupplyConversionDetails() {
        var candidate=new DailyEvangelismData.Person(41,7L,"가상대상","가상활동자","1반","CB",day,null,null,"MANUAL","rev","","");
        var other=new DailyEvangelismData.Person(51,7L,"다른대상","가상활동자","1반","CB",day,null,null,"MANUAL","rev","","");
        when(repo.targets(district,day)).thenReturn(List.of(candidate,other));
        when(mapper.conversionDetails(anyMap())).thenReturn(List.of(Map.of("id",41L,"tool","설문","foundTime","1430","phoneLast4","1234")));
        var context=importer.conversionContext(grant,day,"R",List.of("D"),Set.of("가상대상"));
        var people=(List<?>)context.get("people");
        assertThat(people).hasSize(1);
        var person=(Map<?,?>)people.getFirst();
        assertThat(person.get("name")).isEqualTo("가상대상");
        assertThat(person.get("tool")).isEqualTo("설문");
        assertThat(person.get("time")).isEqualTo("14:30");
        assertThat(person.get("phone")).isEqualTo("끝 네 자리 1234");
        verify(mapper).conversionDetails(argThat(q->Set.of(41L).equals(q.get("ids"))));
        verify(repo,never()).targets(new DistrictKey("R","E"),day);
        assertThatThrownBy(()->importer.conversionContext(grant,day,"R",List.of("X"),Set.of("가상대상"))).isInstanceOf(ApiException.class);
    }

    @Test void dailyImportCannotBorrowAnotherScreensWriteDistrictsForAnyRowType() {
        var other=new DistrictKey("R","E");
        var actions=Map.of(ProgramAction.READ,DataScope.all(),ProgramAction.WRITE,DataScope.org(List.of(other)));
        var combined=new AccessGrant(null,"","",true,false,Map.of("daily",permission,"people",permission,
                "dailyEvangelism",permission,"regionalActivity",permission,"activities",permission),Map.of(),DataScope.all(),
                Map.of("daily",Map.of(ProgramAction.WRITE,DataScope.all()),"people",actions,"dailyEvangelism",actions,
                        "regionalActivity",actions,"activities",actions));
        when(daily.districts(combined)).thenReturn(visibleDistricts());
        for(var entry:List.of(row("활동자",2,Map.of("이름","가상활동자","활동여부","1")),
                row("활동기록",2,Map.of("활동자","가상활동자","날짜",day.toString(),"활동장소","가상장소")),
                row("찾기",2,Map.of("대상자","가상범위","인도자","가상활동자","찾B",day.toString())))) {
            assertThatThrownBy(()->importer.preview(combined,new DailySheets.Data(day,List.of(entry)),"R"))
                    .isInstanceOf(ApiException.class).extracting("code").isIn("OUT_OF_SCOPE","IMPORT_PERMISSION");
        }
        verify(mapper,never()).saveStatus(anyMap());verify(times,never()).create(any(),anyMap());verify(editor,never()).save(any(),any(),any(),anyMap());
    }

    @Test void targetImportUsesThePermittedDailyEditorWhenPeopleWriteHasAnotherDistrict() {
        var combined=new AccessGrant(null,"","",true,false,Map.of("daily",permission,"people",permission,"dailyEvangelism",permission),
                Map.of(),DataScope.all(),Map.of("daily",Map.of(ProgramAction.WRITE,DataScope.all()),
                        "people",Map.of(ProgramAction.WRITE,DataScope.org(List.of(new DistrictKey("R","E")))),
                        "dailyEvangelism",Map.of(ProgramAction.WRITE,DataScope.org(List.of(district)))));
        when(daily.districts(combined)).thenReturn(visibleDistricts());
        when(editor.save(any(),eq("dailyEvangelism"),isNull(),anyMap())).thenReturn("91");
        when(repo.lockTarget(district,day,91L)).thenReturn(new DailyEvangelismData.Person(91,7L,"가상범위","가상활동자","1반","CB",day,null,null,"MANUAL","rev1","",""));
        var data=new DailySheets.Data(day,List.of(row("찾기",2,Map.of("대상자","가상범위","인도자","가상활동자","찾B",day.toString()))));
        var preview=importer.preview(combined,data,"R");assertThat(preview.changes()).isOne();
        importer.apply(combined,data,"R",preview.version());
        verify(editor).save(argThat(g->g.scope().equals(DataScope.org(List.of(district)))),eq("dailyEvangelism"),isNull(),anyMap());
        verify(editor,never()).save(any(),eq("people"),any(),anyMap());
    }

    @Test void dailyConversionReadCannotExpandAnotherScreensTargetReadScope() {
        var combined=new AccessGrant(null,"","",true,false,Map.of("daily",permission,"people",permission),Map.of(),DataScope.all(),
                Map.of("daily",Map.of(ProgramAction.READ,DataScope.all()),"people",Map.of(ProgramAction.READ,DataScope.org(List.of(district)))));
        when(daily.districts(combined)).thenReturn(visibleDistricts());
        var context=importer.conversionContext(combined,day,"R",List.of("E"),Set.of("가상대상"));
        assertThat((List<?>)context.get("people")).isEmpty();
        verify(repo,never()).targets(new DistrictKey("R","E"),day);
    }

    @Test void defaultInactivityOnlyFillsMissingDaysAndReviewRowsDoNotBlockValidRows() {
        var existing=new java.util.HashMap<>(member("7","D"));
        var missing=new java.util.HashMap<>(member("8","E"));
        missing.remove("status");
        when(mapper.roster(anyMap())).thenReturn(List.of(existing,missing));
        var data=new DailySheets.Data(day,List.of(
                row("활동자",2,Map.of("이름","가상활동자","활동여부","4")),
                new DailySheets.Entry("활동자",3,"3지역","2구역",Map.of("이름","가상활동자","활동여부","4")),
                row("업데이트",2,Map.of("대상자","미연결","인도자","가상활동자","단계","만픽","탈락",day.toString(),"탈락사유","일정 변경"))),
                List.of(),Set.of());
        var preview=importer.preview(grant,data,"R");
        assertThat(preview.errors()).isZero();
        assertThat(preview.warnings()).isOne();
        assertThat(preview.skipped()).isOne();
        assertThat(preview.changes()).isOne();
        importer.apply(grant,data,"R",preview.version());
        verify(mapper).saveStatus(argThat(m->"8".equals(m.get("id")) && "AT4".equals(m.get("status"))));
        verify(mapper,times(1)).saveStatus(anyMap());
    }
}
