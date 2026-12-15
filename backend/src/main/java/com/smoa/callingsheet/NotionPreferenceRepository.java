package com.smoa.callingsheet;

import java.util.function.Supplier;
import com.smoa.audit.AuditStamp;

/** Library-scoped UI configuration. It never stores worksheet rows or access grants. */
public interface NotionPreferenceRepository {
    String read(String code);
    void save(String code, String value, AuditStamp stamp);
    <T> T serialized(Supplier<T> action);
}
