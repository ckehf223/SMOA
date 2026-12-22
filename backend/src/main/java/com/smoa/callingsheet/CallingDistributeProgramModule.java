package com.smoa.callingsheet;

import java.util.Set;

import org.springframework.stereotype.Component;

import com.smoa.module.ProgramModule;

/**
 * 내 콜링은 이 메뉴의 권한과 구역으로 배분 내역을 조회하고 결과를 기록한다.
 */
@Component
public class CallingDistributeProgramModule implements ProgramModule {

    public static final String PROGRAM_ID = "callingDistribute";

    @Override public String id() { return PROGRAM_ID; }
    @Override public String title() { return "내 콜링"; }
    @Override public Set<String> defaultProgramIds() { return Set.of(PROGRAM_ID); }
    @Override public Set<String> connectedProgramIds() { return Set.of(PROGRAM_ID); }
    @Override public String frontendScript() { return "/assets/modules/calling-distribute.js"; }
}
