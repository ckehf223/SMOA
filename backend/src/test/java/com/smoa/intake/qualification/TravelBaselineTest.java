package com.smoa.intake.qualification;

import static org.assertj.core.api.Assertions.assertThat;
import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.Test;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.intake.qualification.QualificationRules.*;

class TravelBaselineTest {
    static final LocalDate DAY=LocalDate.of(2026,12,7);
    static List<TravelProfile> profiles() throws Exception {
        var json=new ObjectMapper().findAndRegisterModules();
        try(var in=TravelBaselineTest.class.getResourceAsStream("/data/gangdong-travel-baseline-20261207.json")) {
            var tree=json.readTree(in);return Arrays.asList(json.treeToValue(tree.get("profiles"),TravelProfile[].class));
        }
    }
    static QualificationRules rules() throws Exception {return QualificationEngineTest.rules(profiles());}
    static Facts facts(String residence,Map<String,Boolean> slots) {return new Facts("2000","학생","경영학","",residence,slots,null);}
    static Result evaluate(String place,Map<String,Boolean> slots) throws Exception {return QualificationEngine.evaluate(rules(),facts(place,slots),DAY);}
    @Test void fullCatalogueHasUniqueIdsAndSixExplicitWeekdaySessionsWithTraceableEstimates() throws Exception {
        var p=profiles();assertThat(p).hasSize(835);assertThat(p.stream().map(TravelProfile::id).distinct().count()).isEqualTo(835);
        assertThat(p).allSatisfy(t->{assertThat(t.estimated()).isTrue();assertThat(t.sourceUrl()).startsWith("https://data.seoul.go.kr/");assertThat(t.samples()).extracting(TravelSample::slot).containsExactlyElementsOf(QualificationRules.SLOTS);assertThat(t.basis().upperMinutes()).isGreaterThanOrEqualTo(t.basis().lowerMinutes());assertThat(t.basis().path()).isNotBlank();});
    }
    @Test void nearStationsCanPassOfflineWithMixedSessions() throws Exception {
        for(String place:List.of("천호역 근처","군자역","오금역","잠실역"))assertThat(evaluate(place,QualificationEngineTest.mixed()).decision()).as(place).isEqualTo("O");
    }
    @Test void dongIsAutomaticallyLinkedAndBorderlineEveningStaysInReview() throws Exception {
        var morning=Map.of("MON_AM",true,"WED_AM",true,"FRI_AM",true);
        assertThat(evaluate("서울 송파구 오금동",morning).decision()).isEqualTo("O");
        var mixed=evaluate("오금동",QualificationEngineTest.mixed());assertThat(mixed.decision()).isEqualTo("REVIEW");
        assertThat(mixed.checks()).anySatisfy(c->{assertThat(c.code()).isEqualTo("WED");assertThat(c.detail()).contains("기준 예상 46분","다른 교통편 확인 필요");});
    }
    @Test void slowerRailEstimateNeverRulesOutAnUnmodelledBusOrExpressService() throws Exception {
        for(String place:List.of("강남역","광화문역","하남검단산역"))assertThat(evaluate(place,QualificationEngineTest.mixed()).decision()).isEqualTo("REVIEW");
    }
    @Test void cityOnlyAmbiguousStationsAndExplicitLongAccessAreNotGuessed() throws Exception {
        for(String place:List.of("서울","송파구","양평역","부산 오금동","부산 군자역","고양시 오금동","고양 오금동","잠실역에서 버스 30분"))
            assertThat(evaluate(place,QualificationEngineTest.mixed()).decision()).as(place).isEqualTo("REVIEW");
        var r=rules();assertThat(QualificationEngine.travelProfile(r,facts("5호선 양평역",Map.of()))).isNotNull();
    }
    @Test void administrativeDongNumbersMatchTheStoredLegalDongWithoutChangingTheOriginalAnswer() throws Exception {
        var f=facts("서울 강동구 천호1동",QualificationEngineTest.mixed());
        var p=QualificationEngine.travelProfile(rules(),f);assertThat(p).isNotNull();assertThat(p.basis().locality()).contains("천호동");
        assertThat(f.residence()).isEqualTo("서울 강동구 천호1동");
    }
    @Test void versionedOfflineDataStillWorksAfterTheObservedMapExpiryPeriod() throws Exception {
        var r=QualificationEngine.evaluate(rules(),facts("군자역",QualificationEngineTest.mixed()),DAY,DAY.plusDays(180));
        assertThat(r.decision()).isEqualTo("O");assertThat(r.checks()).anySatisfy(c->{assertThat(c.code()).isEqualTo("TRAVEL_SOURCE");assertThat(c.detail()).contains("gangdong-20261207-v1","경로");});
    }
    @Test void directlyVerifiedMapOverridesTheSameAutomaticAliasAndCanFailTheDistanceRule() throws Exception {
        var p=new ArrayList<>(profiles());p.add(QualificationEngineTest.route("manual","군자역",60,DAY));
        var r=QualificationEngine.evaluate(QualificationEngineTest.rules(p),facts("군자역",QualificationEngineTest.mixed()),DAY);
        assertThat(r.decision()).isEqualTo("X");assertThat(r.checks()).anySatisfy(c->{assertThat(c.code()).isEqualTo("TRAVEL_SOURCE");assertThat(c.detail()).startsWith("지도 확인 자료");});
    }
}
