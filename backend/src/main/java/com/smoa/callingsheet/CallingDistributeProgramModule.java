package com.smoa.callingsheet;

import java.util.Set;

import org.springframework.stereotype.Component;

import com.smoa.module.ProgramModule;

/**
 * 콜링 배분 메뉴. 화면만 독립 메뉴로 두고 자료 조회·담당 지정·결과 저장은 콜링시트 API와 그 권한을 그대로 쓴다.
 * 따라서 이 메뉴 권한만으로는 시트 자료를 읽거나 바꿀 수 없다.
 */
@Component
public class CallingDistributeProgramModule implements ProgramModule {

    public static final String PROGRAM_ID = "callingDistribute";

    @Override public String id() { return PROGRAM_ID; }
    @Override public String title() { return "콜링 배분"; }
    @Override public Set<String> defaultProgramIds() { return Set.of(PROGRAM_ID); }
    @Override public Set<String> connectedProgramIds() { return Set.of(PROGRAM_ID); }
    @Override public String frontendScript() { return "/assets/modules/calling-distribute.js"; }
}
