package com.smoa.calling;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.function.Supplier;

import com.smoa.calling.CallingRecord.Round;
import com.smoa.calling.CallingRecord.Subject;
import com.smoa.permission.DataScope;

interface CallingRepository {
    record SheetLink(long sheetId, String callingId, String requestId, String actorId, String requestHash) {}
    record SheetCall(long sheetId, CallingRecord record, String actorId, String callerEmployeeId) {}

    List<SheetCall> sheetCalls(DataScope scope, List<Long> sheetIds);
    Optional<SheetLink> requestReceipt(String requestId);
    Optional<Long> linkedSheet(String callingId);
    void linkSheetCall(SheetLink link);
    default void undoSheetLink(String callingId) { throw new UnsupportedOperationException(); }
    record Range(LocalDate from, LocalDate to, String regionCode, String districtCode) {
    }

    record Option(String caller, Round round, String result) {
    }

    List<CallingRecord> select(DataScope scope, Range range, int limit);
    List<Option> options(DataScope scope);
    Optional<CallingRecord> find(DataScope scope, String id);
    void lock();
    String insert(CallingRecord record);
    boolean update(DataScope scope, CallingRecord record, boolean replaceSubject);
    boolean delete(DataScope scope, CallingRecord record);

    default boolean usesCanonicalSchema() {
        return false;
    }

    default List<Subject> subjects(DataScope scope, String id, String query, LocalDate day, int limit) {
        throw new UnsupportedOperationException();
    }

    default int weekStart() {
        return 0;
    }

    /** MariaDB serializes with a transaction-held lock. Memory uses the repository's monitor. */
    default <T> T serialized(Supplier<T> work) {
        return work.get();
    }

    /** Database writes use UnitOfWork; the memory preview snapshots its calling rows. */
    default <T> T atomic(Supplier<T> work) { return work.get(); }
}
