package com.smoa.districtreport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import com.smoa.permission.DistrictKey;

class MyBatisDistrictDailyReportRepositoryTest {
    @Test
    void eventsUseTheWholeWeekWhileStockAndGoalsKeepTheSelectedDay() {
        var mapper = mock(DistrictDailyReportMapper.class);
        when(mapper.schema()).thenReturn(Map.of("findA", 1, "stock", 1, "teacherCodes", 1));
        when(mapper.selectEvents(anyMap())).thenReturn(List.of());
        when(mapper.selectGoals(anyMap())).thenReturn(List.of());
        when(mapper.selectStock(anyMap())).thenReturn(List.of());
        var day = LocalDate.now(ZoneId.of("Asia/Seoul"));
        var end = day.plusDays(3);
        var start = day.minusDays(3);
        new MyBatisDistrictDailyReportRepository(mapper)
                .read(List.of(new DistrictKey("R1", "D1")), start, day, end);

        var event = ArgumentCaptor.forClass(Map.class);
        var goals = ArgumentCaptor.forClass(Map.class);
        var stock = ArgumentCaptor.forClass(Map.class);
        var current = ArgumentCaptor.forClass(Map.class);
        verify(mapper).selectEvents(event.capture());
        verify(mapper).selectGoals(goals.capture());
        verify(mapper).selectStock(stock.capture());
        verify(mapper).selectCurrentStock(current.capture());
        String selected = day.format(DateTimeFormatter.BASIC_ISO_DATE);
        String friday = end.format(DateTimeFormatter.BASIC_ISO_DATE);
        assertThat(event.getValue().get("through")).isEqualTo(friday);
        assertThat(event.getValue().get("from")).isEqualTo(start.format(DateTimeFormatter.BASIC_ISO_DATE));
        assertThat(goals.getValue().get("through")).isEqualTo(selected);
        assertThat(goals.getValue().get("targetsThrough")).isEqualTo(friday);
        assertThat(stock.getValue().get("through")).isEqualTo(selected);
        assertThat(current.getValue().get("through")).isEqualTo(selected);
    }
}
