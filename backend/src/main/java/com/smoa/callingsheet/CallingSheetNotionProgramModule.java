package com.smoa.callingsheet;

import java.util.Set;

import org.springframework.stereotype.Component;

import com.smoa.module.ProgramModule;

/** 콜링시트와 같은 업무 자료를 사용하되 메뉴와 권한은 독립적인 노션 보기 모듈. */
@Component
public class CallingSheetNotionProgramModule implements ProgramModule {

    public static final String PROGRAM_ID = "callingSheetNotion";
    public static final String MODULE_ID = PROGRAM_ID;

    @Override
    public String id() {
        return MODULE_ID;
    }

    @Override
    public String title() {
        return "콜링시트(노션)";
    }

    @Override
    public Set<String> defaultProgramIds() {
        return Set.of(PROGRAM_ID);
    }

    @Override
    public Set<String> connectedProgramIds() {
        return Set.of(PROGRAM_ID);
    }

    @Override
    public String frontendScript() {
        return "/assets/modules/calling-sheet-notion.js";
    }

    @Override
    public String mapperNamespace() {
        return "com.smoa.callingsheet.persistence.CallingSheetMapper";
    }
}
