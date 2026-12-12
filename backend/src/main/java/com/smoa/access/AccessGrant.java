package com.smoa.access;

import java.util.Map;

import com.smoa.account.Account;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.program.Program;
import com.smoa.program.ProgramAction;

/**
 * 요청마다 account → 활성 패키지 → 활성 프로그램 순서로 다시 계산한 유효 권한 스냅샷.
 * permissions 에는 활성 프로그램 중 access 가 있는 것만 들어 있다(이미 프로그램 지원 동작으로 정규화됨).
 * 패키지가 없거나 비활성이면 permissions 는 비고 범위는 배정 0개(거부)다.
 */
public record AccessGrant(
        Account account,
        String packageId,
        String packageName,
        boolean packageActive,
        boolean superAdmin,
        Map<String, ActionPermission> permissions,
        Map<String, Program> programs,
        DataScope scope,
        Map<String, Map<ProgramAction, DataScope>> actionScopes) {

    public AccessGrant(Account account, String packageId, String packageName, boolean packageActive, boolean superAdmin,
            Map<String, ActionPermission> permissions, Map<String, Program> programs, DataScope scope) {
        this(account, packageId, packageName, packageActive, superAdmin, permissions, programs, scope, Map.of());
    }

    public AccessGrant {
        permissions = Map.copyOf(permissions);
        programs = Map.copyOf(programs);
        actionScopes = actionScopes == null ? Map.of() : actionScopes.entrySet().stream()
                .collect(java.util.stream.Collectors.toUnmodifiableMap(Map.Entry::getKey, e -> Map.copyOf(e.getValue())));
    }

    public boolean can(String programId, ProgramAction action) {
        ActionPermission p = permissions.get(programId);
        return p != null && p.allows(action);
    }

    public boolean canAll(String programId, ProgramAction... actions) {
        for (ProgramAction action : actions) {
            if (!can(programId, action)) {
                return false;
            }
        }
        return true;
    }

    public String accountId() {
        return account.id();
    }

    public DataScope scopeFor(String programId, ProgramAction action) {
        if (!can(programId, action)) return DataScope.none();
        if (actionScopes.isEmpty()) return scope;
        return actionScopes.getOrDefault(programId, Map.of()).getOrDefault(action, DataScope.none());
    }

    /** HTTP 경계에서 요청 화면·동작의 범위만 기존 업무 서비스에 전달한다. */
    public AccessGrant forProgram(String programId, ProgramAction action) {
        return new AccessGrant(account, packageId, packageName, packageActive, superAdmin, permissions, programs,
                scopeFor(programId, action), actionScopes);
    }

    /** 여러 화면의 권한을 함께 요구하는 업무는 각각 허용한 구역의 교집합에서만 실행한다. */
    public AccessGrant restrictedTo(String programId, ProgramAction action) {
        DataScope other = scopeFor(programId, action);
        DataScope intersection;
        if (scope.unrestricted()) intersection = other;
        else if (other.unrestricted()) intersection = scope;
        else {
            var common = new java.util.HashSet<>(scope.districts()); common.retainAll(other.districts());
            intersection = scope.type() == com.smoa.permission.ScopeType.ALL && other.type() == com.smoa.permission.ScopeType.ALL
                    ? DataScope.allListed(common) : DataScope.org(common);
        }
        return new AccessGrant(account, packageId, packageName, packageActive, superAdmin, permissions, programs,
                intersection, actionScopes);
    }
}
