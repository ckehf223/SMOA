package com.smoa.records;

import java.util.Map;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface PersonDeletionMapper {
    String read(Map<String,Object> query);
    int save(Map<String,Object> query);
    long pendingDrafts(Map<String,Object> query);
}
