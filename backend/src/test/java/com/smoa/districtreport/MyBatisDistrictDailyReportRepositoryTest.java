package com.smoa.districtreport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import com.smoa.permission.DistrictKey;
import com.smoa.config.LibraryContext;

class MyBatisDistrictDailyReportRepositoryTest {
    @Test
    void eventsUseTheWholeWeekWhileStockAndGoalsKeepTheSelectedDay() {
        var mapper = mock(DistrictDailyReportMapper.class);
        when(mapper.schema()).thenReturn(Map.of("findA", 1, "teacherCodes", 1, "intakeContact", 1));
        when(mapper.selectEvents(anyMap())).thenReturn(List.of());
        when(mapper.selectGoals(anyMap())).thenReturn(List.of());
        when(mapper.selectManagedStock(anyMap())).thenReturn(List.of());
        var day = LocalDate.of(2026, 12, 8);
        var end = day.plusDays(3);
        var start = day.minusDays(3);
        var library = mock(LibraryContext.class);
        when(library.id()).thenReturn("example");
        new MyBatisDistrictDailyReportRepository(mapper, library)
                .read(List.of(new DistrictKey("R1", "D1")), start, day, end);

        var event = ArgumentCaptor.forClass(Map.class);
        var goals = ArgumentCaptor.forClass(Map.class);
        var stock = ArgumentCaptor.forClass(Map.class);
        verify(mapper).selectEvents(event.capture());
        verify(mapper).selectGoals(goals.capture());
        verify(mapper).selectManagedStock(stock.capture());
        String selected = day.format(DateTimeFormatter.BASIC_ISO_DATE);
        String friday = end.format(DateTimeFormatter.BASIC_ISO_DATE);
        assertThat(event.getValue().get("through")).isEqualTo(friday);
        assertThat(event.getValue().get("from")).isEqualTo(start.format(DateTimeFormatter.BASIC_ISO_DATE));
        assertThat(goals.getValue().get("through")).isEqualTo(selected);
        assertThat(goals.getValue().get("targetsThrough")).isEqualTo(friday);
        assertThat(stock.getValue().get("through")).isEqualTo(selected);
        assertThat(event.getValue().get("libraryId")).isEqualTo("example");
        assertThat(event.getValue().get("intakeContact")).isEqualTo(true);
    }

    @Test
    void historicalHoldingsComeFromManagedPeopleAndIncludeKnownZeroDistricts() {
        var mapper = mock(DistrictDailyReportMapper.class);
        var library = mock(LibraryContext.class);
        when(library.id()).thenReturn("example");
        when(mapper.schema()).thenReturn(Map.of("findA", 1, "teacherNames", 1));
        when(mapper.selectManagedStock(anyMap())).thenReturn(List.of(
                Map.of("regionCode", "R1", "districtCode", "D1", "amount", 3L),
                Map.of("regionCode", "R2", "districtCode", "D1", "amount", 99L)));
        var day = LocalDate.of(2026, 12, 11);
        var first = new DistrictKey("R1", "D1");
        var second = new DistrictKey("R1", "D2");

        var result = new MyBatisDistrictDailyReportRepository(mapper, library)
                .read(List.of(first, second), day.minusDays(6), day, day);

        assertThat(result.stock()).containsExactly(
                new DistrictDailyReportRepository.Stock(first, "gospelHolding", 3),
                new DistrictDailyReportRepository.Stock(second, "gospelHolding", 0));
    }

    @Test
    void holdingsAreAvailableWithoutTeacherScopeBecauseTheyBelongToTheIntroducerDistrict() {
        var mapper = mock(DistrictDailyReportMapper.class);
        var library = mock(LibraryContext.class);
        when(library.id()).thenReturn("example");
        when(mapper.schema()).thenReturn(Map.of("findA", 1));
        var day = LocalDate.of(2026, 12, 11);

        var result = new MyBatisDistrictDailyReportRepository(mapper, library)
                .read(List.of(new DistrictKey("R1", "D1")), day.minusDays(6), day, day);

        assertThat(result.teacherScope()).isFalse();
        assertThat(result.stock()).containsExactly(new DistrictDailyReportRepository.Stock(new DistrictKey("R1", "D1"), "gospelHolding", 0));
        verify(mapper).selectManagedStock(anyMap());
    }
}
