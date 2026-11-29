package com.smoa.organization;

import java.util.Arrays;
import java.util.Map;

enum GoalStage {
    CB("찾B"), MP("만픽"), CA("찾A"), HB("합B"), HA("합A"), YD("영따"), BS("복음방 신규"), SC("신카접수"), SD("센터등록");

    static final long MAX_TARGET = 9_999_999_999_999L;
    final String label;

    GoalStage(String label) {
        this.label = label;
    }

    static GoalStage forCode(String code) {
        return Arrays.stream(values()).filter(stage -> stage.name().equals(code)).findFirst().orElse(null);
    }

    Long target(Map<String, Object> period) {
        return period.get(name()) instanceof Number number ? number.longValue() : null;
    }
}
