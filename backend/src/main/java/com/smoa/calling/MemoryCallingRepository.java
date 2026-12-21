package com.smoa.calling;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Supplier;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Repository;

import com.smoa.permission.DataScope;

@Repository
@Profile("local-memory")
class MemoryCallingRepository implements CallingRepository {
    private final Map<String, CallingRecord> rows = new java.util.concurrent.ConcurrentHashMap<>();
    private final Map<String, SheetLink> sheetLinks = new java.util.concurrent.ConcurrentHashMap<>();
    private final Map<String, SheetLink> receipts = new java.util.concurrent.ConcurrentHashMap<>();
    private long nextId = 1;

    @Override
    public synchronized List<CallingRecord> select(DataScope scope, Range range, int limit) {
        return rows.values().stream().filter(row -> scope.covers(row.subject().district()))
                .filter(row -> CallingAttempts.inRange(row, range))
                .sorted(CallingAttempts.NEWEST.thenComparing(r -> new java.math.BigInteger(r.id()))).limit(limit).toList();
    }

    @Override
    public synchronized List<Option> options(DataScope scope) {
        return rows.values().stream().filter(row -> scope.covers(row.subject().district()))
                .map(row -> new Option(row.caller(), row.round(), row.outcome().display())).distinct().toList();
    }

    @Override
    public Optional<CallingRecord> find(DataScope scope, String id) {
        return Optional.ofNullable(rows.get(id)).filter(row -> scope.covers(row.subject().district()));
    }

    @Override
    public List<SheetCall> sheetCalls(DataScope scope, List<Long> ids) {
        return sheetLinks.values().stream().filter(link -> ids.contains(link.sheetId()))
                .flatMap(link -> find(scope, link.callingId()).stream().map(row -> new SheetCall(link.sheetId(), row, link.actorId(), null))).toList();
    }

    @Override public Optional<SheetLink> requestReceipt(String id) { return Optional.ofNullable(receipts.get(id)); }
    @Override public Optional<Long> linkedSheet(String id) { return Optional.ofNullable(sheetLinks.get(id)).map(SheetLink::sheetId); }
    @Override public synchronized void linkSheetCall(SheetLink link) {
        if (receipts.containsKey(link.requestId())) throw new IllegalStateException("중복 콜링 요청입니다.");
        sheetLinks.put(link.callingId(), link);
        receipts.put(link.requestId(), link);
    }
    @Override public synchronized void undoSheetLink(String id) {
        SheetLink link = sheetLinks.remove(id);
        if (link != null) receipts.remove(link.requestId());
    }

    @Override
    public void lock() {
    }

    @Override
    public synchronized <T> T serialized(Supplier<T> work) {
        return work.get();
    }

    @Override
    public synchronized <T> T atomic(Supplier<T> work) {
        var beforeRows = new LinkedHashMap<>(rows);
        var beforeLinks = new LinkedHashMap<>(sheetLinks);
        var beforeReceipts = new LinkedHashMap<>(receipts);
        long beforeId = nextId;
        try { return work.get(); }
        catch (RuntimeException | Error failure) {
            rows.clear(); rows.putAll(beforeRows);
            sheetLinks.clear(); sheetLinks.putAll(beforeLinks);
            receipts.clear(); receipts.putAll(beforeReceipts);
            nextId = beforeId;
            throw failure;
        }
    }

    @Override
    public synchronized String insert(CallingRecord record) {
        String id = Long.toString(nextId++);
        rows.put(id, record.identity(id, 1));
        return id;
    }

    @Override
    public synchronized boolean update(DataScope scope, CallingRecord record, boolean replaceSubject) {
        var before = find(scope, record.id()).orElse(null);
        if (before == null || before.rowVersion() != record.rowVersion()) return false;
        rows.put(record.id(), record.identity(record.id(), record.rowVersion() + 1));
        return true;
    }

    @Override
    public synchronized boolean delete(DataScope scope, CallingRecord record) {
        var before = find(scope, record.id()).orElse(null);
        if (before == null || before.rowVersion() != record.rowVersion()) return false;
        rows.remove(record.id());
        return true;
    }
}
