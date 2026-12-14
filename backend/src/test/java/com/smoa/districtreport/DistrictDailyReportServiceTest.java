package com.smoa.districtreport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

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
    void 전체_기간_목표와_보고일_누적을_사용하고_같은_구역코드의_다른_지역은_제외한다() {
        var service = service((districts, from, through, goalsThrough) -> {
            assertThat(districts).containsExactly(HERE);
            assertThat(through).isEqualTo(DAY);
            assertThat(goalsThrough).isEqualTo(DAY.plusDays(6));
            return new Data(true, true, List.of(new Event(HERE, DAY.minusDays(1), "findB", 4),
                    new Event(HERE, DAY, "findB", 1), new Event(HERE, DAY, "manpik", 2),
                    new Event(HERE, DAY.minusDays(1), "findA", 5), new Event(HERE, DAY, "findA", 2),
                    new Event(HERE, DAY.minusDays(1), "hapB", 7), new Event(HERE, DAY, "hapB", 3),
                    new Event(HERE, DAY.plusDays(1), "hapB", 100), new Event(SAME_NAME, DAY, "hapB", 100),
                    new Event(HERE, DAY.plusDays(1), "findB", 100), new Event(SAME_NAME, DAY, "findB", 100)),
                    List.of(new Goal(HERE, DAY.minusDays(1), DAY.plusDays(5), Map.of("findB", 10L, "manpik", 4L)),
                            new Goal(HERE, DAY, DAY, Map.of("hapB", 6L))),
                    List.of(new Stock(HERE, "gospelHolding", 0)));
        });
        var result = service.report(grant(), DAY.toString(), null, null);
        var row = result.rows().getFirst();
        assertThat(result.periods().findBWeek().from()).isEqualTo(DAY.minusDays(1));
        assertThat(result.periods().findAWeek().from()).isEqualTo(DAY);
        assertThat(row.findBManpik().get("findB").cumulative()).isEqualTo(5L);
        assertThat(row.findBManpik().get("findB").target()).isEqualTo(10L);
        assertThat(row.findBManpik().get("findB").rate()).isEqualTo(50.0);
        assertThat(row.findBManpik().get("manpik").rate()).isEqualTo(50.0);
        assertThat(row.findAHapB().get("findA").cumulative()).isEqualTo(2L);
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
    void 영따_일일은_교사_구역으로_주월간은_인도자_구역으로_집계한다() {
        var service = service((districts, from, through, to) -> new Data(true, true, List.of(
                new Event(HERE, DAY, "youngTta", 2), new Event(SAME_NAME, DAY, "youngTtaIntroducer", 2),
                new Event(SAME_NAME, DAY.minusDays(1), "youngTta", 3),
                new Event(HERE, DAY.minusDays(1), "youngTtaIntroducer", 3),
                new Event(HERE, DAY.minusDays(7), "youngTtaIntroducer", 5)), List.of(), List.of()));
        var row = service.report(grant(), DAY.toString(), "R1", "D1").rows().getFirst();
        assertThat(row.day().get("youngTta").actual()).isEqualTo(2L);
        assertThat(row.week().get("youngTta").actual()).isEqualTo(3L);
        assertThat(row.month().get("youngTta").actual()).isEqualTo(8L);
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
