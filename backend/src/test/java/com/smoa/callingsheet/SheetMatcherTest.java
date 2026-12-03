package com.smoa.callingsheet;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;

class SheetMatcherTest {
    @Test
    void districtsUseNumericSuffixInBothDirectionsAndRetainRegionAndIdOrder() {
        var rows = List.of(row(1, "L3", "G9"), row(2, "L3", "G10"), row(3, "L3", "G1"),
                row(4, "L3", "G10"), row(5, "L3", null), row(6, "L2", "G10"));
        assertThat(rows.stream().sorted(SheetMatcher.comparator("district", false)).map(SheetRow::id))
                .containsExactly(6L, 5L, 3L, 1L, 4L, 2L);
        assertThat(rows.stream().sorted(SheetMatcher.comparator("district", true)).map(SheetRow::id))
                .containsExactly(4L, 2L, 1L, 3L, 5L, 6L);
    }

    private static SheetRow row(long id, String region, String district) {
        return new SheetRow(id, null, "NEW", null, null, "가상", null, null, region, district,
                null, null, null, null, null, null, null, null, null, "", null,
                List.of(), 1L, false, null, null, null, null);
    }
}
