package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.*;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import com.smoa.dailyevangelism.DailyEvangelismData.*;
import com.smoa.imports.DailySheets;

class WorkbookCodeNamesTest {
    private final WorkbookCodeNames names=new WorkbookCodeNames(group->switch(group) {
        case "AT03"->List.of(new Stage("GC","개척"));
        case "AT02"->List.of(new Stage("ST","노방"));
        case "PS02"->List.of(new Stage("1B","1반"));
        case "PS04"->List.of(new Stage("F","여"));
        case "JD01"->DailyEvangelismRules.STAGES;
        default->List.of();
    });
    @Test void finalizedCommonCodesAndStoredDetailCodesBecomeDisplayNames() {
        var row=new Change(LocalDate.of(2026,12,14),"1","가상대상","NEW",null,"CB",null,"가상인도자","1B",LocalDate.of(2026,12,14),"GC","ST");
        var mapped=names.change(row);
        assertThat(mapped.className()).isEqualTo("1반");assertThat(mapped.type1()).isEqualTo("개척");assertThat(mapped.type2()).isEqualTo("노방");
        assertThat(names.details(Map.of("성별","F","반","1B","상담사","가상교사")))
                .containsEntry("성별","여").containsEntry("반","1반").containsEntry("상담사","가상교사");
    }
    @Test void importedWorkbookRowsResolveTheSameCodesWithoutChangingFreeTextOrDates() {
        var row=new DailySheets.Entry("업데이트",2,"3지역","1구역",Map.of(DailySheets.FIRST,"GC",DailySheets.SECOND,"ST",
                "성별","F","반","1B","단계","SC","도구","가상도구","신카접수","2026-12-14"));
        var mapped=names.entry(row);
        assertThat(mapped.get(DailySheets.FIRST)).isEqualTo("개척");assertThat(mapped.get(DailySheets.SECOND)).isEqualTo("노방");
        assertThat(mapped.get("성별")).isEqualTo("여");assertThat(mapped.get("반")).isEqualTo("1반");assertThat(mapped.get("단계")).isEqualTo("신카접수");
        assertThat(mapped.get("도구")).isEqualTo("가상도구");assertThat(mapped.get("신카접수")).isEqualTo("2026-12-14");
        assertThat(names.entry(mapped)).isEqualTo(mapped);
    }
    @Test void emptyPlaceholdersAndUnknownMachineCodesAreBlankWhileLegacyKoreanNamesStayReadable() {
        for(String value:List.of("-","미입력","null","UNKNOWN","999"))assertThat(names.value("AT02",value)).isEmpty();
        assertThat(names.value("AT02",null)).isEmpty();assertThat(names.value("AT02","온라인")).isEqualTo("온라인");
        assertThat(names.value("PS02","1반")).isEqualTo("1반");
        assertThat(names.value("PS02","1")).isEqualTo("1");assertThat(names.value("PS02","001")).isEmpty();
    }
}
