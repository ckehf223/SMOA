package com.smoa.callingsheet.memory;

import java.util.HashMap;
import java.util.Map;
import java.util.function.Supplier;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Repository;
import com.smoa.audit.AuditStamp;
import com.smoa.callingsheet.NotionPreferenceRepository;

@Repository
@Profile("local-memory")
public class MemoryNotionPreferenceRepository implements NotionPreferenceRepository {
    private final Map<String,String> values = new HashMap<>();
    @Override public synchronized String read(String code) { return values.get(code); }
    @Override public synchronized void save(String code,String value,AuditStamp stamp) { values.put(code,value); }
    @Override public synchronized <T> T serialized(Supplier<T> action) { return action.get(); }
    public synchronized void clear() { values.clear(); }
}
