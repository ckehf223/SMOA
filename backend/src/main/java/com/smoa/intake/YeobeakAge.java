package com.smoa.intake;

import java.text.Normalizer;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.Period;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.regex.Pattern;

record YeobeakAge(String birthDate, String personAge, String displayAge) {
    private static final ZoneId KOREA = ZoneId.of("Asia/Seoul");
    private static final Pattern DATE_PARTS = Pattern.compile(
            "([0-9]{2}|[0-9]{4})[ ./년-]+([0-9]{1,2})[ ./월-]+([0-9]{1,2})[.일]?");
    private static final Pattern YEAR = Pattern.compile("([0-9]{4})(?:\\s*년(?:생)?)?");
    private static final Pattern AGE = Pattern.compile("(?:만\\s*)?([0-9]{1,3})(?:\\s*[세살])?");
    private static final YeobeakAge UNKNOWN = new YeobeakAge(null, null, null);

    static YeobeakAge parse(String answer, Instant submittedAt) {
        if (answer == null || submittedAt == null) return UNKNOWN;
        String text = Normalizer.normalize(answer, Normalizer.Form.NFKC).strip();
        LocalDate received = LocalDate.ofInstant(submittedAt, KOREA);

        var interpreted=AgeAnswer.parse(answer,received);
        if(interpreted.birthDate()!=null)return fromBirthDate(interpreted.birthDate(),received);
        if(interpreted.birthYear()!=null){int born=interpreted.birthYear();return new YeobeakAge(null,born+"년생","약 "+(received.getYear()-born)+"세");}

        try {
            if (text.matches("[0-9]{8}")) {
                return fromBirthDate(LocalDate.parse(text, DateTimeFormatter.BASIC_ISO_DATE), received);
            }
            var date = DATE_PARTS.matcher(text);
            if (date.matches()) {
                String rawYear = date.group(1);
                int year = Integer.parseInt(rawYear);
                if (rawYear.length() == 2) {
                    int century = received.getYear() / 100 * 100;
                    year += century;
                    if (year > received.getYear()) year -= 100;
                }
                return fromBirthDate(LocalDate.of(year, Integer.parseInt(date.group(2)),
                        Integer.parseInt(date.group(3))), received);
            }
        } catch (DateTimeException ignored) {
            return UNKNOWN;
        }

        var year = YEAR.matcher(text);
        if (year.matches()) {
            int born = Integer.parseInt(year.group(1));
            int approximateAge = received.getYear() - born;
            if (born >= 1900 && plausible(approximateAge)) {
                return new YeobeakAge(null, born + "년생", "약 " + approximateAge + "세");
            }
        }
        var age = AGE.matcher(text);
        if (age.matches()) {
            int years = Integer.parseInt(age.group(1));
            if (plausible(years)) return new YeobeakAge(null, Integer.toString(years), years + "세");
        }
        return UNKNOWN;
    }

    private static YeobeakAge fromBirthDate(LocalDate birth, LocalDate received) {
        int years = Period.between(birth, received).getYears();
        if (birth.getYear() < 1900 || birth.isAfter(received) || !plausible(years)) return UNKNOWN;
        String canonical = birth.format(DateTimeFormatter.BASIC_ISO_DATE);
        return new YeobeakAge(canonical, canonical, years + "세");
    }

    private static boolean plausible(int age) {
        return age >= 0 && age <= 120;
    }
}
