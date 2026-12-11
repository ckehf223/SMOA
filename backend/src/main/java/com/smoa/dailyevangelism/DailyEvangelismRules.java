package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.List;

import com.smoa.common.ApiException;
import com.smoa.dailyevangelism.DailyEvangelismData.Stage;

final class DailyEvangelismRules {
    static final String PROGRAM = "dailyEvangelism";
    static final List<String> STATUS_NAMES = List.of("적극적 활동자", "전도비 후원자", "소극적 활동자", "비활동자");
    static final List<Stage> STAGES = List.of(new Stage("CB", "찾B"), new Stage("MP", "만픽"), new Stage("CA", "찾A"),
            new Stage("HB", "합B"), new Stage("HA", "합A"), new Stage("YD", "영따"), new Stage("BB", "복B"),
            new Stage("BA", "복A"), new Stage("SC", "신카접수"), new Stage("SD", "센터등록"));
    static final List<Stage> TYPE1 = List.of(new Stage("GC", "개척"), new Stage("JI", "지인"), new Stage("ETC", "기타"));
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    private static final DateTimeFormatter DATABASE_DATE = DateTimeFormatter.BASIC_ISO_DATE;

    private DailyEvangelismRules() {}

    static LocalDate date(String input, boolean todayIfBlank) {
        if (blank(input) && todayIfBlank) return LocalDate.now(SEOUL);
        try {
            LocalDate value = LocalDate.parse(input == null ? "" : input);
            if (value.getYear() >= 1000 && value.getYear() <= 9999) return value;
        } catch (DateTimeParseException ignored) {
        }
        throw ApiException.badRequest("INVALID_REPORT_DATE", "날짜를 확인해 주세요.");
    }

    static LocalDate storedDate(Object value) {
        if (value == null) return null;
        try {
            return LocalDate.parse(value.toString(), DATABASE_DATE);
        } catch (DateTimeParseException ignored) {
            return null;
        }
    }

    static String databaseDate(LocalDate value) {
        return value == null ? null : value.format(DATABASE_DATE);
    }

    static long id(String value) {
        try {
            if (!blank(value) && value.matches("[0-9]{1,19}") && Long.parseLong(value) > 0) {
                return Long.parseLong(value);
            }
        } catch (NumberFormatException ignored) {
        }
        throw ApiException.badRequest("INVALID_REPORT_ID", "구성원 또는 대상자 식별자를 확인해 주세요.");
    }

    static String field(String value, int max, String label, boolean required) {
        String normalized = value == null ? "" : value.strip();
        if ((required && normalized.isEmpty()) || normalized.codePointCount(0, normalized.length()) > max
                || normalized.indexOf('\0') >= 0) {
            throw ApiException.badRequest("INVALID_REPORT_FIELD", label + "을(를) 확인해 주세요.");
        }
        return normalized;
    }

    static String stage(String value, List<Stage> stages) {
        return code(value, stages, "단계", true);
    }

    static List<Stage> reportStages(List<Stage> stages) {
        return stages.stream().filter(stage -> isReportStage(stage.code(), stages)).toList();
    }

    static boolean isReportStage(String stage, List<Stage> stages) {
        if (blank(stage)) return true;
        return !List.of("SC", "SD", "신카접수", "신커접수", "신가접수", "신카", "수강신청서", "수신서", "센터등록")
                .contains(normalized(displayStage(stage, stages)))
                && !List.of("SC", "SD").contains(normalized(stage));
    }

    static String dropReason(String value, boolean required) {
        var reason = field(value, 255, "탈락 사유", required);
        if (reason.codePoints().anyMatch(ch -> ch == '\n' || ch == '\r' || ch == 0x85 || ch == 0x2028 || ch == 0x2029)) {
            throw ApiException.badRequest("INVALID_REPORT_FIELD", "탈락 사유는 한 줄로 입력해 주세요.");
        }
        return reason;
    }

    static String code(String input, List<Stage> options, String label, boolean required) {
        String value = field(input, 30, label, required);
        if (value.isEmpty()) return "";
        String normalized = normalized(value);
        return options.stream().filter(item -> normalized.equals(normalized(item.code()))
                        || normalized.equals(normalized(item.name())))
                .map(Stage::code).findFirst()
                .orElseThrow(() -> ApiException.badRequest("INVALID_REPORT_CODE", "선택한 " + label + "을(를) 확인해 주세요."));
    }

    static String displayStage(String code) {
        return displayStage(code, STAGES);
    }

    static String displayStage(String code, List<Stage> stages) {
        if (code == null) return null;
        if ("NEW".equals(code)) return "접수 대기";
        if ("BS".equals(code)) return "복음방";
        String key = normalized(code);
        return stages.stream().filter(stage -> key.equals(normalized(stage.code())) || key.equals(normalized(stage.name())))
                .map(Stage::name).findFirst().orElse(code);
    }

    static boolean findingStage(String code) {
        return code != null && ("CB".equals(code) || "찾B".equalsIgnoreCase(code));
    }

    static String stageTeacher(String teacher, String stage, List<Stage> stages) {
        if (teacher == null) return null; // Missing fields preserve the current teacher.
        if (blank(stage) || !(List.of("CA","HB","HA","YD","BB","BA","BS","SC","SD").contains(normalized(stage))
                || List.of("찾A","합B","합A","육따","영따","따기","복B","복A","복음방","복신",
                    "신카접수","수강신청서","수신서","센터등록").stream().map(DailyEvangelismRules::normalized)
                    .toList().contains(normalized(displayStage(stage,stages)))))
            throw ApiException.badRequest("INVALID_TEACHER_STAGE","교사명은 찾A 이상 단계변경에서 입력해 주세요.");
        String value = field(teacher,100,"교사명",false);
        if (value.codePoints().anyMatch(Character::isISOControl))
            throw ApiException.badRequest("INVALID_REPORT_FIELD","교사명은 한 줄로 입력해 주세요.");
        return value;
    }

    private static String normalized(String value) {
        return value.replace(" ", "").toUpperCase(java.util.Locale.ROOT);
    }

    static boolean blank(String value) {
        return value == null || value.isBlank();
    }
}
