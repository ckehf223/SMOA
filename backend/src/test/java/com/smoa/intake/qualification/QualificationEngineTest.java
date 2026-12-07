package com.smoa.intake.qualification;

import static org.assertj.core.api.Assertions.assertThat;
import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import com.smoa.intake.qualification.QualificationRules.*;

class QualificationEngineTest {
    static final LocalDate DAY=LocalDate.of(2026,12,7);
    static QualificationRules rules(List<TravelProfile> profiles) {
        var d=QualificationRules.defaults();
        return new QualificationRules(true,d.ages(),45,90,d.blockedStudentFields(),d.blockedJobs(),List.of(),List.of(),profiles,"test-r1");
    }
    static TravelProfile route(String id,String alias,int minutes,LocalDate checked) {
        return new TravelProfile(id,"가상 출발지",List.of(alias),QualificationRules.SLOTS.stream().map(s->new TravelSample(s,minutes)).toList(),"https://map.naver.com/",checked);
    }
    static Facts facts(String birth,String field,Map<String,Boolean> slots) {
        return new Facts(birth,"학생",field,"","가상역 인근",slots,null);
    }
    static Map<String,Boolean> mixed() {return Map.of("MON_AM",true,"WED_PM",true,"FRI_AM",true);}
    static Result result(Facts f) {return QualificationEngine.evaluate(rules(List.of(route("r1","가상역",45,DAY))),f,DAY);}

    @Test void ageAndTravelQualifyWhileFieldAdviceAndPersonalScheduleRemainIndependent() {
        var r=result(facts("2008-12-31","경영학",Map.of()));
        assertThat(r.decision()).isEqualTo("O");assertThat(r.koreanAge()).isEqualTo(19);
        assertThat(r.checks()).extracting(Check::code).containsExactly("AGE","FIELD","TRAVEL");
        assertThat(r.eligibleSessions()).containsExactly("저녁 19:30~21:00 확보 가능성");
    }
    @ParameterizedTest @CsvSource({"2009,2026,X","2008,2026,O","1997,2026,O","1996,2026,X","2008,2027,O","2009,2027,X","1997,2027,X","1998,2027,O"})
    void usesTheConfiguredKoreanAgeBandForEachApplicationYear(String born,int year,String decision) {
        var day=LocalDate.of(year,12,7);
        assertThat(QualificationEngine.evaluate(rules(List.of(route("r1","가상역",30,day))),facts(born,"경영학",mixed()),day).decision()).isEqualTo(decision);
    }
    @ParameterizedTest @CsvSource({"20000101,27","00. 1. 1,27","2000년 1월 1일,27","한국나이 19,19","19세,19",
        "070812,20","2006-01-01,21","2003.05.08,24","06/08/09,21","02.05.26,25","27,27","21살,21","21세,21","00,27","02년생,25","97년생,30","02,25","2002년,25"})
    void readsOnlyExplicitKoreanAgeOrValidBirthDates(String raw,int age) {assertThat(QualificationEngine.koreanAge(raw,DAY)).isEqualTo(age);}
    @Test void invalidOrAmbiguousAgeAndUnconfiguredYearsNeedReview() {
        for(String raw:List.of("만 19세","2000-02-30","2026-12-31","모름","01000001234"))assertThat(QualificationEngine.koreanAge(raw,DAY)).isNull();
        assertThat(result(facts("만19세","경영학",mixed())).decision()).isEqualTo("REVIEW");
        assertThat(QualificationEngine.evaluate(rules(List.of()),facts("2008","경영학",mixed()),LocalDate.of(2028,1,1)).checks().getFirst().verdict()).isEqualTo("UNKNOWN");
    }
    @Test void legacyPersonalScheduleFieldsDoNotAffectAnyOfTheThreeFactors() {
        assertThat(result(facts("2000","경영학",Map.of("MON_AM",true,"WED_PM",true))).decision()).isEqualTo("O");
        var noFriday=new HashMap<>(mixed());noFriday.put("FRI_AM",false);noFriday.put("FRI_PM",false);
        assertThat(result(facts("2000","경영학",noFriday)).decision()).isEqualTo("O");
    }
    @Test void usesTheSlowestStationToStationObservationWithoutSelectingAPersonalSession() {
        var samples=new ArrayList<>(route("r1","가상역",30,DAY).samples());samples.add(new TravelSample("MON_AM",46));
        var p=new TravelProfile("r1","가상역",List.of("가상역"),samples,"https://map.kakao.com/",DAY);
        var slots=new HashMap<>(mixed());slots.put("MON_PM",true);
        assertThat(QualificationEngine.evaluate(rules(List.of(p)),facts("2000","경영학",slots),DAY).decision()).isEqualTo("X");
        slots.put("MON_PM",false);
        assertThat(QualificationEngine.evaluate(rules(List.of(p)),facts("2000","경영학",slots),DAY).decision()).isEqualTo("X");
    }
    @Test void absentStaleFutureOrAmbiguousMapsNeedReviewAndFreshEvidenceCanReviewAnOlderApplication() {
        for(var profiles:List.of(List.<TravelProfile>of(),List.of(route("a","가상역",30,DAY.minusDays(91))),
                List.of(route("a","가상역",30,DAY.plusDays(1))),List.of(route("a","가상역",30,DAY),route("b","가상역",25,DAY)))) {
            assertThat(QualificationEngine.evaluate(rules(profiles),facts("2000","경영학",mixed()),DAY).decision()).isEqualTo("REVIEW");
        }
        var r=QualificationEngine.evaluate(rules(List.of(route("a","가상역",30,DAY))),facts("2000","경영학",mixed()),DAY.minusDays(30),DAY);
        assertThat(r.decision()).isEqualTo("O");assertThat(r.referenceDate()).isEqualTo(DAY.minusDays(30));
    }
    @Test void excludedFieldOpinionsArePreservedWithoutAffectingQualificationOrGuessingUnrelatedSubstrings() {
        for(String field:List.of("운동선수","피아노 전공","연기학과","작곡과","무용과","의예과","간호학과","의사")){
            var r=result(facts("2000",field,mixed()));assertThat(r.decision()).isEqualTo("O");
            assertThat(r.checks().get(1).verdict()).as(field).isEqualTo("FAIL");
        }
        for(String field:List.of("경영학","연기금운용","의사소통학"))assertThat(result(facts("2000",field,mixed())).checks().get(1).verdict()).isNotEqualTo("FAIL");
    }
    @Test void professionHeuristicsSeparateLikelySessionsRiskAndUnmappedFields() {
        for(String field:List.of("개발자","앱개발자","IT종사자","프론트엔드 개발","물류 교대근무","사무직 on-call","사무직 ＩＴ","알수없는직종"))
            assertThat(result(new Facts("2000","직장인",field,"월수금 전부 가능","가상역",mixed(),null)).checks().get(1).verdict()).as(field).isEqualTo("UNKNOWN");
        var graduate=result(new Facts("2000","대학원생","경영학","","가상역",Map.of(),null));
        assertThat(graduate.decision()).isEqualTo("O");assertThat(graduate.checks().get(1).verdict()).isEqualTo("UNKNOWN");assertThat(graduate.checks().get(1).detail()).contains("대학원");
        var morning=result(new Facts("2000","직장인","학원강사","","가상역",Map.of(),null));
        assertThat(morning.decision()).isEqualTo("O");assertThat(morning.eligibleSessions()).containsExactly("오전 10:30~13:00 확보 가능성");
        assertThat(result(new Facts("2000","직장인","사무직","","가상역",Map.of(),null)).decision()).isEqualTo("O");
        assertThat(result(new Facts("2000","직장인","Digital marketing","","가상역",Map.of(),null)).checks().get(1).detail()).doesNotContain("개발·IT");
    }
    @Test void changingAFieldTendencyChangesOnlyItsOpinionAndKeepsTheQualificationResult() {
        var d=rules(List.of(route("r1","가상역",30,DAY)));
        var override=new FieldProfile("custom-dev","WORKER","개발자",List.of("개발자"),"EVENING",500,"관리자가 정한 주간 고정 개발 업무",List.of());
        var profiles=new ArrayList<>(d.fieldProfiles());profiles.add(override);
        var changed=new QualificationRules(d.enabled(),d.ages(),45,90,d.blockedStudentFields(),d.blockedJobs(),List.of(),List.of(),d.travelProfiles(),"changed",profiles);
        var facts=new Facts("2000","직장인","개발자",null,"가상역",Map.of(),null);
        var before=QualificationEngine.evaluate(d,facts,DAY);var after=QualificationEngine.evaluate(changed,facts,DAY);
        assertThat(before.decision()).isEqualTo("O");assertThat(after.decision()).isEqualTo("O");
        assertThat(before.checks().get(1).verdict()).isEqualTo("UNKNOWN");assertThat(after.checks().get(1).verdict()).isEqualTo("PASS");
    }
    @ParameterizedTest
    @CsvSource(delimiter='|',value={
        "학생|xx대 컴공과|O", "학생|동의대컴공과|O", "학생|K대학교 전자과|O",
        "학생|경영학과/컴퓨터공학과|O", "학생|국문과, 영문과 복수전공|O",
        "학생|경영학과 + 의예과|X", "학생|의과대학|X", "학생|경영학과 및 알수없는분야|REVIEW",
        "기타|메가커피 알바|O", "기타|메가MGC커피 아르바이트|O", "직장인|미용 디자이너|REVIEW", "직장인|헤어디자이너|REVIEW",
        "기타|취준생 대기업 희망|O", "기타|취준생 개발자 희망|O", "기타|개발자 희망 취준생|O",
        "기타|의예과 희망 취준생|O", "기타|희망직무 의사 / 취준생|O", "기타|희망직무 사무직|REVIEW",
        "기타|희망직무 일반사무직|REVIEW", "기타|취준생 사무직 희망|O",
        "기타|전직 개발자, 취준생|O", "직장인|컴공과 졸업 후 사무직|O", "학생|경영학과 (의예과 아님)|O",
        "직장인|병원 의사|X", "직장인|개발자 + 카페 알바|REVIEW", "직장인|개발자, 사무직|REVIEW",
        "학생|경영학과 + 대학원 연구조교|REVIEW", "직장인|사무직 / 학원강사|REVIEW"
    })
    void freeAnswerOpinionsKeepCurrentFieldsAndDoNotConfuseSchoolsOrCareerAspirations(String occupation,String field,String expectedField) {
        var r=result(new Facts("2000",occupation,field,"","가상역",Map.of(),null));
        assertThat(r.decision()).as(occupation+" / "+field).isEqualTo("O");
        assertThat(r.checks().get(1).verdict()).as(occupation+" / "+field).isEqualTo(switch(expectedField){case "O"->"PASS";case "X"->"FAIL";default->"UNKNOWN";});
        assertThat(r.checks()).extracting(Check::code).containsExactly("AGE","FIELD","TRAVEL");
    }
    @Test void anOfficeCareerAspirationKeepsTheCurrentJobSeekingStatusInItsExplanation() {
        var r=result(new Facts("2000","기타","취준생 사무직 희망","","가상역",Map.of(),null));
        assertThat(r.decision()).isEqualTo("O");
        assertThat(r.checks().get(1).detail()).contains("휴학·구직·무직 상태").doesNotContain("일반 사무·행정");
    }
    @Test void multipleCurrentFieldsAreCombinedEvenWithoutASeparatorAndCannotHideExclusions() {
        for(String text:List.of("경영학과 의예과","사무직 개발자","개발자 취준생")) {
            var r=result(new Facts("2000","학생",text,"","가상역",Map.of(),null));
            assertThat(r.decision()).as(text).isEqualTo("O");
            assertThat(r.checks().get(1).verdict()).as(text).isNotEqualTo("PASS");
        }
        var r=result(new Facts("2000","학생","경영학과 컴공과","","가상역",Map.of(),null));
        assertThat(r.decision()).isEqualTo("O");assertThat(r.checks().get(1).detail()).contains("경영학과","컴퓨터공학과");
    }
    @Test void passingAgeAndTravelAlwaysQualifyEvenForExcludedRiskUnknownOrEmptyFieldOpinions() {
        for(String field:Arrays.asList("의예과","개발자","알수없는직종","",null)) {
            var r=result(new Facts("2000","학생",field,"","가상역",Map.of(),null));
            assertThat(r.decision()).as(String.valueOf(field)).isEqualTo("O");
            assertThat(r.checks().get(0).verdict()).isEqualTo("PASS");assertThat(r.checks().get(2).verdict()).isEqualTo("PASS");
            assertThat(r.checks().get(1).verdict()).as(String.valueOf(field)).isNotEqualTo("PASS");
        }
    }
    @Test void advisoryFieldsNeverChangeFailingAgeUnknownResidenceOrOverLimitObservedTravel() {
        var over=rules(List.of(route("far","가상역",60,DAY)));
        for(String field:List.of("의예과","개발자","")) {
            assertThat(result(facts("1990",field,Map.of())).decision()).as(field+" age").isEqualTo("X");
            assertThat(result(new Facts("2000","학생",field,"","알수없는지역",Map.of(),null)).decision()).as(field+" residence").isEqualTo("REVIEW");
            assertThat(QualificationEngine.evaluate(over,facts("2000",field,Map.of()),DAY).decision()).as(field+" travel").isEqualTo("X");
        }
    }
}
