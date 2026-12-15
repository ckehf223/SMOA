package com.smoa.callingsheet;

/** 메모리 저장소도 DB와 같이 현재 콜링 원본에서 결과를 계산한다. 저장된 기존 결과는 보존한다. */
public interface CallingSheetResultProjection {
    SheetRow project(SheetRow row, ScopeSpec scope);

    /** Called inside the sheet transaction before observing canonical versions for a manual edit. */
    default void lockForManualWrite() {}

    /** Server-only versions observed when a coordinator explicitly edits the sheet result. */
    default java.util.Map<String, Long> snapshot(SheetRow row, ScopeSpec scope) {
        return java.util.Map.of();
    }
}
