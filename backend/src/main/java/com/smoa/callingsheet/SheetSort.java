package com.smoa.callingsheet;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.common.ApiException;

/** Multi-sort keys are selected from the same server allow-list as ordinary sorting. */
public record SheetSort(String key, boolean desc) {
    private static final ObjectMapper JSON = new ObjectMapper();
    public static List<SheetSort> parse(String raw) {
        if (raw==null || raw.isBlank()) return List.of();
        if (raw.length()>2000) throw invalid();
        try {
            var nodes=JSON.readTree(raw);
            if (!nodes.isArray() || nodes.size()>3) throw invalid();
            var result=new ArrayList<SheetSort>(); var used=new HashSet<String>();
            for(var node:nodes) {
                if(!node.isObject() || node.size()!=2 || !node.path("key").isTextual() || !node.path("dir").isTextual()) throw invalid();
                String key=node.path("key").textValue(),dir=node.path("dir").textValue();
                if(!SheetQuery.SORT_KEYS.contains(key) || !Set.of("asc","desc").contains(dir) || !used.add(key)) throw invalid();
                result.add(new SheetSort(key,"desc".equals(dir)));
            }
            return List.copyOf(result);
        } catch(com.fasterxml.jackson.core.JsonProcessingException error) { throw invalid(); }
    }
    public Map<String,Object> sql(){ return Map.of("key",key,"desc",desc); }
    private static ApiException invalid(){ return ApiException.badRequest("INVALID_SORT", "정렬 조건을 확인해 주세요."); }
}
