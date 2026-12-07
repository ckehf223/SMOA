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

    @Test void allThreeWeekdaysCanUseDifferentSessionsAndFortyFiveMinutesIsIncluded() {
        var r=result(facts("2008-12-31","경영학",mixed()));
        assertThat(r.decision()).isEqualTo("O");assertThat(r.koreanAge()).isEqualTo(19);
        assertThat(r.eligibleSessions()).containsExactly("월요일 오전 10:30~13:00","수요일 저녁 19:30~21:00","금요일 오전 10:30~13:00");
    }
    @ParameterizedTest @CsvSource({"2009,2026,X","2008,2026,O","1997,2026,O","1996,2026,X","2008,2027,O","2009,2027,X","1997,2027,X","1998,2027,O"})
    void usesTheConfiguredKoreanAgeBandForEachApplicationYear(String born,int year,String decision) {
        var day=LocalDate.of(year,12,7);
        assertThat(QualificationEngine.evaluate(rules(List.of(route("r1","가상역",30,day))),facts(born,"경영학",mixed()),day).decision()).isEqualTo(decision);
    }
    @ParameterizedTest @CsvSource({"20000101,27","00. 1. 1,27","2000년 1월 1일,27","한국나이 19,19","19세,19"})
    void readsOnlyExplicitKoreanAgeOrValidBirthDates(String raw,int age) {assertThat(QualificationEngine.koreanAge(raw,DAY)).isEqualTo(age);}
    @Test void invalidOrAmbiguousAgeAndUnconfiguredYearsNeedReview() {
        for(String raw:List.of("만 19세","2000-02-30","2026-12-31","모름","01000001234"))assertThat(QualificationEngine.koreanAge(raw,DAY)).isNull();
        assertThat(result(facts("만19세","경영학",mixed())).decision()).isEqualTo("REVIEW");
        assertThat(QualificationEngine.evaluate(rules(List.of()),facts("2008","경영학",mixed()),LocalDate.of(2028,1,1)).checks().getFirst().verdict()).isEqualTo("UNKNOWN");
    }
    @Test void missingDayNeverPassesAndConfirmedUnavailableDayFails() {
        assertThat(result(facts("2000","경영학",Map.of("MON_AM",true,"WED_PM",true))).decision()).isEqualTo("REVIEW");
        var noFriday=new HashMap<>(mixed());noFriday.put("FRI_AM",false);noFriday.put("FRI_PM",false);
        assertThat(result(facts("2000","경영학",noFriday)).decision()).isEqualTo("X");
    }
    @Test void usesTheSlowestObservationAndAnAlternativeSessionCanStillPass() {
        var samples=new ArrayList<>(route("r1","가상역",30,DAY).samples());samples.add(new TravelSample("MON_AM",46));
        var p=new TravelProfile("r1","가상역",List.of("가상역"),samples,"https://map.kakao.com/",DAY);
        var slots=new HashMap<>(mixed());slots.put("MON_PM",true);
        assertThat(QualificationEngine.evaluate(rules(List.of(p)),facts("2000","경영학",slots),DAY).decision()).isEqualTo("O");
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
    @Test void excludedMajorsAndJobsFailWithoutGuessingUnrelatedSubstrings() {
        for(String field:List.of("운동선수","피아노 전공","연기학과","작곡과","무용과","의예과","간호학과","의사"))assertThat(result(facts("2000",field,mixed())).decision()).isEqualTo("X");
        for(String field:List.of("경영학","연기금운용","의사소통학"))assertThat(result(facts("2000",field,mixed())).decision()).isEqualTo("O");
    }
    @Test void freeTextOnlyConfirmsExplicitWholeWindowsAndDoesNotApplyWeekendTimesToWeekdays() {
        var f=new Facts("2000","학생","경영학","월 10:30~13:00, 수 19:30~21:00, 금 10:30~13:00","가상역",Map.of(),null);
        assertThat(result(f).decision()).isEqualTo("O");
        for(String raw:List.of("평일 가능","월수금 오전 가능","월수금 10:30~12:00","월수금 10:30~13:00 불가"))
            assertThat(QualificationEngine.availability(raw)).isEmpty();
        assertThat(QualificationEngine.availability("월수금 10:30~13:00, 토 19:30~21:00")).doesNotContainKey("MON_PM");
    }
}
