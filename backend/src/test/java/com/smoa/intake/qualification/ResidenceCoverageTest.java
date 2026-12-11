package com.smoa.intake.qualification;

import static org.assertj.core.api.Assertions.*;
import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.Test;
import com.fasterxml.jackson.databind.*;
import com.smoa.intake.qualification.QualificationRules.*;

class ResidenceCoverageTest {
    static final LocalDate DAY=LocalDate.of(2026,12,12);
    static QualificationRules rules() throws Exception {
        var j=new ObjectMapper().findAndRegisterModules();
        try(var in=ResidenceCoverageTest.class.getResourceAsStream("/data/gangdong-travel-baseline-20261207.json")) {
            var tree=j.readTree(in);List<TravelProfile> profiles=j.convertValue(tree.get("profiles"),j.getTypeFactory().constructCollectionType(List.class,TravelProfile.class));
            var d=QualificationRules.defaults();return new QualificationRules(true,d.ages(),45,90,List.of(),List.of(),List.of(),List.of(),profiles,"coverage");
        }
    }
    static Result assess(QualificationRules rules,String residence){return QualificationEngine.evaluate(rules,new Facts("2000","","","",residence,Map.of(),null),DAY);}
    @Test void allSupplementalLegalAndAdministrativeDongProfilesResolveInTheirFullLocality() throws Exception {
        var rules=rules();int checked=0;var failures=new ArrayList<String>();
        for(var p:rules.travelProfiles().stream().filter(p->p.id().startsWith("baseline-residence-20261212-")).toList()) {
            for(String text:List.of(p.basis().locality(),p.basis().locality().replace("서울특별시","서울시").replace("경기도","경기"))) {
                var result=assess(rules,text);
                if(!result.checks().get(2).verdict().equals(p.basis().upperMinutes()<=45?"PASS":"UNKNOWN"))failures.add(text);checked++;
            }
        }
        assertThat(checked).isEqualTo(1836);
        assertThat(failures).isEmpty();
    }
    @Test void pungnapAndDetailedDongSpellingsPassAndOtherCitiesDoNotBorrowTheirNames() throws Exception {
        var rules=rules();
        for(String place:List.of("풍납동","풍납","송파구 풍납동","서울시 송파구 풍납1동","서울특별시 송파구 풍납제2동 123-4",
            "송파구 오륜동","서울 송파구 위례동","서울 강동구 강일동","성동구 왕십리도선동","성동구 성수2가3동","서초구 반포본동","하남시 감일동"))
            assertThat(assess(rules,place).decision()).as(place).isEqualTo("O");
        for(String place:List.of("부산 송파구 풍납동","경기도 고양시 풍납동","서울 중구 풍납동","인천 서구 풍납동","하남시 없는동","송파구 없는동","별내면","별내별가람역"))
            assertThat(assess(rules,place).decision()).as(place).isEqualTo("REVIEW");
        assertThat(QualificationEngine.evaluate(rules,new Facts("1990","","","","송파구 풍납동",Map.of(),null),DAY).decision()).isEqualTo("X");
        var shortCity=QualificationEngine.travelProfile(rules,new Facts("2000","","","","성남 분당 정자동",Map.of(),null));
        assertThat(shortCity).isNotNull();assertThat(shortCity.basis().locality()).contains("성남시 분당구 정자동");
        assertThat(assess(rules,"고양 분당 정자동").decision()).isEqualTo("REVIEW");
    }
}
