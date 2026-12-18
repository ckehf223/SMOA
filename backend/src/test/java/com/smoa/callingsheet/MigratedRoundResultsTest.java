package com.smoa.callingsheet;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;

class MigratedRoundResultsTest {
    @Test
    void readsOnlyValidRoundsFromTheNotionMarker() {
        String source = "{\"v\":1,\"f\":{\"_notionEdits\":{\"v\":1},\"_notionRounds\":{\"v\":1,\"r\":{\"1\":\"부재\",\"3\":\" 거절 \",\"9\":\"x\",\"2\":\"\"}}}}";
        assertThat(MigratedRoundResults.read(source)).isEqualTo(Map.of("1", "부재", "3", "거절"));
    }

    @Test
    void ignoresMissingWrongVersionOrBrokenSource() {
        assertThat(MigratedRoundResults.read(null)).isEmpty();
        assertThat(MigratedRoundResults.read("{\"f\":{\"_notionRounds\":{\"v\":2,\"r\":{\"1\":\"부재\"}}}}")).isEmpty();
        assertThat(MigratedRoundResults.read("not json")).isEmpty();
    }
}
