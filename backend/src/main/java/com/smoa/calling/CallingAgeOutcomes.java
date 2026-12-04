package com.smoa.calling;

import java.math.BigInteger;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Calling-management records only. Each linked/unlinked target contributes its latest matched attempt once. */
final class CallingAgeOutcomes {
    record Selection(Integer from, Integer to, boolean unknownOnly) {
        static Selection parse(Map<String,String> params) {
            Integer from=age(params.get("ageFrom")), to=age(params.get("ageTo"));
            String unknown=params.get("ageUnknown");
            if (unknown!=null && !unknown.isBlank() && !List.of("true","false").contains(unknown))
                throw CallingRules.invalid("나이 미상 조건을 확인해 주세요.");
            boolean only="true".equals(unknown);
            if (from!=null && to!=null && from>to) throw CallingRules.invalid("최소 나이는 최대 나이보다 클 수 없습니다.");
            if (only && (from!=null || to!=null)) throw CallingRules.invalid("나이 미상과 나이 범위는 함께 선택할 수 없습니다.");
            return new Selection(from,to,only);
        }
        private static Integer age(String value) {
            if (value==null || value.isBlank()) return null;
            if (!value.matches("[0-9]{1,3}")) throw CallingRules.invalid("나이는 0~120의 정수로 입력해 주세요.");
            int number=Integer.parseInt(value);
            if (number>120) throw CallingRules.invalid("나이는 0~120의 정수로 입력해 주세요.");
            return number;
        }
        boolean matches(String raw,LocalDate day) {
            String exact=CallingPatterns.exactAge(raw,day);
            if (unknownOnly) return exact==null;
            if (from==null && to==null) return true;
            if (exact==null) return false;
            int age=Integer.parseInt(exact);
            return (from==null || age>=from) && (to==null || age<=to);
        }
        String label() {
            if (unknownOnly) return "나이 미상";
            if (from==null && to==null) return "전체 나이";
            if (from==null) return to+"세 이하";
            if (to==null) return from+"세 이상";
            return from.equals(to) ? from+"세" : from+"~"+to+"세";
        }
    }
    record Result(String result,int count,Double rate) {}
    record Report(int totalTargets,int selectedTargets,Double share,int unknownAge,Selection selection,
            String ageLabel,List<Result> results) {}

    static String result(String raw) {
        return raw==null || raw.isBlank() ? "미입력" : CallingRules.mask(raw);
    }

    static Report summarize(List<CallingRecord> attempts,Selection selection,Set<String> resultsFilter) {
        var latest=new LinkedHashMap<String,CallingRecord>();
        attempts.stream().sorted(CallingAttempts.NEWEST.thenComparing(
                row->new BigInteger(row.id()==null?"0":row.id()),Comparator.reverseOrder()))
                .forEach(row->latest.putIfAbsent(CallingAttempts.targetKey(row),row));
        var rows=latest.values().stream().filter(row->resultsFilter.isEmpty() || resultsFilter.contains(result(row.outcome().display()))).toList();
        Map<String,Integer> counts=new LinkedHashMap<>();
        for (String name:List.of("거절","기타","부재","만픽","미입력")) counts.put(name,0);
        int selected=0,unknown=0;
        for (var row:rows) {
            LocalDate day=row.date();
            if (CallingPatterns.exactAge(row.subject().age(),day)==null) unknown++;
            if (!selection.matches(row.subject().age(),day)) continue;
            selected++;
            counts.merge(result(row.outcome().display()),1,Integer::sum);
        }
        var names=new ArrayList<>(counts.keySet().stream().limit(5).toList());
        counts.keySet().stream().skip(5).sorted(CallingRules.KOREAN).forEach(names::add);
        int denominator=selected;
        var results=names.stream().map(name->new Result(name,counts.get(name),
                denominator==0 ? null : 100.0*counts.get(name)/denominator)).toList();
        return new Report(rows.size(),selected,rows.isEmpty()?null:100.0*selected/rows.size(),unknown,selection,selection.label(),results);
    }
}
