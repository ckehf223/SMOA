package com.smoa.access;

import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.springframework.stereotype.Service;

import com.smoa.account.Account;
import com.smoa.common.ApiException;
import com.smoa.permission.ActionPermission;
import com.smoa.permission.DataScope;
import com.smoa.permission.PackageRepository;
import com.smoa.permission.PermissionPackage;
import com.smoa.program.Program;
import com.smoa.program.ProgramAction;
import com.smoa.program.ProgramRepository;

/**
 * 권한 판정의 단일 지점. 연결된 활성 패키지의 화면·동작 권한과 해당 동작의 범위를 각각 합산한다.
 * 총관리자 여부는 패키지 이름이 아니라 보호된 superAdmin 속성으로 판단한다.
 * 패키지·프로그램 변경은 이 서비스가 매 요청 다시 계산하므로 다음 요청부터 반영된다.
 */
@Service
public class AccessService {

    private final PackageRepository packages;
    private final ProgramRepository programs;

    public AccessService(PackageRepository packages, ProgramRepository programs) {
        this.packages = packages;
        this.programs = programs;
    }

    public AccessGrant resolve(Account account) {
        List<PermissionPackage> selected = account.active() ? account.packageIds().stream()
                .map(packages::findById).flatMap(Optional::stream).filter(PermissionPackage::active).toList() : List.of();
        if (selected.isEmpty()) {
            return new AccessGrant(account, account.packageId(), "", false, false, Map.of(),
                    Map.of(), DataScope.none());
        }
        boolean superAdmin = selected.stream().anyMatch(PermissionPackage::superAdmin);
        Map<String, ActionPermission> effective = new LinkedHashMap<>();
        Map<String, Program> visible = new LinkedHashMap<>();
        Map<String, Map<ProgramAction, DataScope>> scopes = new LinkedHashMap<>();
        for (Program program : programs.findAll()) {
            if (!program.active()) {
                continue;
            }
            if (!superAdmin && program.superAdminOnly()) {
                continue;
            }
            ActionPermission permission = ActionPermission.NONE;
            Map<ProgramAction, DataScope> programScopes = new java.util.EnumMap<>(ProgramAction.class);
            for (PermissionPackage pkg : selected) {
                ActionPermission stored = pkg.superAdmin() ? ActionPermission.full(program)
                        : pkg.permissions().getOrDefault(program.programId(), ActionPermission.NONE).normalizedFor(program);
                permission = new ActionPermission(permission.access() || stored.access(), permission.read() || stored.read(),
                        permission.write() || stored.write(), permission.export() || stored.export());
                for (ProgramAction action : ProgramAction.values()) if (stored.allows(action))
                    programScopes.merge(action, pkg.superAdmin() ? DataScope.all() : pkg.scope(), AccessService::union);
            }
            if (permission.access()) {
                effective.put(program.programId(), permission);
                visible.put(program.programId(), program);
                scopes.put(program.programId(), programScopes);
            }
        }
        DataScope scope = scopes.values().stream().map(s -> s.getOrDefault(ProgramAction.READ, DataScope.none()))
                .reduce(DataScope.none(), AccessService::union);
        String names = selected.stream().map(PermissionPackage::name).collect(java.util.stream.Collectors.joining(", "));
        return new AccessGrant(account, account.packageId(), names, true, superAdmin, effective, visible, scope, scopes);
    }

    private static DataScope union(DataScope first, DataScope second) {
        if (first.unrestricted() || second.unrestricted()) return DataScope.all();
        var districts = new java.util.HashSet<>(first.districts()); districts.addAll(second.districts());
        return first.type() == com.smoa.permission.ScopeType.ALL || second.type() == com.smoa.permission.ScopeType.ALL
                ? DataScope.allListed(districts) : DataScope.org(districts);
    }

    /** 서비스 계층 이중 확인용. 거부 시 403. */
    public void require(AccessGrant grant, String programId, ProgramAction action) {
        if (!grant.canAll(programId, ProgramAction.ACCESS, ProgramAction.READ, action)) {
            throw ApiException.forbidden("FORBIDDEN", "이 기능에 대한 권한이 없습니다.");
        }
    }

    /** 접근 가능한 프로그램(메뉴). 정렬 순서(sortOrder, programId). */
    public List<Program> menu(AccessGrant grant) {
        return grant.programs().values().stream()
                .sorted(Comparator.comparingInt(Program::sortOrder).thenComparing(Program::programId)).toList();
    }
}
