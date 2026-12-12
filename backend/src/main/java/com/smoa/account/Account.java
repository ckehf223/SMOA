package com.smoa.account;

import java.util.Locale;
import java.util.List;
import java.util.LinkedHashSet;
import java.util.Objects;

/**
 * 계정 도메인. 권한은 packageIds가 가리키는 패키지에서만 온다(계정에 직접 권한·범위·직책 없음).
 * packageId는 기존 저장소와 API를 위한 첫 패키지이며, 추가 패키지는 별도로 보관한다.
 * passwordHash 는 BCrypt 해시이며 어떤 응답·로그에도 포함하지 않는다(toString 에서도 제외).
 * credentialVersion 은 비밀번호 초기화·비활성화 때 올라가며, 이미 로그인한 세션은 값이 다르면 무효가 된다.
 */
public record Account(
        String id,
        String username,
        String displayName,
        String packageId,
        String passwordHash,
        boolean active,
        long credentialVersion,
        boolean passwordChangeRequired,
        List<String> packageIds) {

    public Account(String id, String username, String displayName, String packageId, String passwordHash,
            boolean active, long credentialVersion, boolean passwordChangeRequired) {
        this(id, username, displayName, packageId, passwordHash, active, credentialVersion, passwordChangeRequired,
                List.of(packageId));
    }

    public Account(String id, String username, String displayName, String packageId, String passwordHash,
            boolean active, long credentialVersion) {
        this(id, username, displayName, packageId, passwordHash, active, credentialVersion, false);
    }

    public Account {
        Objects.requireNonNull(id, "id");
        Objects.requireNonNull(username, "username");
        Objects.requireNonNull(displayName, "displayName");
        Objects.requireNonNull(packageId, "packageId");
        Objects.requireNonNull(passwordHash, "passwordHash");
        LinkedHashSet<String> selected = new LinkedHashSet<>();
        selected.add(packageId);
        if (packageIds != null) selected.addAll(packageIds);
        if (selected.stream().anyMatch(p -> p == null || p.isBlank()) || selected.size() > 64)
            throw new IllegalArgumentException("권한 패키지는 1~64개여야 합니다.");
        packageIds = List.copyOf(selected);
    }

    public static String usernameKey(String username) {
        return username.trim().toLowerCase(Locale.ROOT);
    }

    public String usernameKey() {
        return usernameKey(username);
    }

    public Account withDisplayName(String value) {
        return new Account(id, username, value, packageId, passwordHash, active, credentialVersion, passwordChangeRequired, packageIds);
    }

    public Account withActive(boolean value) {
        return new Account(id, username, displayName, packageId, passwordHash, value, credentialVersion, passwordChangeRequired, packageIds);
    }

    public Account withPackageId(String value) {
        return new Account(id, username, displayName, value, passwordHash, active, credentialVersion, passwordChangeRequired);
    }

    public Account withPackageIds(List<String> values) {
        if (values == null || values.isEmpty()) throw new IllegalArgumentException("권한 패키지를 선택해야 합니다.");
        return new Account(id, username, displayName, values.getFirst(), passwordHash, active, credentialVersion,
                passwordChangeRequired, values);
    }

    public Account withPassword(String newHash) {
        return withPassword(newHash, false);
    }

    public Account withPassword(String newHash, boolean requireChange) {
        return new Account(id, username, displayName, packageId, newHash, active, credentialVersion + 1, requireChange, packageIds);
    }

    /** 세션 무효화만 필요할 때(비활성화 등). */
    public Account withBumpedCredentialVersion() {
        return new Account(id, username, displayName, packageId, passwordHash, active, credentialVersion + 1, passwordChangeRequired, packageIds);
    }

    @Override
    public String toString() {
        return "Account[id=" + id + ", packageId=" + packageId + ", active=" + active + "]";
    }
}
