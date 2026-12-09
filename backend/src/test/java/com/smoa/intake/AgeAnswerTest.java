package com.smoa.intake;

import static org.assertj.core.api.Assertions.assertThat;
import java.time.LocalDate;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class AgeAnswerTest {
    @ParameterizedTest
    @CsvSource(value={"04.02,2004,23", "04.02.,2004,23", "04/2,2004,23", "2004.02,2004,23", "99.02,1999,28",
            "04년2월,2004,23", "04.13,NULL,NULL", "04.02.30,NULL,NULL", "나중에 확인,NULL,NULL", "010-0000-1234,NULL,NULL"},nullValues="NULL")
    void partialBirthAnswersSupplyOnlyTheYear(String raw,Integer year,Integer age) {
        var value=AgeAnswer.parse(raw,LocalDate.of(2026,12,8));
        assertThat(value.birthYear()).isEqualTo(year);assertThat(value.koreanAge()).isEqualTo(age);
        assertThat(value.birthDate()).isNull();
    }
}
