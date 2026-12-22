package com.smoa.callingsheet;

import java.util.Set;

import org.springframework.stereotype.Component;

import com.smoa.module.ProgramModule;

/** 콜링팀장용 배분 메뉴. 콜링시트와 같은 보기·필터 화면에서 대상을 골라 콜링자에게 차수 담당을 나눈다. */
@Component
public class CallingAssignProgramModule implements ProgramModule {
    public static final String PROGRAM_ID = "callingAssign";

    @Override public String id() { return PROGRAM_ID; }
    @Override public String title() { return "콜링 배분 관리"; }
    @Override public Set<String> defaultProgramIds() { return Set.of(PROGRAM_ID); }
    @Override public Set<String> connectedProgramIds() { return Set.of(PROGRAM_ID); }
    @Override public String frontendScript() { return "/assets/modules/calling-assign.js"; }
}
