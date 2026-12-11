package com.smoa.intake.qualification;

import static org.assertj.core.api.Assertions.assertThat;
import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.Test;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.intake.qualification.QualificationRules.*;

class TravelBaselineTest {
    static final LocalDate DAY=LocalDate.of(2026,12,9);
    static List<TravelProfile> profiles() throws Exception {
        var json=new ObjectMapper().findAndRegisterModules();
        try(var in=TravelBaselineTest.class.getResourceAsStream("/data/gangdong-travel-baseline-20261207.json")) {
            var tree=json.readTree(in);return Arrays.asList(json.treeToValue(tree.get("profiles"),TravelProfile[].class));
        }
    }
    static QualificationRules rules() throws Exception {return QualificationEngineTest.rules(profiles());}
    static Facts facts(String residence,Map<String,Boolean> slots) {return new Facts("2000","학생","경영학","",residence,slots,null);}
    static Result evaluate(String place,Map<String,Boolean> slots) throws Exception {return QualificationEngine.evaluate(rules(),facts(place,slots),DAY);}
    @Test void catalogueSeparatesPolicyApprovalsFromTraceableRoughEstimates() throws Exception {
        var p=profiles();assertThat(p).hasSize(1899);assertThat(p.stream().map(TravelProfile::id).distinct().count()).isEqualTo(1899);
        assertThat(p.stream().filter(TravelProfile::approved)).hasSize(113).allSatisfy(t->{
            assertThat(t.samples()).isEmpty();assertThat(t.sourceUrl()).isEmpty();assertThat(t.basis().notes()).contains("실측 소요분을 뜻하지 않음");
        });
        assertThat(p.stream().filter(TravelProfile::estimated)).hasSize(1786).allSatisfy(t->{
            assertThat(t.sourceUrl()).startsWith("https://data.seoul.go.kr/");assertThat(t.samples()).extracting(TravelSample::slot).containsExactlyElementsOf(QualificationRules.SLOTS);
            assertThat(t.basis().upperMinutes()).isGreaterThanOrEqualTo(t.basis().lowerMinutes());assertThat(t.basis().path()).isNotBlank();
        });
    }
    @Test void goldAndWiryeNeighbourhoodsResolveWithoutApprovingOtherCities() throws Exception {
        for(String place:List.of("금광동","금광","성남 금광동","경기도 성남시 중원구 금광2동","성남 중원구 금광1동",
                "위례","위례동","위례신도시","성남시 수정구 위례동","하남 위례동","경기도 하남시 위례신도시","하남 학암동","송파구 위례동","서울 위례동")) {
            var p=QualificationEngine.travelProfile(rules(),facts(place,Map.of()));
            assertThat(p).as(place).isNotNull();
            assertThat(evaluate(place,Map.of()).decision()).as(place).isEqualTo("O");
        }
        var gold=profiles().stream().filter(p->p.id().equals("baseline-neighbour-geumgwang")).findFirst().orElseThrow();
        assertThat(gold.basis().upperMinutes()).isEqualTo(35);
        assertThat(gold.basis().station()).isIn("단대오거리","남한산성입구");
        for(String place:List.of("부산 금광동","고양 위례동","수원 금광동","서울 중구 위례동","성남 금광동에서 버스 30분"))
            assertThat(evaluate(place,Map.of()).decision()).as(place).isEqualTo("REVIEW");
    }
    @Test void everyMarkedBoundaryAndInterchangePassesTravelWithoutAClaimedMinuteValue() throws Exception {
        for(String place:List.of("동대문역사문화공원역","사당역","고속터미널역","오금역","태릉입구역","별내역","모란역","마천역","하남검단산역","중앙보훈병원역","도곡역","군자역","강남역")) {
            var f=facts(place,QualificationEngineTest.mixed());var p=QualificationEngine.travelProfile(rules(),f);
            assertThat(p).as(place).isNotNull();assertThat(p.approved()).as(place).isTrue();
            var r=QualificationEngine.evaluate(rules(),f,DAY);assertThat(r.decision()).as(place).isEqualTo("O");
            assertThat(r.checks()).anySatisfy(c->{assertThat(c.code()).isEqualTo("TRAVEL");assertThat(c.detail()).contains("지도 지정 이동 조건 통과");});
        }
    }
    @Test void coarseResidenceAnswersAndAdministrativeDongNumbersNeedNoManualRegistration() throws Exception {
        for(String place:List.of("천호동","천호 1동","서울 강동구 천호1동","송파구","서울 송파구","오금동","다산","남양주 다산","경기도 남양주시 다산동","별내","구리","하남","송파구 잠실 근처")) {
            var f=facts(place,Map.of());assertThat(QualificationEngine.travelProfile(rules(),f)).as(place).isNotNull();
            assertThat(evaluate(place,QualificationEngineTest.mixed()).decision()).as(place).isEqualTo("O");
            assertThat(f.residence()).isEqualTo(place);
        }
    }
    @Test void unmarkedPlacesUseRoughEstimatesIncludingDistrictOnlyInputs() throws Exception {
        for(String place:List.of("광화문역","중랑구")) {
            assertThat(QualificationEngine.travelProfile(rules(),facts(place,Map.of()))).as(place).isNotNull();
            assertThat(evaluate(place,QualificationEngineTest.mixed()).decision()).as(place).isEqualTo("O");
        }
        for(String place:List.of("의정부역","은평구","별내별가람역"))assertThat(evaluate(place,Map.of()).decision()).as(place).isEqualTo("REVIEW");
    }
    @Test void acceptsColloquialResidenceSpellingsWithoutRequiringADongSuffix() throws Exception {
        for(String place:List.of("천호","천 호","천호동","천호 1동","천호 제1동","천호제일동","천호일동","천호역","천호근방","천호 부근","천호에 살아요","천호입니다",
                "성내","성내동","성내 2동","면목 제3.8동","건대","건대역 근처","고터","고터 부근","동역사","DDP역","뚝유","미사강변도시","다산신도시","남양주 다산신도시","별내신도시","서울 광진구 건대","현재 거주지는 서울시 천호 제1동"))
            assertThat(evaluate(place,QualificationEngineTest.mixed()).decision()).as(place).isEqualTo("O");
    }
    @Test void aShorterHighlightedStationNameNeverCapturesADifferentStation() throws Exception {
        for(String place:List.of("녹사평역","국회의사당역","구반포역","신반포역","신천역")) {
            var p=QualificationEngine.travelProfile(rules(),facts(place,QualificationEngineTest.mixed()));
            assertThat(p==null||!p.approved()).as(place).isTrue();
        }
        assertThat(evaluate("서울 송파구 신천동",Map.of()).decision()).isEqualTo("O");
    }
    @Test void colloquialMatchingDoesNotGuessAnUnlistedExtensionOrAnUnrelatedLocality() throws Exception {
        for(String place:List.of("별내별가람","다산면","천안","고양 천호동","고양시 오금역","고양 오금역","부산 성내동","수원 장안","건대부속고등학교","천호역에서 버스 30분"))
            assertThat(evaluate(place,QualificationEngineTest.mixed()).decision()).as(place).isEqualTo("REVIEW");
    }
    @Test void ambiguousOrConflictingLocationsAndExplicitLongAccessAreNotGuessed() throws Exception {
        for(String place:List.of("서울","양평역","부산 오금동","부산 군자역","고양시 오금동","고양 오금동","경북 고령군 다산면","잠실역에서 버스 30분","경기 광주시 송파구"))
            assertThat(evaluate(place,QualificationEngineTest.mixed()).decision()).as(place).isEqualTo("REVIEW");
    }
    @Test void mapApprovalOverridesEvenAConflictingManualSixtyMinuteObservation() throws Exception {
        var p=new ArrayList<>(profiles());p.add(QualificationEngineTest.route("manual","군자역",60,DAY));
        var f=new Facts("2000","학생","경영학","","군자역",QualificationEngineTest.mixed(),"manual");
        assertThat(QualificationEngine.evaluate(QualificationEngineTest.rules(p),f,DAY).decision()).isEqualTo("O");
        var uncertain=new Facts("2000","학생","경영학","","군자역",QualificationEngineTest.mixed(),"__unknown__");
        assertThat(QualificationEngine.evaluate(rules(),uncertain,DAY).decision()).isEqualTo("REVIEW");
    }
    @Test void approvalNeverBypassesAgeButFieldAdviceAndWeeklyAttendanceDoNotGateQualification() throws Exception {
        var r=rules();var yes=QualificationEngineTest.mixed();
        assertThat(QualificationEngine.evaluate(r,new Facts("1990","학생","경영학","","송파구",yes,null),DAY).decision()).isEqualTo("X");
        var medical=QualificationEngine.evaluate(r,new Facts("2000","학생","의예과","","다산",yes,null),DAY);
        assertThat(medical.decision()).isEqualTo("O");assertThat(medical.checks().get(1).verdict()).isEqualTo("FAIL");
        var noFriday=new HashMap<>(yes);noFriday.put("FRI_AM",false);noFriday.put("FRI_PM",false);
        assertThat(evaluate("하남검단산역",noFriday).decision()).isEqualTo("O");
        assertThat(evaluate("송파구",Map.of()).decision()).isEqualTo("O");
        assertThat(QualificationEngine.evaluate(r,facts("모란역",yes),DAY,DAY.plusDays(180)).decision()).isEqualTo("O");
    }
    @Test void nearbyStationsAndCampusesUseStationOnlyTimesAndConsistentLooseNames() throws Exception {
        for(var example:Map.of("약수",30,"옥수",40,"안암",40,"한성대입구",35,"성신여대",40,"운정그린캠퍼스",45).entrySet()){
            var p=QualificationEngine.travelProfile(rules(),facts(example.getKey(),Map.of()));
            assertThat(p).as(example.getKey()).isNotNull();assertThat(p.basis().upperMinutes()).isEqualTo(example.getValue());
            assertThat(p.basis().notes()).contains("접근시간 0분");
            assertThat(evaluate(example.getKey(),Map.of()).decision()).as(example.getKey()).isEqualTo("O");
        }
        for(String place:List.of("옥수","옥수동","옥수역","서울 성동구 옥수동","안암","안암동","안암역","한성대","성신여대수정캠퍼스","성신여대운정그린캠퍼스"))
            assertThat(evaluate(place,Map.of()).decision()).as(place).isEqualTo("O");
    }
    @Test void directMapEvidenceStillOverridesAnUnmarkedEstimatedPlace() throws Exception {
        var p=new ArrayList<>(profiles());p.add(QualificationEngineTest.route("manual","광화문역",60,DAY));
        assertThat(QualificationEngine.evaluate(QualificationEngineTest.rules(p),facts("광화문역",QualificationEngineTest.mixed()),DAY).decision()).isEqualTo("X");
    }
}
