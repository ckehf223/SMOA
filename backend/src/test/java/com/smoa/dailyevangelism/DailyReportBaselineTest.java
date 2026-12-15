package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.audit.AuditStamp;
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

class DailyReportBaselineTest {
    static final String DAY="2026-12-14", NEXT="2026-12-15";
    static final DistrictKey KEY=new DistrictKey("R1","D1");
    final MemoryDailyEvangelismRepository repo=new MemoryDailyEvangelismRepository();
    final AccessGrant writer=grant(true,false),reader=grant(false,false),admin=grant(true,true);
    final TargetEditorService editor;
    final ContactVault vault;
    final DailyEvangelismService daily;
    final DailyReportDraftService drafts;
    DailyReportBaselineTest() {
        var reference=new MemoryReferenceRepository();
        var environment=new MockEnvironment();environment.setActiveProfiles("local-memory");
        vault=new ContactVault(new SmoaProperties(null,null,null,null,new SmoaProperties.Contact("")),environment);
        daily=new DailyEvangelismService(repo,reference,new ScopeEnforcer(reference),vault);
        editor=new TargetEditorService(daily,repo,vault);drafts=new DailyReportDraftService(daily,repo,editor,vault);
    }
    long existing() {
        var values=new HashMap<>(Map.of("date","2026-12-10","regionCode","R1","districtCode","D1","name","가상 기준 대상자",
                "employeeId","101","stageCode","CB","findDate","2026-12-10","place","가상 원래 장소","phone","010-0000-0123"));
        return Long.parseLong(editor.save(writer,"people",null,values));
    }
    DailyEvangelismData.Target target(String day,long id) {
        return drafts.context(writer,day,"R1","D1").targets().stream().filter(t->t.personId().equals(""+id)).findFirst().orElseThrow();
    }
    Map<String,String> form(String day,long id) {
        var result=new HashMap<String,String>();
        drafts.readForm(writer,day,"R1","D1",id).forEach((k,v)->result.put(k,v==null?"":v.toString()));
        StageRollback.DATES.keySet().forEach(field->{if(!result.getOrDefault(field,"").isEmpty() && !day.equals(result.get(field)))result.remove(field);});
        result.put("date",day);result.put("regionCode","R1");result.put("districtCode","D1");return result;
    }
    DailyEvangelismData.Target stage(String day,long id,String stage) {
        return drafts.change(writer,""+id,new UpdateTargetRequest(day,"R1","D1",stage,null,target(day,id).revision()),false);
    }
    DailyEvangelismData.Context context(String day) { return drafts.context(writer,day,"R1","D1"); }
    void confirm(String day) { drafts.confirm(writer,new ConfirmRequest(day,"R1","D1")); }
    void reopen(String day) { new DailyFinalizationService(repo,daily,drafts).cancelDistrict(writer,new ConfirmRequest(day,"R1","D1")); }

    @Test void identicalBusinessValuesDoNotCreateAnEditOrChangedBadge() {
        long id=existing();String revision=target(DAY,id).revision();
        drafts.saveForm(writer,id,form(DAY,id));
        assertThat(context(DAY).changedTargets()).isEmpty();assertThat(context(DAY).pendingChanges()).isEmpty();
        assertThat(repo.draft(KEY,LocalDate.parse(DAY))).isEmpty();assertThat(target(DAY,id).revision()).isEqualTo(revision);
        confirm(DAY);assertThat(daily.summary(admin,DAY,"R1","D1").day().changes()).isEmpty();
    }
    @Test void returningAnUnconfirmedStageToItsOriginalStateRemovesTheNetEdit() {
        long id=existing();stage(DAY,id,"MP");var original=repo.baselines(KEY,LocalDate.parse(DAY));
        assertThat(context(DAY).changedTargets()).containsExactly(""+id);
        var restored=stage(DAY,id,"CB");
        assertThat(context(DAY).changedTargets()).isEmpty();assertThat(context(DAY).pendingChanges()).isEmpty();
        assertThat(restored.revision()).isEqualTo(target(DAY,id).revision());
        assertThat(repo.baselines(KEY,LocalDate.parse(DAY))).isEqualTo(original);
        confirm(DAY);assertThat(repo.changes(KEY,LocalDate.parse(DAY),LocalDate.parse(DAY))).isEmpty();
    }
    @Test void confirmationAndCancellationNeverRebaseTheOriginalAndRestoringStillAppliesToMaster() {
        long id=existing();stage(DAY,id,"MP");var original=repo.baselines(KEY,LocalDate.parse(DAY));confirm(DAY);
        assertThat(context(DAY).pendingChanges()).isEmpty();assertThat(context(DAY).changedTargets()).containsExactly(""+id);
        reopen(DAY);assertThat(context(DAY).changedTargets()).containsExactly(""+id);
        stage(DAY,id,"CB");assertThat(context(DAY).changedTargets()).isEmpty();
        assertThat(context(DAY).pendingChanges()).containsExactly(""+id);
        assertThat(editor.read(writer,"people","R1","D1",id)).containsEntry("stageCode","MP");
        confirm(DAY);assertThat(editor.read(writer,"people","R1","D1",id)).containsEntry("stageCode","CB").containsEntry("manpikDate","");
        assertThat(context(DAY).changedTargets()).isEmpty();assertOriginalFingerprints(original,repo.baselines(KEY,LocalDate.parse(DAY)));
        reopen(DAY);assertThat(context(DAY).changedTargets()).isEmpty();
    }
    @Test void formDetailsRestoreAgainstTheFirstFormEvenAfterConfirmation() {
        long id=existing();var original=form(DAY,id);var changed=new HashMap<>(original);changed.put("place","가상 새 장소");
        drafts.saveForm(writer,id,changed);assertThat(context(DAY).changedTargets()).containsExactly(""+id);confirm(DAY);reopen(DAY);
        var restore=form(DAY,id);restore.put("place",original.get("place"));drafts.saveForm(writer,id,restore);
        assertThat(context(DAY).changedTargets()).isEmpty();assertThat(context(DAY).pendingChanges()).containsExactly(""+id);
        confirm(DAY);assertThat(editor.read(writer,"people","R1","D1",id)).containsEntry("place",original.get("place"));
        assertThat(context(DAY).changedTargets()).isEmpty();
    }
    @Test void normalizedPhonesAndRevisionChangesDoNotCreateFalseChangesOrLeakIntoBaselines() {
        long id=existing();var same=form(DAY,id);same.put("phone","01000000123");drafts.saveForm(writer,id,same);
        var baseline=repo.baselines(KEY,LocalDate.parse(DAY));
        assertThat(context(DAY).changedTargets()).isEmpty();assertThat(context(DAY).pendingChanges()).isEmpty();
        var direct=form(DAY,id);editor.save(writer,"people",id,direct);
        assertThat(context(DAY).changedTargets()).isEmpty();assertThat(repo.baselines(KEY,LocalDate.parse(DAY))).isEqualTo(baseline);
        assertThat(baseline.toString()).doesNotContain("가상 기준","01000000123","010-0000-0123","phoneEnc","가상 원래 장소");
    }
    @Test void readOnlyReportAccessCanSeeChangedBadgesWithoutEditorWritePermission() {
        long id=existing();stage(DAY,id,"MP");
        var read=drafts.context(reader,DAY,"R1","D1");assertThat(read.changedTargets()).containsExactly(""+id);
        assertThat(read.writable()).isFalse();assertThat(read.toString()).doesNotContain("01000000123","010-0000-0123");
    }
    @Test void newTemporaryIdsRemapTheirAbsentOriginalThroughConfirmationAndReopen() {
        var fields=new HashMap<>(Map.of("date",DAY,"regionCode","R1","districtCode","D1","name","가상 신규 기준",
                "employeeId","101","stageCode","CB","findDate",DAY));
        long temporary=Long.parseLong(drafts.saveForm(writer,null,fields));
        assertThat(context(DAY).changedTargets()).contains(""+temporary);confirm(DAY);
        long id=context(DAY).targets().stream().filter(t->t.name().equals("가상 신규 기준")).mapToLong(t->Long.parseLong(t.personId())).findFirst().orElseThrow();
        assertThat(id).isPositive();assertThat(repo.baselines(KEY,LocalDate.parse(DAY))).containsKey(""+id).doesNotContainKey(""+temporary);
        assertThat(context(DAY).changedTargets()).contains(""+id).doesNotContain(""+temporary);reopen(DAY);
        assertThat(context(DAY).changedTargets()).contains(""+id);
    }
    @Test void legacyDraftsUseMasterAsTheirOriginalBeforeFirstConfirmation() {
        long id=existing();var before=target(DAY,id);
        var next=new DailyEvangelismData.Target(""+id,before.name(),"MP","만픽",before.status(),before.dropReason(),before.source(),
                before.findDate(),"legacy-revision",before.introducer(),"NEW",before.teacher());
        repo.saveDraft(KEY,LocalDate.parse(DAY),List.of(new DailyEvangelismData.DraftEdit(id,DailyEvangelismData.DraftAction.STAGE,
                Map.of("stageCode","MP","dropReason",""),before.revision(),next)),AuditStamp.system());
        assertThat(context(DAY).changedTargets()).containsExactly(""+id);assertThat(repo.baselines(KEY,LocalDate.parse(DAY))).isEmpty();
        confirm(DAY);var original=repo.baselines(KEY,LocalDate.parse(DAY));assertThat(original).containsKey(""+id);
        reopen(DAY);stage(DAY,id,"CB");assertThat(context(DAY).changedTargets()).isEmpty();
        assertOriginalFingerprints(original,repo.baselines(KEY,LocalDate.parse(DAY)));
    }
    @Test void eachKoreanBusinessDayAndDistrictHasItsOwnImmutableComparison() {
        long id=existing();stage(DAY,id,"MP");var previous=repo.baselines(KEY,LocalDate.parse(DAY));confirm(DAY);
        drafts.saveForm(writer,id,form(NEXT,id));
        assertThat(context(NEXT).changedTargets()).isEmpty();assertThat(context(NEXT).pendingChanges()).isEmpty();
        assertThat(repo.baselines(KEY,LocalDate.parse(NEXT))).containsKey(""+id).isNotEqualTo(previous);
        assertOriginalFingerprints(previous,repo.baselines(KEY,LocalDate.parse(DAY)));
        assertThat(repo.baselines(new DistrictKey("R1","D2"),LocalDate.parse(DAY))).isEmpty();
        reopen(DAY);assertThat(context(DAY).changedTargets()).containsExactly(""+id);
    }
    @Test void aPendingDropCannotBeReturnedButItsUnsubmittedDraftCanBeDiscarded() {
        long id=existing();var dropped=drafts.change(writer,""+id,new UpdateTargetRequest(DAY,"R1","D1",null,"가상 사유",target(DAY,id).revision()),false);
        assertThat(context(DAY).changedTargets()).containsExactly(""+id);
        assertThatThrownBy(()->drafts.change(writer,""+id,new UpdateTargetRequest(DAY,"R1","D1",null,null,dropped.revision()),true))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("DROPPED_TARGET_REQUIRES_NEW");
        assertThat(context(DAY).changedTargets()).containsExactly(""+id);
        assertThat(context(DAY).pendingChanges()).containsExactly(""+id);
        drafts.discard(writer,""+id,new ConfirmRequest(DAY,"R1","D1"));
        assertThat(context(DAY).changedTargets()).isEmpty();assertThat(context(DAY).pendingChanges()).isEmpty();
        confirm(DAY);assertThat(repo.changes(KEY,LocalDate.parse(DAY),LocalDate.parse(DAY))).isEmpty();
    }
    @Test void laterDayInformationChangesAndRestoresCannotAlterPastConfirmedBadges() {
        long unchanged=existing(),changed=existing();
        drafts.saveForm(writer,unchanged,form(DAY,unchanged));
        var changedForm=form(DAY,changed);changedForm.put("place","가상 변경 장소");drafts.saveForm(writer,changed,changedForm);
        confirm(DAY);var originals=repo.baselines(KEY,LocalDate.parse(DAY));
        assertThat(context(DAY).changedTargets()).containsExactly(""+changed);
        var nextFirst=form(NEXT,unchanged);nextFirst.put("place","가상 다음날 장소");drafts.saveForm(writer,unchanged,nextFirst);
        var nextSecond=form(NEXT,changed);nextSecond.put("place","가상 원래 장소");drafts.saveForm(writer,changed,nextSecond);confirm(NEXT);
        assertThatThrownBy(()->confirm(DAY)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_BEFORE_LATEST_CONFIRMATION");
        assertThat(context(DAY).changedTargets()).containsExactly(""+changed);
        assertThat(drafts.context(reader,DAY,"R1","D1").changedTargets()).containsExactly(""+changed);
        assertOriginalFingerprints(originals,repo.baselines(KEY,LocalDate.parse(DAY)));
        assertThatThrownBy(()->reopen(DAY)).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("REPORT_BEFORE_LATEST_CONFIRMATION");
        assertThat(context(DAY).changedTargets()).containsExactly(""+changed);
    }
    @Test void baselineJsonRoundTripsConfirmedMetadataAndAcceptsOlderTwoFieldValues() throws Exception {
        var mapper=new com.fasterxml.jackson.databind.ObjectMapper();
        var type=new com.fasterxml.jackson.core.type.TypeReference<Map<String,DailyEvangelismData.DraftBaseline>>() {};
        var original=Map.of("5",new DailyEvangelismData.DraftBaseline(true,"v1:original","v1:confirmed"));
        assertThat(mapper.readValue(mapper.writeValueAsString(original),type)).isEqualTo(original);
        var legacy=mapper.readValue("{\"5\":{\"existed\":true,\"fingerprint\":\"v1:original\"}}",type);
        assertThat(legacy.get("5").fingerprint()).isEqualTo("v1:original");
        assertThat(legacy.get("5").confirmedFingerprint()).isNull();
    }
    @Test void recreatingServicesKeepsTheStoredOriginalAcrossConfirmationCancellationAndRestoration() {
        long id=existing();stage(DAY,id,"MP");confirm(DAY);reopen(DAY);
        var original=repo.baselines(KEY,LocalDate.parse(DAY));
        var reference=new MemoryReferenceRepository();
        var restartedDaily=new DailyEvangelismService(repo,reference,new ScopeEnforcer(reference),vault);
        var restartedEditor=new TargetEditorService(restartedDaily,repo,vault);
        var restarted=new DailyReportDraftService(restartedDaily,repo,restartedEditor,vault);
        var current=restarted.context(writer,DAY,"R1","D1");assertThat(current.changedTargets()).containsExactly(""+id);
        String revision=current.targets().stream().filter(t->t.personId().equals(""+id)).findFirst().orElseThrow().revision();
        restarted.change(writer,""+id,new UpdateTargetRequest(DAY,"R1","D1","CB",null,revision),false);
        assertThat(restarted.context(writer,DAY,"R1","D1").changedTargets()).isEmpty();
        assertThat(restarted.context(writer,DAY,"R1","D1").pendingChanges()).containsExactly(""+id);
        restarted.confirm(writer,new ConfirmRequest(DAY,"R1","D1"));
        assertThat(restartedEditor.read(writer,"people","R1","D1",id)).containsEntry("stageCode","CB");
        assertOriginalFingerprints(original,repo.baselines(KEY,LocalDate.parse(DAY)));
    }
    private static void assertOriginalFingerprints(Map<String,DailyEvangelismData.DraftBaseline> expected,Map<String,DailyEvangelismData.DraftBaseline> actual) {
        assertThat(actual.keySet()).isEqualTo(expected.keySet());
        expected.forEach((id,b)->{assertThat(actual.get(id).existed()).isEqualTo(b.existed());assertThat(actual.get(id).fingerprint()).isEqualTo(b.fingerprint());});
    }
    private static AccessGrant grant(boolean write,boolean admin) {
        var account=new Account("baseline-actor","baseline-user","가상 작성자","pkg","hash",true,1);
        var permissions=new ActionPermission(true,true,write,write);
        return new AccessGrant(account,"pkg","테스트",true,admin,Map.of("people",permissions,"dailyEvangelism",permissions),Map.of(),DataScope.org(List.of(KEY)));
    }
}
