package com.smoa.callingsheet;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.permission.DistrictKey;

class SheetLocalEditsTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String SOURCE = "{\"v\":1,\"f\":{\"notes\":[\"sealed-original-number\"],"
            + "\"_notionImport\":{\"source\":\"sealed-original-page\",\"duplicateOf\":\"page-77\"},"
            + "\"_dailyDeletion\":{\"status\":\"RESTORED\"},\"_manualCallResult\":{\"v\":1,\"calls\":{\"71\":3}}}}";

    @Test void sheetOverridesLeaveOriginalSourceLinksAndPhysicalSecurityDistrictIntact() throws Exception {
        var original = row(SOURCE);
        var changes = Map.<SheetField,Object>of(SheetField.TARGET_NAME, "가상 표시 이름",
                SheetField.INTRO_NAME, "가상 표시 인도자", SheetField.REGION_CODE, "R2", SheetField.DISTRICT_CODE, "D2",
                SheetField.CONSULT_TOPIC, "", SheetField.AGE_TEXT, "2000년생", SheetField.MANPIK_INFO, "첫 줄\n둘째 줄",
                SheetField.NOTES, "기존 특이사항\n가상 추가");
        String source = SheetLocalEdits.mark(SOURCE, original, changes, false, false, null, null);
        var displayed = SheetLocalEdits.apply(original.with(Map.of(), null, false, null, true, source, 2, "updated"));
        assertThat(displayed.targetName()).isEqualTo("가상 표시 이름");
        assertThat(displayed.introducerName()).isEqualTo("가상 표시 인도자");
        assertThat(displayed.regionCode()).isEqualTo("R2");
        assertThat(displayed.districtCode()).isEqualTo("D2");
        assertThat(displayed.ageText()).isEqualTo("2000년생");
        assertThat(displayed.consultTopic()).isEmpty();
        assertThat(SheetLocalEdits.has(source, "consultTopic")).isTrue();
        assertThat(displayed.manpikInfo()).isEqualTo("첫 줄\n둘째 줄");
        assertThat(displayed.targetId()).isEqualTo(original.targetId());
        assertThat(displayed.introducerId()).isEqualTo(original.introducerId());
        assertThat(displayed.foundDate()).isEqualTo(original.foundDate());
        assertThat(displayed.applicationRemarks()).isEqualTo(original.applicationRemarks());
        assertThat(displayed.notes()).isEqualTo(original.notes() + "\n가상 추가");
        assertThat(original.notes()).isEqualTo("기존 특이사항");
        assertThat(SheetLocalEdits.securityDistrict(displayed)).isEqualTo(new DistrictKey("R1", "D1"));
        var upstreamReassigned = SheetLocalEdits.securitySnapshot(displayed, "R3", "D3");
        assertThat(SheetLocalEdits.securityDistrict(upstreamReassigned)).isEqualTo(new DistrictKey("R3", "D3"));
        assertThat(upstreamReassigned.regionCode()).isEqualTo("R2");
        String movedAgain = SheetLocalEdits.mark(source, displayed,
                Map.of(SheetField.REGION_CODE, "R3", SheetField.DISTRICT_CODE, "D3"), false, false, null, null);
        var after = JSON.readTree(movedAgain).path("f");
        var before = JSON.readTree(SOURCE).path("f");
        for (String key : List.of("notes", "_notionImport", "_dailyDeletion", "_manualCallResult"))
            assertThat(after.path(key)).as(key).isEqualTo(before.path(key));
        assertThat(after.path("_notionEdits").path("originalDistrict").path("regionCode").asText()).isEqualTo("R1");
        assertThat(original.targetName()).isEqualTo("가상 원본 이름");
        assertThat(original.regionCode()).isEqualTo("R1");
    }

    @Test void oldManualStatusRemainsAvailableToOriginalSheetWhileNotionAlwaysUsesAssignedRound() {
        var original = row(SOURCE);
        String marked = SheetLocalEdits.mark(SOURCE, original, Map.of(SheetField.CALL_STATUS, "가상 직접 상태"), false, false, null, null);
        var manual = original.with(Map.of(), null, false, null, true, marked, 2, "updated");
        assertThat(SheetLocalEdits.apply(manual).callStatus()).isEqualTo("가상 직접 상태");
        assertThat(SheetLocalEdits.apply(manual).withNotionStatus().callStatus()).isEqualTo("5차");
        String automatic = SheetLocalEdits.mark(marked, SheetLocalEdits.apply(manual), Map.of(), true, false, null, null);
        var restored = original.with(Map.of(), null, false, null, true, automatic, 3, "updated");
        assertThat(SheetLocalEdits.has(automatic, "callStatus")).isFalse();
        assertThat(SheetLocalEdits.apply(restored).withNotionStatus().callStatus()).isEqualTo("5차");
    }

    @Test void explicitPhoneOverrideAndClearNeverChangeTheImportedContactOrResurrectItsLastFour() throws Exception {
        var original = row(SOURCE);
        String marked = SheetLocalEdits.mark(SOURCE, original, Map.of(), false, true, "sealed-sheet-phone", "9876");
        assertThat(SheetLocalEdits.phoneEdited(marked)).isTrue();
        assertThat(SheetLocalEdits.phoneEnvelope(marked)).isEqualTo("sealed-sheet-phone");
        assertThat(SheetLocalEdits.apply(original.with(Map.of(), null, false, null, true, marked, 2, "updated")).phoneLast4())
                .isEqualTo("9876");
        String cleared = SheetLocalEdits.mark(marked, original, Map.of(), false, true, null, null);
        assertThat(SheetLocalEdits.phoneEdited(cleared)).isTrue();
        assertThat(SheetLocalEdits.phoneEnvelope(cleared)).isNull();
        assertThat(SheetLocalEdits.apply(original.with(Map.of(), null, false, null, true, cleared, 3, "updated")).phoneLast4())
                .isNull();
        assertThat(original.phoneLast4()).isEqualTo("1234");
        assertThat(JSON.readTree(cleared).path("f").path("_notionImport"))
                .isEqualTo(JSON.readTree(SOURCE).path("f").path("_notionImport"));
    }

    @Test void malformedPreservedSourceIsRejectedBeforeAnyReplacementCanBeProduced() {
        for (String source : List.of("broken", "[]", "{\"f\":[]}", "{\"f\":{\"_notionEdits\":[]}}",
                "{\"f\":{\"_notionEdits\":{\"values\":[]}}}"))
            assertThatThrownBy(() -> SheetLocalEdits.mark(source, row(SOURCE),
                    Map.of(SheetField.TARGET_NAME, "가상 변경"), false, false, null, null))
                    .isInstanceOf(com.smoa.common.ApiException.class);
    }

    private static SheetRow row(String source) {
        return new SheetRow(77, 99L, "NEW", "2026-12-10", "부재", "가상 원본 이름", "E1", "가상 원본 인도자",
                "R1", "D1", "남", "20", "가상 원본 거주지", "가상 원본 장소", "기존 특이사항", "원본 주제",
                null, "원본 만픽", null, "", "1234", List.of(new RoundEntry("5", "5차", null, "가상 담당", "E2", null)),
                1, false, "created", "updated", source, "신청서 원본 비고");
    }
}
