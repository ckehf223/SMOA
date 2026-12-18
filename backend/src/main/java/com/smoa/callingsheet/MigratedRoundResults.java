package com.smoa.callingsheet;

import java.util.LinkedHashMap;
import java.util.Map;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 노션에서 옮겨 온 차수별 결과(통화 날짜가 없는 이관 자료). 콜링 기록(CALLING)은 만들지 않으므로
 * 콜링 관리·통계에는 잡히지 않고, 콜링시트·콜링 배분에서 그 차수를 끝난 것으로 보이게만 한다.
 * 원본 메타 f._notionRounds = {"v":1,"r":{"1":"부재","3":"거절"}}. 실제 콜링 기록이 있는 차수는 그 기록이 우선한다.
 */
public final class MigratedRoundResults {
    private static final ObjectMapper JSON = new ObjectMapper();
    private MigratedRoundResults() {}

    public static Map<String, String> read(String source) {
        Map<String, String> result = new LinkedHashMap<>();
        if (source == null || source.isBlank()) return result;
        try {
            var marker = JSON.readTree(source).path("f").path("_notionRounds");
            if (marker.path("v").asInt() != 1 || !marker.path("r").isObject()) return result;
            marker.path("r").fields().forEachRemaining(entry -> {
                String code = entry.getKey(), value = entry.getValue().asText("").trim();
                if (code.matches("[1-5]") && !value.isEmpty() && value.length() <= 100) result.put(code, value);
            });
        } catch (java.io.IOException invalid) { /* 읽지 못하면 이관 결과가 없는 것으로 본다 */ }
        return result;
    }
}
