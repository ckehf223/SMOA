package com.smoa.callingsheet;

import static org.assertj.core.api.Assertions.*;
import java.util.Map;
import org.junit.jupiter.api.Test;
import com.fasterxml.jackson.databind.ObjectMapper;

class ManualCallingResultTest {
    @Test void preservesSourceAndOnlyMatchesCanonicalVersionsObservedAtManualEntry() throws Exception {
        String source = "{\"v\":1,\"f\":{\"notes\":[\"sealed-value\"],\"_notionImport\":{\"source\":\"sealed-original\"},\"_dailyDeletion\":{\"status\":\"RESTORED\"}}}";
        String marked = ManualCallingResult.mark(source, Map.of("41", 3L, "42", 1L));
        var tree = new ObjectMapper().readTree(marked);
        assertThat(tree.path("f").path("notes").get(0).asText()).isEqualTo("sealed-value");
        assertThat(tree.path("f").path("_notionImport").path("source").asText()).isEqualTo("sealed-original");
        assertThat(tree.path("f").path("_dailyDeletion").path("status").asText()).isEqualTo("RESTORED");
        assertThat(ManualCallingResult.applies(marked,"41",3)).isTrue();
        assertThat(ManualCallingResult.applies(marked,"41",4)).isFalse();
        assertThat(ManualCallingResult.applies(marked,"43",1)).isFalse();
        String replaced = ManualCallingResult.mark(marked, Map.of("41",4L));
        assertThat(ManualCallingResult.applies(replaced,"41",4)).isTrue();
        assertThat(ManualCallingResult.applies(replaced,"42",1)).isFalse();
    }

    @Test void refusesToOverwriteMalformedSourceAndDoesNotTreatAbsentMarkersAsOverrides() {
        for (String source : new String[]{"broken", "[]", "{\"f\":[]}"})
            assertThatThrownBy(() -> ManualCallingResult.mark(source, Map.of())).hasMessageContaining("원본");
        assertThat(ManualCallingResult.applies(null,"41",1)).isFalse();
        assertThat(ManualCallingResult.applies("{\"v\":1}","41",1)).isFalse();
    }
}
