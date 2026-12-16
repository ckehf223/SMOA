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

    private CallingSheetAccess() {}

    public static AccessGrant forRequest(AccessGrant grant, HttpServletRequest request) {
        var target = ProgramAuthorizationManagers.programRequest(request);
        if (target == null || !(CallingSheetService.PROGRAM_ID.equals(target.programId())
                || NOTION_PROGRAM.equals(target.programId()))
                || !grant.canAll(target.programId(), ProgramAction.ACCESS, ProgramAction.READ, target.action())) {
            throw ApiException.forbidden("ACCESS_DENIED", "이 콜링시트 메뉴의 권한이 필요합니다.");
        }
        // Bind again at the controller boundary, using exactly the URL action
        // selected by the security filter (including export and write helpers).
        var bound = grant.forProgram(target.programId(), target.action());
        if (CallingSheetService.PROGRAM_ID.equals(target.programId())) return bound;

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

    /** Only the HTTP delegation carries this alias; raw permissions never select edit policy. */
    public static boolean notion(AccessGrant grant) {
        var program = grant.programs().get(CallingSheetService.PROGRAM_ID);
        return program != null && NOTION_PROGRAM.equals(program.programId());
    }
}
