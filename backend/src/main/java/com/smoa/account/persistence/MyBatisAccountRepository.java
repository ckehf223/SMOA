package com.smoa.account.persistence;

import java.util.List;
import java.util.Optional;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.account.Account;
import com.smoa.audit.AuditStamp;
import com.smoa.account.AccountRepository;

/** local/prod 저장소 어댑터. SQL 은 mapper XML 에 있으며 이 클래스는 행 ↔ 도메인 변환만 한다. */
@Repository
@Profile({"local", "prod"})
public class MyBatisAccountRepository implements AccountRepository {

    private final AccountMapper mapper;

    public MyBatisAccountRepository(AccountMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public Optional<Account> findById(String id) {
        return Optional.ofNullable(mapper.selectAccountById(id)).map(MyBatisAccountRepository::toAccount);
    }

    @Override
    public Optional<Account> findByUsernameKey(String usernameKey) {
        return Optional.ofNullable(mapper.selectAccountByUsernameKey(usernameKey))
                .map(MyBatisAccountRepository::toAccount);
    }

    @Override
    public List<Account> findAll() {
        return mapper.selectAllAccounts().stream().map(MyBatisAccountRepository::toAccount).toList();
    }

    @Override
    public long countByPackageId(String packageId) {
        return mapper.countAccountsByPackageId(packageId);
    }

    @Override
    public long countActiveSuperAdmins() {
        return mapper.countActiveSuperAdmins();
    }

    @Override
    public long count() {
        return mapper.countAllAccounts();
    }

    @Override
    public void lockAdminMutation() {
        mapper.lockSuperAdminPackages();
    }

    @Override
    @Transactional
    public void insert(Account account) {
        AccountRow row = toRow(account);
        mapper.insertAccount(row);
        mapper.saveAccountPackages(row);
        saveChangeRequirement(row);
    }

    @Override
    @Transactional
    public void update(Account account) {
        AccountRow row = toRow(account);
        int updated = mapper.updateAccount(row);
        if (updated != 1) {
            throw new IllegalStateException("계정 수정 결과가 1건이 아닙니다: " + updated);
        }
        mapper.saveAccountPackages(row);
        saveChangeRequirement(row);
    }

    @Override
    @Transactional
    public void delete(String id) {
        if (mapper.deleteAccount(id) != 1) throw new IllegalStateException("계정 삭제 결과가 1건이 아닙니다.");
        mapper.clearPasswordChangeRequired(id);
        mapper.clearAccountPackages(id);
    }

    private void saveChangeRequirement(AccountRow row) {
        if (Boolean.TRUE.equals(row.passwordChangeRequired)) mapper.savePasswordChangeRequired(row);
        else mapper.clearPasswordChangeRequired(row.id);
    }

    private static AccountRow toRow(Account a) {
        AccountRow row = new AccountRow();
        row.id = a.id();
        row.username = a.username();
        row.usernameKey = a.usernameKey();
        row.displayName = a.displayName();
        row.packageId = a.packageId();
        try { row.packageIdsJson = new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(a.packageIds()); }
        catch (com.fasterxml.jackson.core.JsonProcessingException e) { throw new IllegalStateException("권한 패키지 저장 형식 오류", e); }
        row.passwordHash = a.passwordHash();
        row.active = a.active();
        row.credentialVersion = a.credentialVersion();
        row.passwordChangeRequired = a.passwordChangeRequired();
        AuditStamp stamp = AuditStamp.current();
        row.sysUserId = stamp.userId();
        row.sysIp = stamp.ip();
        row.sysAt = stamp.utcNow();
        return row;
    }

    private static Account toAccount(AccountRow row) {
        var selected = packageIds(row);
        return new Account(row.id, row.username, row.displayName, selected.getFirst(), row.passwordHash,
                Boolean.TRUE.equals(row.active), row.credentialVersion == null ? 0L : row.credentialVersion,
                Boolean.TRUE.equals(row.passwordChangeRequired), selected);
    }

    private static List<String> packageIds(AccountRow row) {
        if (row.packageIdsJson == null) return List.of(row.packageId);
        try {
            var node = new com.fasterxml.jackson.databind.ObjectMapper().readTree(row.packageIdsJson);
            if (!node.isArray() || node.isEmpty() || node.size() > 64) return List.of(row.packageId);
            var ids = new java.util.ArrayList<String>();
            for (var value : node) {
                if (!value.isTextual() || value.asText().isBlank() || value.asText().length() > 64) return List.of(row.packageId);
                ids.add(value.asText());
            }
            return ids;
        } catch (com.fasterxml.jackson.core.JsonProcessingException e) { return List.of(row.packageId); }
    }
}
