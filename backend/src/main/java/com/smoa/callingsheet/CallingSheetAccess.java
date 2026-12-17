package com.smoa.callingsheet;

import java.util.LinkedHashMap;
import java.util.Map;

import com.smoa.access.AccessGrant;
import com.smoa.common.ApiException;
import com.smoa.permission.DataScope;
import com.smoa.program.ProgramAction;
import com.smoa.security.ProgramAuthorizationManagers;

import jakarta.servlet.http.HttpServletRequest;

/** HTTP-only delegation to the shared sheet service; never changes account permissions. */
public final class CallingSheetAccess {
    public static final String NOTION_PROGRAM = CallingSheetNotionProgramModule.PROGRAM_ID;
    public static final String DISTRIBUTE_PROGRAM = CallingDistributeProgramModule.PROGRAM_ID;
    public static final String ASSIGN_PROGRAM = CallingAssignProgramModule.PROGRAM_ID;
    private static final String MANAGE_PROGRAM = "callingManage";

    private CallingSheetAccess() {}

    public static AccessGrant forRequest(AccessGrant grant, HttpServletRequest request) {
        var target = ProgramAuthorizationManagers.programRequest(request);
        if (target == null || !(CallingSheetService.PROGRAM_ID.equals(target.programId())
                || NOTION_PROGRAM.equals(target.programId()) || ASSIGN_PROGRAM.equals(target.programId()))
                || !grant.canAll(target.programId(), ProgramAction.ACCESS, ProgramAction.READ, target.action())) {
            throw ApiException.forbidden("ACCESS_DENIED", "이 콜링시트 메뉴의 권한이 필요합니다.");
        }
        // Bind again at the controller boundary, using exactly the URL action
        // selected by the security filter (including export and write helpers).
        var bound = grant.forProgram(target.programId(), target.action());
        if (CallingSheetService.PROGRAM_ID.equals(target.programId())) return bound;
        // 콜링 배분하기: 콜링시트(노션)와 같은 화면을 이 메뉴의 권한·구역만으로 쓴다.
        // 차수 결과 저장도 이 메뉴 권한으로 하도록 콜링 관리 권한까지 이 요청 안에서만 대체한다.
        if (ASSIGN_PROGRAM.equals(target.programId()))
            return substitute(bound, ASSIGN_PROGRAM, CallingSheetService.PROGRAM_ID, NOTION_PROGRAM, MANAGE_PROGRAM);

        // Replace, never combine with the original menu's permissions/scopes.
        // Other programs, especially callingManage, retain their original grants.
        var permissions = new LinkedHashMap<>(bound.permissions());
        permissions.put(CallingSheetService.PROGRAM_ID, bound.permissions().get(NOTION_PROGRAM));
        var scopes = new LinkedHashMap<String, Map<ProgramAction, DataScope>>(bound.actionScopes());
        if (!scopes.isEmpty()) {
            scopes.put(CallingSheetService.PROGRAM_ID, bound.actionScopes().getOrDefault(NOTION_PROGRAM, Map.of()));
        }
        var programs = new LinkedHashMap<>(bound.programs());
        programs.put(CallingSheetService.PROGRAM_ID, bound.programs().get(NOTION_PROGRAM));
        return new AccessGrant(bound.account(), bound.packageId(), bound.packageName(), bound.packageActive(),
                bound.superAdmin(), permissions, programs, bound.scope(), scopes);
    }

    /**
     * 콜링 배분 메뉴 요청: 그 메뉴의 권한·구역만으로 시트 조회, 차수 담당, 차수 결과 저장을 하도록
     * 이 요청 안에서만 콜링시트·콜링 관리 권한을 배분 메뉴 권한으로 대체한다(합치지 않는다).
     * 허용 경로는 {@link CallingDistributeController} 가 정하며 내보내기는 없다.
     */
    public static AccessGrant forDistribute(AccessGrant grant, HttpServletRequest request) {
        var target = ProgramAuthorizationManagers.programRequest(request);
        if (target == null || !DISTRIBUTE_PROGRAM.equals(target.programId()) || target.action() == ProgramAction.EXPORT
                || !grant.canAll(DISTRIBUTE_PROGRAM, ProgramAction.ACCESS, ProgramAction.READ, target.action())) {
            throw ApiException.forbidden("ACCESS_DENIED", "콜링 배분 메뉴의 권한이 필요합니다.");
        }
        return substitute(grant.forProgram(DISTRIBUTE_PROGRAM, target.action()), DISTRIBUTE_PROGRAM,
                CallingSheetService.PROGRAM_ID, NOTION_PROGRAM, MANAGE_PROGRAM);
    }

    /** 요청한 메뉴의 권한·프로그램·구역으로 다른 메뉴 항목을 바꾼다(합치지 않는다). 계정 권한은 바꾸지 않는다. */
    private static AccessGrant substitute(AccessGrant bound, String source, String... replaced) {
        var permission = bound.permissions().get(source);
        var program = bound.programs().get(source);
        var ownScopes = bound.actionScopes().getOrDefault(source, Map.of());
        var permissions = new LinkedHashMap<>(bound.permissions());
        var programs = new LinkedHashMap<>(bound.programs());
        var scopes = new LinkedHashMap<String, Map<ProgramAction, DataScope>>(bound.actionScopes());
        for (String id : replaced) {
            permissions.put(id, permission);
            programs.put(id, program);
            if (!scopes.isEmpty()) scopes.put(id, ownScopes);
        }
        return new AccessGrant(bound.account(), bound.packageId(), bound.packageName(), bound.packageActive(),
                bound.superAdmin(), permissions, programs, bound.scope(), scopes);
    }

    /** Only the HTTP delegation carries this alias; raw permissions never select edit policy. */
    public static boolean notion(AccessGrant grant) {
        var program = grant.programs().get(CallingSheetService.PROGRAM_ID);
        return program != null && (NOTION_PROGRAM.equals(program.programId())
                || DISTRIBUTE_PROGRAM.equals(program.programId()) || ASSIGN_PROGRAM.equals(program.programId()));
    }
}
