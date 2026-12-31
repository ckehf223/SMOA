package com.smoa.organization;

import static com.smoa.organization.OrganizationPlan.*;

import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

import org.apache.commons.codec.digest.DigestUtils;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.dailyevangelism.DailyScopeKey;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.organization.persistence.ReorganizationMapper;
import com.smoa.permission.DistrictKey;
import com.smoa.program.ProgramAction;
import com.smoa.reference.District;
import com.smoa.reference.DistrictCalendar;
import com.smoa.reference.ReferenceRepository;

@Service
@Profile({"local","prod"})
public class ReorganizationService {
    private static final DateTimeFormatter DB = DateTimeFormatter.BASIC_ISO_DATE;
    private final ReorganizationMapper mapper;
    private final RecordsMapper records;
    private final ReferenceRepository reference;
    private final OrganizationSchedules schedules;
    private final String library;
    private final ObjectMapper json;
    private record Ticket(String id, String digest, Instant expires) {}
    // No names or assignment details in preview storage. The latest review is valid once per account.
    private final Map<String,Ticket> reviews = new ConcurrentHashMap<>();

    public ReorganizationService(ReorganizationMapper mapper, RecordsMapper records, ReferenceRepository reference,
                                 OrganizationSchedules schedules, LibraryContext library, ObjectMapper json) {
        this.mapper=mapper; this.records=records; this.reference=reference;
        this.schedules=schedules; this.library=library.id(); this.json=json;
    }

    static boolean allowed(AccessGrant grant) {
        return grant.canAll("organization",ProgramAction.ACCESS,ProgramAction.READ,ProgramAction.WRITE)
                && grant.scopeFor("organization",ProgramAction.READ).unrestricted()
                && grant.scopeFor("organization",ProgramAction.WRITE).unrestricted();
    }

    private static void authorize(AccessGrant grant) {
        if (!allowed(grant)) throw ApiException.forbidden("REORGANIZATION_SCOPE","전체 조직 조회·수정 권한이 필요합니다.");
    }

    private static void requireDay(String region, LocalDate day) {
        if (region==null || !DistrictKey.CODE.matcher(region).matches() || region.length()>60)
            throw invalid("지역을 선택해 주세요.");
        if (day==null || day.isBefore(DistrictCalendar.today()) || day.getYear()>=9999)
            throw invalid("개편일은 오늘 이후의 유효한 날짜로 정해 주세요.");
    }

    private String digest(Object data) {
        try {
            return DigestUtils.sha256Hex(json.writeValueAsBytes(data));
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("명부를 비교할 수 없습니다.");
        }
    }

    private static String text(Map<String,Object> row, String field) {
        return Objects.toString(row.get(field),"");
    }

    private static boolean flag(Object field) {
        return Boolean.TRUE.equals(field) || field instanceof Number n && n.intValue()!=0;
    }

    @Transactional(readOnly=true, isolation=Isolation.REPEATABLE_READ)
    public Board load(AccessGrant grant, String region, LocalDate day) {
        authorize(grant);
        requireDay(region,day);
        var board=board(region,day,false);
        if (canCount(grant)) return board;
        var areas=board.areas().stream().map(a -> new Area(a.code(),a.name(),null)).toList();
        var members=board.members().stream().map(m -> new Member(m.id(),m.name(),m.district(),m.classCode(),
                m.title(),m.starts(),m.ends(),m.version(),null)).toList();
        return new Board(region,day,board.revision(),areas,members,board.classes(),board.titles(),board.blockers(),board.history());
    }

    private static boolean canCount(AccessGrant grant) {
        return grant.scopeFor("people",ProgramAction.READ).unrestricted();
    }

    private static Checked visible(AccessGrant grant, Checked result) {
        if (canCount(grant)) return result;
        var totals=result.totals().stream().map(t -> new Total(t.code(),t.name(),t.members(),null)).toList();
        return new Checked(result.entry(),totals,result.warnings());
    }

    private Map<String,Object> params(String region, LocalDate day) {
        Map<String,Object> q=new HashMap<>();
        q.put("libId",library);
        q.put("region",region);
        q.put("day",day.format(DB));
        q.put("before",day.minusDays(1).format(DB));
        q.put("at",q.get("before"));
        return q;
    }

    private Board board(String region, LocalDate day, boolean lock) {
        var before=day.minusDays(1);
        var active=reference.activeDistrictsOn(before);
        var districts=reference.districtsOn(before).stream().filter(d -> d.active() && active.contains(d.key())
                && d.key().regionCode().equals(region)).toList();
        if (districts.isEmpty()) throw invalid("조회할 수 있는 지역과 구역이 없습니다.");
        var history=schedules.entries().stream().filter(e -> e.region().equals(region))
                .sorted(Comparator.comparing(OrganizationSchedules.Entry::day).reversed()).toList();
        var blockers=new LinkedHashSet<String>();
        if (history.stream().anyMatch(e -> !LocalDate.parse(e.day()).isBefore(day)
                || LocalDate.parse(e.day()).isAfter(DistrictCalendar.today()))
                || schedules.calendar().changes().stream().anyMatch(c -> c.regionCode().equals(region) && !c.from().isBefore(day)))
            blockers.add("이미 적용했거나 예약한 개편이 있습니다. 개편 이력과 적용일을 확인해 주세요.");
        var q=params(region,day);
        var digests=new ArrayList<String>();
        for (District district:districts) digests.add(DailyScopeKey.districtDigest(district.key()));
        digests.add(DailyScopeKey.districtDigest(new DistrictKey(region,"ALL")));
        q.put("digests",digests);
        q.put("lock",lock);
        var rows=mapper.roster(q);
        if (mapper.futurePeriods(q)>0)
            blockers.add("개편일 이후에 시작하는 소속 기간이 이미 있습니다. 조직관리에서 기존 예약을 확인해 주세요.");
        if (mapper.reportConflicts(q)>0)
            blockers.add("개편일 이후 일보의 초안·확정 기록 또는 대기 중인 삭제 요청이 있습니다. 일보를 먼저 확인해 주세요.");

        var amounts=new TreeMap<String,Long>();
        var unmatched=new TreeMap<String,Long>();
        for (var row:mapper.targetCounts(q)) {
            String owner=text(row,"id");
            long count=((Number)row.get("amount")).longValue();
            if (owner.isEmpty()) unmatched.merge(text(row,"district"),count,Long::sum);
            else amounts.merge(owner,count,Long::sum);
        }
        var areas=districts.stream().map(d -> new Area(d.key().districtCode(),d.name(),
                unmatched.getOrDefault(d.key().districtCode(),0L))).toList();
        var seen=new HashSet<String>();
        var members=new ArrayList<Member>();
        for (var row : rows) {
            String id=text(row,"id"),code=text(row,"district");
            if (!DistrictKey.valid(region,code) || !active.contains(new DistrictKey(region,code))) {
                blockers.add("종료 또는 비활성 구역에 남아 있는 소속 기간을 먼저 확인해 주세요.");
                continue;
            }
            if (!seen.add(id) || flag(row.get("overlap"))) blockers.add("소속 기간이 겹치는 구성원이 있습니다.");
            if (text(row,"ends").compareTo(day.format(DB))<0)
                blockers.add("개편 전날로 소속이 종료되는 구성원이 있습니다. 기존 기간을 확인해 주세요.");
            members.add(new Member(id,text(row,"name"),code,text(row,"classCode"),text(row,"title"),
                    text(row,"starts"),text(row,"ends"),text(row,"version"),amounts.getOrDefault(id,0L)));
        }
        if (!seen.containsAll(amounts.keySet())) blockers.add("구역 미지정 인도자에게 연결된 대상자가 있습니다. 소속을 먼저 확인해 주세요.");
        var classes=reference.displayCodes("PS02");
        var titles=reference.displayCodes("PS01");
        var revision=digest(List.of(region,day.toString(),areas,members,new TreeMap<>(classes),new TreeMap<>(titles),
                amounts,unmatched,history));
        return new Board(region,day,revision,areas,members,classes,titles,List.copyOf(blockers),history);
    }

    @Transactional(readOnly=true, isolation=Isolation.REPEATABLE_READ)
    public Review preview(AccessGrant grant, Plan plan) {
        authorize(grant);
        if (plan==null) throw invalid("검증할 개편안을 확인해 주세요.");
        requireDay(plan.region(),plan.day());
        var checked=check(board(plan.region(),plan.day(),false),plan);
        Instant now=Instant.now();
        reviews.values().removeIf(t -> !t.expires().isAfter(now));
        var token=UUID.randomUUID().toString();
        reviews.put(grant.accountId(),new Ticket(token,digest(plan),now.plusSeconds(600)));
        return new Review(token,visible(grant,checked));
    }

    @Transactional(isolation=Isolation.READ_COMMITTED, rollbackFor=Exception.class)
    public Checked apply(AccessGrant grant, Confirm input) {
        authorize(grant);
        if (input==null || input.plan()==null) throw invalid("개편안이 없습니다.");
        var plan=input.plan();
        requireDay(plan.region(),plan.day());
        if (!(plan.day()+" 개편").equals(input.confirmation())) throw invalid("확인 문구가 일치하지 않습니다.");
        var ticket=reviews.get(grant.accountId());
        if (ticket==null || !ticket.id().equals(input.ticket()) || ticket.expires().isBefore(Instant.now())
                || !ticket.digest().equals(digest(plan)) || !reviews.remove(grant.accountId(),ticket))
            throw ApiException.conflict("REVIEW_REQUIRED","동일한 개편안을 다시 검증한 뒤 적용해 주세요.");

        var stamp=AuditStamp.current();
        records.lockBusinessWrites(library,stamp);
        var locked=mapper.lockDistricts(plan.region());
        var base=board(plan.region(),plan.day(),true);
        if (base.areas().stream().anyMatch(a -> !locked.contains(a.code()))) throw stale();
        var checked=check(base,plan);
        var q=params(plan.region(),plan.day());
        q.put("stamp",stamp);
        q.put("sortColumn",reference.hasRosterSort());
        var source=new HashMap<String,Member>();
        base.members().forEach(m -> source.put(m.id(),m));
        for (var change : checked.entry().movements()) {
            var old=source.get(change.id());
            q.put("id",Long.valueOf(old.id()));
            q.put("source",old.district());
            q.put("starts",old.starts());
            q.put("ends",old.ends());
            q.put("version",old.version());
            q.put("district",change.destination());
            q.put("classCode",change.newClass().isEmpty()?null:change.newClass());
            q.put("title",change.newTitle().isEmpty()?null:change.newTitle());
            if (mapper.closePeriod(q)!=1 || mapper.copyPeriod(q)!=1) throw stale();
        }
        schedules.append(checked.entry(),stamp);
        verify(plan,base,source,checked,q);
        return visible(grant,checked);
    }

    /** Re-read both sides of the boundary inside the transaction before committing. */
    private void verify(Plan plan, Board base, Map<String,Member> source, Checked checked, Map<String,Object> q) {
        var desired=indexAssignments(plan.members());
        var moved=new HashSet<String>();
        checked.entry().movements().forEach(m->moved.add(m.id()));
        for (boolean after : List.of(false,true)) {
            q.put("at",q.get(after?"day":"before"));
            var seen=new HashSet<String>();
            for (var row:mapper.roster(q)) {
                var id=text(row,"id");
                var old=source.get(id);
                var next=desired.get(id);
                if (old==null || next==null || !seen.add(id) || flag(row.get("overlap"))
                        || !text(row,"district").equals(after?next.district():old.district())
                        || !text(row,"classCode").equals(after?next.classCode():old.classCode())
                        || !text(row,"title").equals(after?next.title():old.title())
                        || !text(row,"starts").equals(after && moved.contains(id)?q.get("day"):old.starts())
                        || !text(row,"ends").equals(!after && moved.contains(id)?q.get("before"):old.ends()))
                    throw stale();
            }
            if (!source.keySet().equals(seen)) throw stale();
        }
        var prior=reference.districtsOn(plan.day().minusDays(1)).stream()
                .filter(d -> d.active() && d.key().regionCode().equals(plan.region())).toList();
        if (prior.size()!=base.areas().size() || base.areas().stream().anyMatch(a -> prior.stream()
                .noneMatch(d -> a.code().equals(d.key().districtCode()) && a.name().equals(d.name())))) throw stale();
        var labels=new HashMap<String,String>();
        reference.districtsOn(plan.day()).stream().filter(d -> d.active() && d.key().regionCode().equals(plan.region()))
                .forEach(d -> labels.put(d.key().districtCode(),d.name()));
        if (labels.size()!=checked.totals().size()
                || checked.totals().stream().anyMatch(t -> !t.name().equals(labels.get(t.code())))) throw stale();
        // Compare owner counts as well as district totals, even when the caller cannot view counts.
        var totals=new HashMap<String,Long>();
        var owners=new HashMap<String,Long>();
        for (var row:mapper.targetCounts(q)) {
            long count=((Number)row.get("amount")).longValue();
            String owner=text(row,"id"),district=text(row,"district");
            if (!owner.isEmpty()) {
                if (!desired.containsKey(owner) || !desired.get(owner).district().equals(district)) throw stale();
                owners.merge(owner,count,Long::sum);
            }
            totals.merge(district,count,Long::sum);
        }
        if (checked.totals().stream().anyMatch(t -> !t.targets().equals(totals.getOrDefault(t.code(),0L)))
                || source.values().stream().anyMatch(m -> !m.targets().equals(owners.getOrDefault(m.id(),0L)))) throw stale();
    }

    private static Map<String,Assignment> indexAssignments(List<Assignment> assignments) {
        var indexed=new HashMap<String,Assignment>();
        assignments.forEach(m -> indexed.put(m.id(),m));
        return indexed;
    }
}
