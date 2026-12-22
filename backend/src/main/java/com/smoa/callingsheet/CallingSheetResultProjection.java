package com.smoa.callingsheet;

import java.util.List;
import java.util.Map;
import com.smoa.access.AccessGrant;

/** 메모리 저장소도 DB와 같이 현재 콜링 원본에서 결과를 계산한다. 저장된 기존 결과는 보존한다. */
public interface CallingSheetResultProjection {
    SheetRow project(SheetRow row, ScopeSpec scope);

    /** Attach only details belonging to the visible canonical call records. */
    default void enrich(AccessGrant grant, List<Map<String,Object>> items, List<SheetRow> rows) {}

    boolean hasRoundResults(SheetRow row, ScopeSpec scope, List<String> codes);

    /** Called inside the sheet transaction before observing canonical versions for a manual edit. */
    default void lockForManualWrite() {}

    /** Server-only versions observed when a coordinator explicitly edits the sheet result. */
    default Map<String, Long> snapshot(SheetRow row, ScopeSpec scope) {
        return Map.of();
    }
}
