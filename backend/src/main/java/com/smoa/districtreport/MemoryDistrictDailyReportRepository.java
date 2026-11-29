package com.smoa.districtreport;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Repository;

import com.smoa.permission.DistrictKey;

@Repository
@Profile("local-memory")
class MemoryDistrictDailyReportRepository implements DistrictDailyReportRepository {
    private static final DistrictKey SAMPLE = new DistrictKey("R1", "D1");

    @Override
    public Data read(List<DistrictKey> districts, LocalDate from, LocalDate through, LocalDate targetsThrough) {
        if (!districts.contains(SAMPLE)) return new Data(true, true, List.of(), List.of(), List.of());
        return new Data(true, true, List.of(new Event(SAMPLE, through, "findB", 3),
                new Event(SAMPLE, through, "findA", 1), new Event(SAMPLE, through, "youngTta", 2),
                new Event(SAMPLE, through, "youngTtaIntroducer", 2),
                new Event(SAMPLE, through, "gospelNew", 1), new Event(SAMPLE, through, "manpik", 2)),
                List.of(new Goal(SAMPLE, through, through, Map.of("youngTta", 4L, "gospelNew", 2L))),
                List.of(new Stock(SAMPLE, "findB", 2), new Stock(SAMPLE, "findA", 1),
                        new Stock(SAMPLE, "gospelHolding", 4), new Stock(SAMPLE, "gospelA", 4)));
    }
}
