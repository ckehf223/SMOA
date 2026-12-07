package com.smoa.intake;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;

/** Submission-day Korean age; raw birth answers remain in the encrypted application. */
record YeobeakAge(String birthDate, String personAge, String displayAge) {
    private static final ZoneId KOREA=ZoneId.of("Asia/Seoul");
    private static final YeobeakAge UNKNOWN=new YeobeakAge(null,null,null);
    static YeobeakAge parse(String answer,Instant submittedAt) {
        if(submittedAt==null)return UNKNOWN;
        var parsed=AgeAnswer.parse(answer,LocalDate.ofInstant(submittedAt,KOREA));
        if(parsed.koreanAge()==null)return UNKNOWN;
        String age=parsed.koreanAge().toString();
        return new YeobeakAge(parsed.birthDate()==null?null:parsed.birthDate().format(DateTimeFormatter.BASIC_ISO_DATE),age,age+"세");
    }
}
