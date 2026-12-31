package com.smoa.organization;

import java.text.Normalizer;
import java.time.LocalDate;
import java.util.*;

import com.smoa.common.ApiException;
import com.smoa.organization.OrganizationSchedules.Entry;
import com.smoa.organization.OrganizationSchedules.Movement;
import com.smoa.organization.OrganizationSchedules.Rename;

/** Only district labels and assignments can be submitted. Resolve every source value from the database. */
public final class OrganizationPlan {
    private OrganizationPlan() {}

    public record Area(String code, String name, Long unmatched) {}
    public record Member(String id, String name, String district, String classCode, String title,
                         String starts, String ends, String version, Long targets) {}
    public record Board(String region, LocalDate day, String revision, List<Area> areas, List<Member> members,
                        Map<String,String> classes, Map<String,String> titles, List<String> blockers, List<Entry> history) {}
    public record Label(String code, String name, boolean retired) {}
    public record Assignment(String id, String district, String classCode, String title) {}
    public record Plan(String region, LocalDate day, String revision, List<Label> areas, List<Assignment> members) {}
    public record Total(String code, String name, int members, Long targets) {}
    public record Checked(Entry entry, List<Total> totals, List<String> warnings) {}
    public record Review(String ticket, Checked checked) {}
    public record Confirm(Plan plan, String ticket, String confirmation) {}

    static ApiException invalid(String message) { return ApiException.badRequest("INVALID_REORGANIZATION", message); }
    static ApiException stale() {
        return ApiException.conflict("REORGANIZATION_CHANGED", "명부나 개편 조건이 바뀌었습니다. 명부를 다시 불러와 검증해 주세요.");
    }

    private static <T> Map<String,T> index(List<T> rows, int size, java.util.function.Function<T,String> key) {
        if (rows == null || rows.size()!=size) throw invalid("구역이나 구성원이 누락되거나 추가되었습니다.");
        Map<String,T> byId = new HashMap<>();
        for (T row : rows) {
            if (row==null || key.apply(row)==null || byId.put(key.apply(row),row)!=null)
                throw invalid("구역이나 구성원이 중복되었거나 식별자가 없습니다.");
        }
        return byId;
    }

    static String name(String raw) {
        String label = Normalizer.normalize(Objects.toString(raw,"").strip(), Normalizer.Form.NFC);
        if (label.isBlank() || label.length()>60 || label.codePoints().anyMatch(c ->
                Character.isISOControl(c) || Character.getType(c)==Character.FORMAT))
            throw invalid("구역명은 제어 문자를 제외하고 1~60자로 입력해 주세요.");
        return label;
    }

    private static void validateCode(Map<String,String> choices, String before, String after, String field) {
        if (after == null || !after.equals(before) && !choices.containsKey(after))
            throw invalid(field+" 항목에 등록된 값을 선택해 주세요.");
    }

    public static Checked check(Board base, Plan request) {
        if (request==null || !base.region().equals(request.region()) || !base.day().equals(request.day())
                || !base.revision().equals(request.revision())) throw stale();
        if (!base.blockers().isEmpty()) throw ApiException.conflict("REORGANIZATION_BLOCKED",base.blockers().getFirst());
        var labels=index(request.areas(),base.areas().size(),Label::code);
        var assignments=index(request.members(),base.members().size(),Assignment::id);
        var names=new HashSet<String>();
        var active=new LinkedHashMap<String,String>();
        var renames=new ArrayList<Rename>();
        var moves=new ArrayList<Movement>();
        var warnings=new ArrayList<String>();
        var counts=new HashMap<String,Integer>();
        var leaders=new HashMap<String,Integer>();
        var targets=new HashMap<String,Long>();
        for (var area : base.areas()) {
            var label=labels.get(area.code());
            if (label==null) throw invalid("같은 지역의 구역만 변경할 수 있습니다.");
            if (label.retired()) {
                if (area.unmatched()!=null && area.unmatched()>0)
                    throw invalid(area.name()+"에 유효한 인도자가 없는 대상자가 있습니다. 연결을 먼저 확인해 주세요.");
                renames.add(new Rename(area.code(),area.name(),"",true));
                continue;
            }
            String next=name(label.name());
            String unique=Normalizer.normalize(next,Normalizer.Form.NFKC).replaceAll("(?U)\\s+","").toLowerCase(Locale.ROOT);
            if (!names.add(unique)) throw invalid("개편 후 구역명이 중복됩니다. "+next);
            active.put(area.code(),next);
            if (area.unmatched()!=null) targets.put(area.code(),area.unmatched());
            if (!next.equals(area.name())) renames.add(new Rename(area.code(),area.name(),next,false));
        }
        if (active.isEmpty()) throw invalid("지역에 구역이 하나 이상 있어야 합니다.");
        for (var old : base.members()) {
            var next=assignments.get(old.id());
            if (next==null || !active.containsKey(next.district()))
                throw invalid("종료 구역에 남아 있거나 배정되지 않은 구성원이 있습니다.");
            validateCode(base.classes(),old.classCode(),next.classCode(),"반");
            validateCode(base.titles(),old.title(),next.title(),"직책");
            if (!old.district().equals(next.district()) && (next.classCode().isBlank() || next.title().isBlank()))
                throw invalid("이동할 구성원의 반과 직책을 선택해 주세요.");
            if ("구역장".equals(base.titles().getOrDefault(next.title(),next.title()).strip())
                    && leaders.merge(next.district(),1,Integer::sum)>1)
                throw invalid(active.get(next.district())+"에 구역장이 두 명 이상입니다. 이동한 구성원의 직책을 확인해 주세요.");
            counts.merge(next.district(),1,Integer::sum);
            if (old.targets()!=null) targets.merge(next.district(),old.targets(),Long::sum);
            if (!old.district().equals(next.district()) || !old.classCode().equals(next.classCode())
                    || !old.title().equals(next.title()))
                moves.add(new Movement(old.id(),old.district(),next.district(),old.classCode(),next.classCode(),
                        old.title(),next.title()));
        }
        if (renames.isEmpty() && moves.isEmpty()) throw invalid("변경한 구역이나 구성원이 없습니다.");
        var totals=new ArrayList<Total>();
        active.forEach((code,label) -> {
            if (!leaders.containsKey(code)) warnings.add(label+"에 구역장이 없습니다.");
            totals.add(new Total(code,label,counts.getOrDefault(code,0),targets.get(code)));
        });
        if (counts.values().stream().mapToInt(Integer::intValue).sum()!=base.members().size()) throw stale();
        warnings.add("권한 패키지, 목표, 출결 제외 설정과 기존 콜링 배정은 자동 이전되지 않습니다.");
        return new Checked(new Entry(base.day().toString(),base.region(),renames,moves),totals,warnings);
    }
}
