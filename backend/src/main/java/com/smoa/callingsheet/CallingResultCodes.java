package com.smoa.callingsheet;

import java.util.List;
import com.smoa.reference.ReferenceRepository;

/** CA02는 새 입력에만 적용한다. 저장된 결과와 필터는 과거 표기를 그대로 사용한다. */
public final class CallingResultCodes {
    public static final String GROUP = "CA02";
    public static final String MEETING_CODE = "013";
    public static final String MEETING = "만픽";
    private static final List<String> DEFAULTS = List.of("부재", "거절", "차단", "환비", "거비", "인비",
            "재콜링 요청", "차후 재콜링", "문자티엠", "구역자체콜링", "개인콜링", "기타", MEETING);

    private CallingResultCodes() {}

    static List<String> options(ReferenceRepository reference) {
        var codes = reference.displayCodes(GROUP);
        if (codes.isEmpty()) return DEFAULTS;
        return codes.values().stream().map(String::trim).filter(s -> !s.isEmpty()).distinct().toList();
    }
}
