package com.smoa.districtreport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import com.smoa.access.AccessGrant;
import com.smoa.account.Account;
import com.smoa.common.ApiException;
import com.smoa.districtreport.DistrictDailyReportRepository.Data;
import com.smoa.districtreport.DistrictDailyReportRepository.Event;
import com.smoa.districtreport.DistrictDailyReportRepository.Goal;
import com.smoa.districtreport.DistrictDailyReportRepository.Stock;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.memory.MemoryReferenceRepository;
import com.smoa.scope.ScopeEnforcer;

class DistrictDailyReportServiceTest {
    private static final DistrictKey HERE = new DistrictKey("R1", "D1");
    private static final DistrictKey SAME_NAME = new DistrictKey("R2", "D1");
    private static final LocalDate DAY = LocalDate.of(2026, 11, 30);

    @Test
    void 토금_전체_기간_목표와_실적을_사용하고_같은_구역코드의_다른_지역은_제외한다() {
        var service = service((districts, from, through, goalsThrough) -> {
            assertThat(districts).containsExactly(HERE);
            assertThat(through).isEqualTo(DAY);
            assertThat(from).isEqualTo(DAY.minusDays(2));
            assertThat(goalsThrough).isEqualTo(DAY.plusDays(4));
            return new Data(true, true, List.of(new Event(HERE, DAY.minusDays(1), "findB", 4),
                    new Event(HERE, DAY, "findB", 1), new Event(HERE, DAY, "manpik", 2),
                    new Event(HERE, DAY.minusDays(1), "findA", 5), new Event(HERE, DAY, "findA", 2),
                    new Event(HERE, DAY.minusDays(1), "hapB", 7), new Event(HERE, DAY, "hapB", 3),
                    new Event(HERE, DAY.plusDays(1), "hapB", 100), new Event(SAME_NAME, DAY, "hapB", 100),
                    new Event(HERE, DAY.plusDays(1), "findB", 100), new Event(SAME_NAME, DAY, "findB", 100),
                    new Event(HERE, DAY.minusDays(3), "findB", 300), new Event(HERE, DAY.plusDays(5), "findB", 400)),
                    List.of(new Goal(HERE, DAY.minusDays(2), DAY.plusDays(4), Map.of("findB", 210L, "manpik", 4L)),
                            new Goal(HERE, DAY, DAY, Map.of("hapB", 6L))),
                    List.of(new Stock(HERE, "gospelHolding", 0)));
        });
        var result = service.report(grant(), DAY.toString(), null, null);
        var row = result.rows().getFirst();
        assertThat(result.periods().findBWeek().from()).isEqualTo(DAY.minusDays(2));
        assertThat(result.periods().findAWeek()).isEqualTo(result.periods().findBWeek());
        assertThat(result.periods().month()).isEqualTo(result.periods().week());
        assertThat(row.findBManpik().get("findB").cumulative()).isEqualTo(105L);
        assertThat(row.findBManpik().get("findB").target()).isEqualTo(210L);
        assertThat(row.findBManpik().get("findB").rate()).isEqualTo(50.0);
        assertThat(row.findBManpik().get("manpik").rate()).isEqualTo(50.0);
        assertThat(row.findAHapB().get("findA").cumulative()).isEqualTo(7L);
        assertThat(row.findAHapB().get("hapB").cumulative()).isEqualTo(110L);
        assertThat(row.week().get("findB").actual()).isEqualTo(105L);
        assertThat(row.month().get("findB").actual()).isEqualTo(105L);
        assertThat(row.day().get("findA").actual()).isEqualTo(2L);
        assertThat(row.day().get("hapB").actual()).isEqualTo(3L);
        assertThat(row.day().get("hapB").target()).isEqualTo(6L);
        assertThat(row.day().get("hapB").rate()).isEqualTo(50.0);
        assertThat(row.findAHapB().get("hapB").daily()).isEqualTo(3L);
        assertThat(row.week()).doesNotContainKey("hapB");
        assertThat(row.month()).doesNotContainKey("hapB");
        assertThat(row.day().get("gospelHolding").actual()).isZero();
        assertThat(row.holdings().get("gospelD")).isNull();
        assertThat(result.total().day().get("findB").actual()).isEqualTo(1L);
        assertThat(result.total().day().get("hapB")).isEqualTo(row.day().get("hapB"));
        assertThatThrownBy(() -> service.report(grant(), DAY.toString(), "R2", "D1"))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("OUT_OF_SCOPE");
    }

    @Test
    void 없는_열과_중복_목표는_숫자로_표시하지_않는다() {
        var service = service((districts, from, through, to) -> new Data(false, false, List.of(), List.of(
                new Goal(HERE, DAY, DAY, Map.of("yukTta", 4L)), new Goal(HERE, DAY, DAY, Map.of("yukTta", 5L))),
                List.of()));
        var row = service.report(grant(), DAY.toString(), "R1", "D1").rows().getFirst();
        assertThat(row.day().get("findA").actual()).isNull();
        assertThat(row.day().get("youngTta").actual()).isNull();
        assertThat(row.day().get("findB").actual()).isZero();
        assertThat(row.day().get("hapB").actual()).isZero();
        assertThat(row.day().get("yukTta").target()).isNull();
        assertThat(row.day().get("yukTta").rate()).isNull();
    }

    @Test
    void 영따_일일은_교사_구역으로_주간_보고는_인도자_구역으로_집계한다() {
        var service = service((districts, from, through, to) -> new Data(true, true, List.of(
                new Event(HERE, DAY, "youngTta", 2), new Event(SAME_NAME, DAY, "youngTtaIntroducer", 2),
                new Event(SAME_NAME, DAY.minusDays(1), "youngTta", 3),
                new Event(HERE, DAY.minusDays(1), "youngTtaIntroducer", 3),
                new Event(HERE, DAY.minusDays(7), "youngTtaIntroducer", 5)), List.of(), List.of()));
        var row = service.report(grant(), DAY.toString(), "R1", "D1").rows().getFirst();
        assertThat(row.day().get("youngTta").actual()).isEqualTo(2L);
        assertThat(row.week().get("youngTta").actual()).isEqualTo(3L);
        assertThat(row.month().get("youngTta").actual()).isEqualTo(3L);
    }

    @ParameterizedTest
    @CsvSource({
            "2026-12-12,2026-12-12,2026-12-18",
            "2026-12-13,2026-12-12,2026-12-18",
            "2026-12-18,2026-12-12,2026-12-18",
            "2026-12-19,2026-12-19,2026-12-25",
            "2027-01-01,2026-12-26,2027-01-01",
            "2027-01-02,2027-01-02,2027-01-08"
    })
    void 조회일이_포함된_토요일부터_금요일까지_같은_기간을_사용한다(String selected, String saturday, String friday) {
        var date = LocalDate.parse(selected);
        var start = LocalDate.parse(saturday);
        var end = LocalDate.parse(friday);
        var service = service((districts, from, through, targetsThrough) -> {
            assertThat(from).isEqualTo(start);
            assertThat(through).isEqualTo(date);
            assertThat(targetsThrough).isEqualTo(end);
            return new Data(true, true, List.of(
                    new Event(HERE, start.minusDays(1), "findB", 100),
                    new Event(HERE, start, "findB", 2),
                    new Event(HERE, end, "findB", 3),
                    new Event(HERE, end.plusDays(1), "findB", 200)), List.of(
                    new Goal(HERE, start, end, Map.of("findB", 10L)),
                    new Goal(HERE, start.plusDays(1), end.plusDays(1), Map.of("findB", 100L))),
                    List.of());
        });
        var result = service.report(grant(), selected, "R1", "D1");
        var expected = new DistrictDailyReportData.Window(start, end);
        assertThat(List.of(result.periods().week(), result.periods().month(),
                result.periods().findBWeek(), result.periods().findAWeek())).containsOnly(expected);
        assertThat(result.rows().getFirst().findBManpik().get("findB").cumulative()).isEqualTo(5L);
        assertThat(result.rows().getFirst().findBManpik().get("findB").target()).isEqualTo(10L);
        assertThat(result.rows().getFirst().findBManpik().get("findB").rate()).isEqualTo(50.0);
    }

    private static DistrictDailyReportService service(DistrictDailyReportRepository records) {
        var references = new MemoryReferenceRepository();
        return new DistrictDailyReportService(records, references, new ScopeEnforcer(references));
    }

    private static AccessGrant grant() {
        var user = new Account("actor", "tester", "가상 계정", "pkg", "test-hash", true, 1);
        return new AccessGrant(user, "pkg", "가상 권한", true, false,
                Map.of(DistrictDailyReportService.PROGRAM, new ActionPermission(true, true, false, false)), Map.of(),
                DataScope.org(List.of(HERE)));
    }
}
