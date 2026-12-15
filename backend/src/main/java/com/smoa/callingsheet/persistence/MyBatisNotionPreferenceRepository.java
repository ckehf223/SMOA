package com.smoa.callingsheet.persistence;

import java.util.function.Supplier;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import com.smoa.account.UnitOfWork;
import com.smoa.audit.AuditStamp;
import com.smoa.callingsheet.NotionPreferenceRepository;
import com.smoa.config.LibraryContext;
import com.smoa.module.mapper.RecordsMapper;

@Repository
@Profile({"local","prod"})
public class MyBatisNotionPreferenceRepository implements NotionPreferenceRepository {
    private final CallingNotionPreferencesMapper mapper;
    private final RecordsMapper records;
    private final UnitOfWork work;
    private final LibraryContext library;
    public MyBatisNotionPreferenceRepository(CallingNotionPreferencesMapper mapper,RecordsMapper records,
            UnitOfWork work,LibraryContext library) {
        this.mapper=mapper;this.records=records;this.work=work;this.library=library;
    }
    @Override @Transactional(readOnly=true)
    public String read(String code) { return mapper.select(library.id(),code); }
    @Override public void save(String code,String value,AuditStamp stamp) { mapper.save(library.id(),code,value,stamp); }
    @Override public <T> T serialized(Supplier<T> action) {
        return work.execute(()->{records.lockBusinessWrites(library.id(),AuditStamp.current());return action.get();});
    }
}
