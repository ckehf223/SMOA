package com.smoa.callingsheet;

/** 메모리 저장소도 DB와 같이 현재 콜링 원본에서 결과를 계산한다. 저장된 기존 결과는 보존한다. */
public interface CallingSheetResultProjection {
    SheetRow project(SheetRow row, ScopeSpec scope);
}
