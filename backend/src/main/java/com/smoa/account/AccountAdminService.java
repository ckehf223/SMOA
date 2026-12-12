package com.smoa.account;

import java.util.List;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import com.smoa.access.AccessGrant;
import com.smoa.common.ApiException;
import com.smoa.permission.AdminMutationLock;
import com.smoa.permission.PackageRepository;
import com.smoa.permission.PermissionPackage;

/**
 * 계정 관리(총관리자 전용). 회원가입은 없다. 모든 변경 메서드는 호출자(actor)가 총관리자인지 다시 확인한다.
 * 계정은 권한 패키지를 하나 이상 연결하며 직접 권한·범위·직책은 없다. 미존재/비활성 패키지는 새로 할당할 수 없다.
 * 마지막 활성 총관리자는 비활성화하거나 다른 패키지로 옮길 수 없다. 비밀번호는 응답·로그에 남기지 않는다.
 */
@Service
public class AccountAdminService {

    public static final String INITIAL_PASSWORD = "kd12000@";

    private static final Logger log = LoggerFactory.getLogger(AccountAdminService.class);

    public record CreateCommand(String username, String displayName, String password, String packageId, Boolean active,
            List<String> packageIds) {
        public CreateCommand(String username, String displayName, String password, String packageId, Boolean active) {
            this(username, displayName, password, packageId, active, null);
        }
        @Override public String toString() { return "CreateCommand[credentials=redacted]"; }
    }

    /** null 인 필드는 변경하지 않는다. username 은 수정할 수 없다. */
    public record UpdateCommand(String displayName, Boolean active, String packageId, List<String> packageIds) {
        public UpdateCommand(String displayName, Boolean active, String packageId) {
            this(displayName, active, packageId, null);
        }
    }

    private final AccountRepository repository;
    private final PackageRepository packages;
    private final PasswordEncoder encoder;
    private final AdminMutationLock lock;

    public AccountAdminService(AccountRepository repository, PackageRepository packages, PasswordEncoder encoder,
            AdminMutationLock lock) {
        this.repository = repository;
        this.packages = packages;
        this.encoder = encoder;
        this.lock = lock;
    }

    public List<Account> list(AccessGrant actor) {
        requireSuperAdmin(actor);
        return repository.findAll();
    }

    public Account get(AccessGrant actor, String id) {
        requireSuperAdmin(actor);
        return repository.findById(id).orElseThrow(() -> ApiException.notFound("계정을 찾을 수 없습니다."));
    }

    public Account create(AccessGrant actor, CreateCommand cmd) {
        requireSuperAdmin(actor);
        Account created = createInternal(cmd);
        log.info("계정 생성 actor={} target={} packageId={}", actor.accountId(), created.id(), created.packageId());
        return created;
    }

    /** local-memory 최초 총관리자 초기화용. 계정이 하나도 없을 때만 동작한다. */
    public Account bootstrapSuperAdmin(String username, String password, String systemPackageId) {
        return lock.run(() -> {
            if (!repository.findAll().isEmpty()) {
                throw ApiException.conflict("ALREADY_INITIALIZED", "이미 계정이 있어 최초 총관리자를 만들 수 없습니다.");
            }
            Account created = createUnchecked(new CreateCommand(username, username, password, systemPackageId, true), false);
            log.info("최초 총관리자 생성 target={}", created.id());
            return created;
        });
    }

    public Account update(AccessGrant actor, String id, UpdateCommand cmd) {
        requireSuperAdmin(actor);
        return lock.run(() -> {
            Account target = repository.findById(id).orElseThrow(() -> ApiException.notFound("계정을 찾을 수 없습니다."));
            Account next = target;
            if (cmd.displayName() != null) {
                next = next.withDisplayName(validDisplayName(cmd.displayName()));
            }
            boolean wasSuper = isActiveSuperAdmin(target);
            if (cmd.packageIds() != null || cmd.packageId() != null) {
                List<String> ids = selected(cmd.packageId(), cmd.packageIds());
                for (String packageId : ids) if (!target.packageIds().contains(packageId)) assignable(packageId);
                next = next.withPackageIds(ids);
            }
            if (cmd.active() != null && cmd.active() != target.active()) {
                next = cmd.active() ? next.withActive(true) : next.withActive(false).withBumpedCredentialVersion();
            }
            if (wasSuper && !isActiveSuperAdmin(next) && repository.countActiveSuperAdmins() <= 1) {
                throw ApiException.conflict("LAST_SUPER_ADMIN", "마지막 활성 총관리자는 비활성화하거나 다른 패키지로 옮길 수 없습니다.");
            }
            repository.update(next);
            log.info("계정 수정 actor={} target={}", actor.accountId(), id);
            return next;
        });
    }

    public void delete(AccessGrant actor, String id) {
        requireSuperAdmin(actor);
        lock.run(() -> {
            Account target = repository.findById(id).orElseThrow(() -> ApiException.notFound("계정을 찾을 수 없습니다."));
            if (target.usernameKey().equals("admin"))
                throw ApiException.conflict("ADMIN_ACCOUNT_PROTECTED", "최종 관리자 admin 계정은 삭제할 수 없습니다.");
            if (target.id().equals(actor.accountId()))
                throw ApiException.conflict("SELF_DELETE_FORBIDDEN", "로그인 중인 본인 계정은 삭제할 수 없습니다.");
            if (isActiveSuperAdmin(target) && repository.countActiveSuperAdmins() <= 1)
                throw ApiException.conflict("LAST_SUPER_ADMIN", "마지막 활성 총관리자는 삭제할 수 없습니다.");
            repository.delete(id);
            log.info("계정 삭제 actor={} target={}", actor.accountId(), id);
            return null;
        });
    }

    public void resetPassword(AccessGrant actor, String id) {
        requireSuperAdmin(actor);
        lock.run(() -> {
            Account target = repository.findById(id).orElseThrow(() -> ApiException.notFound("계정을 찾을 수 없습니다."));
            repository.update(target.withPassword(encoder.encode(INITIAL_PASSWORD), true));
            log.info("비밀번호 초기화 actor={} target={}", actor.accountId(), id);
            return null;
        });
    }

    private Account createInternal(CreateCommand cmd) {
        return lock.run(() -> createUnchecked(cmd, true));
    }

    private Account createUnchecked(CreateCommand cmd, boolean requireChange) {
        PasswordPolicy.validateUsername(cmd.username());
        String initialPassword = cmd.password() == null || cmd.password().isBlank() ? INITIAL_PASSWORD : cmd.password();
        PasswordPolicy.validatePassword(INITIAL_PASSWORD.equals(initialPassword) ? null : cmd.username(), initialPassword);
        String displayName = validDisplayName(cmd.displayName());
        List<String> ids = selected(cmd.packageId(), cmd.packageIds());
        ids.forEach(this::assignable);
        if (repository.findByUsernameKey(Account.usernameKey(cmd.username())).isPresent()) {
            throw duplicate();
        }
        Account account = new Account(UUID.randomUUID().toString(), cmd.username(), displayName, ids.getFirst(),
                encoder.encode(initialPassword), cmd.active() == null || cmd.active(), 1L, requireChange, ids);
        try {
            repository.insert(account);
        } catch (DuplicateKeyException e) {
            throw duplicate();
        }
        return account;
    }

    private void assignable(String packageId) {
        PermissionPackage pkg = packages.findById(packageId).orElseThrow(() -> ApiException
                .badRequest("PACKAGE_NOT_FOUND", "존재하지 않는 권한 패키지입니다."));
        if (!pkg.active()) {
            throw ApiException.badRequest("PACKAGE_INACTIVE", "비활성 권한 패키지는 할당할 수 없습니다.");
        }
    }

    private boolean isActiveSuperAdmin(Account account) {
        return account.active() && account.packageIds().stream()
                .anyMatch(id -> packages.findById(id).filter(p -> p.active() && p.superAdmin()).isPresent());
    }

    private static List<String> selected(String legacy, List<String> selected) {
        if (selected == null) selected = legacy == null ? List.of() : List.of(legacy);
        if (selected.isEmpty() || selected.size() > 64 || selected.stream().anyMatch(p -> p == null || p.isBlank() || p.length() > 64))
            throw ApiException.badRequest("PACKAGE_REQUIRED", "권한 패키지를 1~64개 선택해 주세요.");
        var ids = List.copyOf(new java.util.LinkedHashSet<>(selected));
        if (legacy != null && !legacy.equals(ids.getFirst()))
            throw ApiException.badRequest("PACKAGE_CONFLICT", "기본 패키지와 선택한 패키지를 확인해 주세요.");
        return ids;
    }

    private static String validDisplayName(String value) {
        if (value == null || value.isBlank() || value.strip().length() > 50) {
            throw ApiException.badRequest("INVALID_DISPLAY_NAME", "표시명은 1~50자여야 합니다.");
        }
        return value.strip();
    }

    private static ApiException duplicate() {
        return ApiException.conflict("USERNAME_TAKEN", "이미 사용 중인 로그인 ID 입니다.");
    }

    private static void requireSuperAdmin(AccessGrant actor) {
        if (actor == null || !actor.account().active() || !actor.superAdmin()) {
            throw ApiException.forbidden("FORBIDDEN", "총관리자만 계정을 관리할 수 있습니다.");
        }
    }
}
