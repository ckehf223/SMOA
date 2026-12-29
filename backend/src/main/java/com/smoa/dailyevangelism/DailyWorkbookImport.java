package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import com.smoa.access.AccessGrant;
import com.smoa.audit.AuditStamp;
import com.smoa.callingsheet.PhoneMasker;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.imports.DailyImportMapper;
import com.smoa.imports.DailySheets;
import com.smoa.imports.DailySheets.Data;
import com.smoa.imports.DailySheets.Entry;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.organization.RegionalActivityStore;
import com.smoa.permission.DistrictKey;
import com.smoa.permission.ScopeType;
import com.smoa.program.ProgramAction;
import com.smoa.records.ActivityTimeService;
import com.smoa.reference.ReferenceRepository;
import com.smoa.reference.MemberNames;

@Service
@Profile({"local","prod"})
public class DailyWorkbookImport {
    public record Member(String id,String name,String className,String region,String district,String districtName,int status,String titleName) {
        public Member(String id,String name,String className,String region,String district,String districtName,int status) {
            this(id,name,className,region,district,districtName,status,null);
        }
    }
    public record Result(String sheet,int row,String name,String district,String action,String detail,String dropReason) {}
    public record View(int total,int changes,int skipped,int errors,int warnings,List<Result> rows,String version,
                       Map<String,Map<String,Integer>> sheetCounts) {}
    private static final class NeedsReview extends IllegalArgumentException {
        NeedsReview(String message) { super(message); }
    }
    private record Cmd(Entry entry,DistrictKey district,String member,String id,String revision,String stage,String action,LocalDate effective) {
        // 활동기록은 별도 시간 구간으로 저장하며 구역 일보의 출결이나 확정본을 바꾸지 않는다.
        boolean affectsDistrictReport() { return district!=null && !DailySheets.TIMES.equals(entry.sheet()); }
    }
    private record JournalDay(DistrictKey district,LocalDate date) {}
    private record Arrival(String personId,String stage) {}
    private record Plan(List<Cmd> commands,View view) {}
    private static final List<String> STAGES=List.of("CB","MP","CA","HB","HA","YD","BC","BB","BA","BD","BS","SC","SD");
    private static final Map<String,String> MILESTONES=Map.ofEntries(Map.entry("만픽","manpikDate"),Map.entry("찾A","findADate"),
            Map.entry("합B","habBDate"),Map.entry("합A","habADate"),Map.entry("영따","youngTtaDate"),Map.entry("복음방","bokshinDate"),
            Map.entry("신카접수","cardReceivedDate"),Map.entry("센터등록","centerRegisteredDate"));
    private final DailyEvangelismService daily;
    private final DailyEvangelismRepository repo;
    private final DailyImportMapper mapper;
    private final TargetEditorService editor;
    private final ActivityTimeService times;
    private final RecordsMapper records;
    private final LibraryContext library;
    private final ReferenceRepository reference;
    private final RegionalActivityStore regional;

    DailyWorkbookImport(DailyEvangelismService daily,DailyEvangelismRepository repo,DailyImportMapper mapper,TargetEditorService editor,
            ActivityTimeService times,RecordsMapper records,LibraryContext library,ReferenceRepository reference,RegionalActivityStore regional) {
        this.daily=daily;this.repo=repo;this.mapper=mapper;this.editor=editor;this.times=times;this.records=records;
        this.library=library;this.reference=reference;this.regional=regional;
    }
    private static String v(Map<?,?> m,String k){return Objects.toString(m.get(k),"");}
    private static boolean eq(String a,String b){return DailySheets.key(a).equalsIgnoreCase(DailySheets.key(b));}
    private static String db(LocalDate day){return day.format(DateTimeFormatter.BASIC_ISO_DATE);}
    private static void writePermission(AccessGrant g,String program) {
        if(!g.canAll(program,ProgramAction.ACCESS,ProgramAction.READ,ProgramAction.WRITE))
            throw ApiException.forbidden("IMPORT_PERMISSION","선택한 업무의 입력 권한이 필요합니다.");
    }
    private static String targetProgram(AccessGrant g) {
        if(g.canAll("people",ProgramAction.ACCESS,ProgramAction.READ,ProgramAction.WRITE)) return "people";
        writePermission(g,"dailyEvangelism"); return "dailyEvangelism";
    }
    private static String targetProgram(AccessGrant g,DistrictKey district) {
        if(g.canAll("people",ProgramAction.ACCESS,ProgramAction.READ,ProgramAction.WRITE)
                && g.scopeFor("people",ProgramAction.WRITE).covers(district)) return "people";
        writePermission(g,"dailyEvangelism"); return "dailyEvangelism";
    }
    private static AccessGrant rowGrant(AccessGrant g,Entry entry,DistrictKey district) {
        String program=DailySheets.ACTIVITY.equals(entry.sheet())?"regionalActivity"
                :DailySheets.TIMES.equals(entry.sheet())?"activities":targetProgram(g,district);
        var allowed=g.restrictedTo(program,ProgramAction.WRITE);
        if(!allowed.scope().covers(district))
            throw ApiException.forbidden("OUT_OF_SCOPE","선택한 업무의 입력 권한이 있는 구역만 반영할 수 있습니다.");
        return allowed;
    }
    @Transactional(readOnly=true)
    public List<Member> members(AccessGrant g,LocalDate day,String region) {
        var allowed=daily.districts(g).stream().filter(d->d.regionCode().equals(region)).toList();
        if(allowed.isEmpty()) throw ApiException.forbidden("OUT_OF_SCOPE","조회 가능한 지역을 선택하세요.");
        var labels=new HashMap<String,String>();allowed.forEach(d->labels.put(d.districtCode(),d.name()));
        var rules=regional.readRules();
        var rows=mapper.roster(Map.of("from",db(day),"region",region,"districts",labels.keySet(),
                "direct",g.scope().type()==ScopeType.ALL,"rosterSort",reference.hasRosterSort()));
        var currentNames=new HashSet<List<String>>();
        for(var row:rows) {
            String district=v(row,"district"),name=v(row,"name");
            var key=district.isBlank()?null:new DistrictKey(region,district);
            if(DailySheets.key(name).equals(DailySheets.key(rules.displayName(key,name))))
                currentNames.add(List.of(district,DailySheets.key(name)));
        }
        var result=new ArrayList<Member>();
        for(var row:rows){
            String district=v(row,"district"),name=v(row,"name");var key=district.isBlank()?null:new DistrictKey(region,district);
            if(rules.hides(key,name)) continue;
            String displayName=rules.displayName(key,name);
            // An alias yields to the current spelling. Distinct IDs already using that spelling remain distinct.
            if(!DailySheets.key(name).equals(DailySheets.key(displayName)) && !currentNames.add(List.of(district,DailySheets.key(displayName))))continue;
            var s=v(row,"status").replace("AT","");
            result.add(new Member(v(row,"id"),displayName,v(row,"className"),region,district,
                    labels.getOrDefault(district,"지역장가편"),s.matches("[1-4]")?Integer.parseInt(s):0,v(row,"titleName")));
        }
        return result.stream().sorted(Comparator.comparingInt((Member row)->row.district().isBlank()?-1:ActivityRosterOrder.number(row.districtName()))
                .thenComparingInt(row->ActivityRosterOrder.roleRank(row.titleName())).thenComparing(Member::name,ActivityRosterOrder::names)
                .thenComparing(Member::id)).toList();
    }
    @Transactional(readOnly=true)
    public View preview(AccessGrant g,Data data,String region) { return plan(g,data,region).view(); }

    @Transactional(readOnly=true)
    public Map<String,Object> conversionContext(AccessGrant grant, LocalDate day,String region,List<String> districts,Set<String> targetNames) {
        if(day==null || districts==null || districts.isEmpty() || (targetNames!=null && (targetNames.size()>30000 ||
                targetNames.stream().anyMatch(name->name==null || name.length()>2000)))) throw DailySheets.invalid("보고일·구역·대상자 목록을 확인하세요.");
        Set<String> requested=targetNames==null?null:targetNames.stream().map(DailySheets::key).collect(java.util.stream.Collectors.toSet());
        var scope=daily.districts(grant).stream().filter(d->d.regionCode().equals(region)).toList();
        var selected=scope.stream().filter(d->districts.contains(d.districtCode())).toList();
        if(selected.size()!=new HashSet<>(districts).size())throw ApiException.forbidden("OUT_OF_SCOPE","일보의 구역을 확인하세요.");
        var roster=members(grant,day,region);
        var policy=regional.readRules();var excluded=new ArrayList<Map<String,String>>();var aliases=new ArrayList<Map<String,String>>();
        var people=new ArrayList<Map<String,String>>();
        var referenced=new LinkedHashMap<Long,List<Map<String,String>>>();
        for(var district:selected) {
            var key=new DistrictKey(region,district.districtCode());
            boolean targets=grant.scopeFor("people",ProgramAction.READ).covers(key)
                    || grant.scopeFor("dailyEvangelism",ProgramAction.READ).covers(key);
            policy.excluded().getOrDefault(key,Set.of()).forEach(n->excluded.add(Map.of("name",n,"district",district.name())));
            policy.aliases().getOrDefault(key,Map.of()).forEach((from,to)->aliases.add(Map.of("oldName",from,"name",to,"district",district.name())));
            if(targets && (requested==null || !requested.isEmpty())) for(var p:repo.targets(key,day)) {
                if(requested!=null && !requested.contains(DailySheets.key(p.name())))continue;
                var person=new LinkedHashMap<>(Map.of("name",Objects.toString(p.name(),""),"worker",Objects.toString(p.employeeName(),""),
                        "region",district.name(),"introducerId",Objects.toString(p.employeeId(),""),
                        "date",Objects.toString(p.findDate(),""),"status",p.failDate()==null?"active":"dropped"));
                people.add(person);
                if(requested!=null) referenced.computeIfAbsent(p.id(),ignored->new ArrayList<>()).add(person);
            }
        }
        if(!referenced.isEmpty()) {
            var rows=mapper.conversionDetails(Map.of("ids",referenced.keySet(),"shape",records.selectCanonicalPeopleShape()));
            for(var row:rows) for(var person:referenced.get(Long.parseLong(v(row,"id")))) {
                for(String field:List.of("classification1","classification2","age","gender","place","residence","tool","teacher"))
                    if(!v(row,field).isBlank())person.put(field,PhoneMasker.mask(v(row,field)).text());
                String time=v(row,"foundTime");
                if(time.matches("[0-9]{4}")) time=time.substring(0,2)+":"+time.substring(2);
                if(!time.isBlank())person.put("time",time);
                String last4=v(row,"phoneLast4");
                if(last4.matches("[0-9]{4}"))person.put("phone","끝 네 자리 "+last4);
            }
        }
        return Map.of("members",roster,"people",people,"policy",Map.of("excluded",excluded,"aliases",aliases));
    }

    public void validateExport(AccessGrant grant,Data data,String region,boolean times) {
        var districts=daily.districts(grant).stream().filter(d->d.regionCode().equals(region)).toList();
        if(districts.isEmpty())throw ApiException.forbidden("OUT_OF_SCOPE","내보낼 지역을 확인하세요.");
        if(data==null || data.date()==null || data.rows()==null || data.rows().size()>30000) throw DailySheets.invalid("보고일과 행 수를 확인하세요.");
        if(data.summary()!=null && (data.summary().size()>2 || data.summary().stream().anyMatch(s->s==null || s.length()>32767))) throw DailySheets.invalid("요약보고 내용을 확인하세요.");
        if(data.activityDistricts()!=null && (data.activityDistricts().size()>1000 || data.activityDistricts().stream().anyMatch(d->d==null||d.length()>100)))
            throw DailySheets.invalid("활동 보고 구역을 확인하세요.");
        for(var e:data.rows()){
            if(e==null||e.values()==null||e.values().size()>48||e.values().entrySet().stream().anyMatch(k->k.getKey()==null||k.getValue()==null||k.getValue().length()>2000))
                throw DailySheets.invalid("입력 행을 확인하세요.");
            if(e.detailDate()!=null && !e.detailDate().isBlank()) {
                if(!e.detailDate().matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) throw DailySheets.invalid("일보 행의 날짜를 확인하세요.");
                try{LocalDate.parse(e.detailDate());}catch(java.time.format.DateTimeParseException ex){throw DailySheets.invalid("일보 행의 날짜를 확인하세요.");}
            }
            if(e.explicitPhone()!=null && !e.explicitPhone().matches("[0-9+() -]{0,30}"))
                throw DailySheets.invalid("일보 행의 연락처 형식을 확인하세요.");
            boolean direct=DailySheets.ACTIVITY.equals(e.sheet()) && eq(e.district(),"지역장가편") && grant.scope().type()==ScopeType.ALL;
            if(!direct && districts.stream().noneMatch(d->(eq(d.name(),e.district())||eq(d.districtCode(),e.district()))
                    && (e.region()==null || e.region().isBlank() || eq(d.regionName(),e.region())||eq(d.regionCode(),e.region()))))
                throw ApiException.forbidden("OUT_OF_SCOPE","내보낼 수 있는 구역만 선택하세요.");
            if(times?!DailySheets.TIMES.equals(e.sheet()):!Set.of(DailySheets.ACTIVITY,DailySheets.FIND,DailySheets.UPDATE).contains(e.sheet()))
                throw DailySheets.invalid("입력 시트를 확인하세요.");
        }
    }
    public byte[] cumulative(AccessGrant g,String region,Data data,byte[] bytes,String password,boolean fromClean) throws java.io.IOException {
        validateExport(g,data,region,false);
        data=DailySheets.reportedData(data);
        if(password.length()>256 || (bytes!=null && (bytes.length>15*1024*1024 || bytes.length<4)))throw DailySheets.invalid("15MB 이하의 누적 XLSX를 선택하세요.");
        if(bytes!=null && bytes[0]=='P' && bytes[1]=='K')DailySheets.checkZip(bytes);
        var groups=new ArrayList<DailyEvangelismWorkbook.Input>();
        var workbookCodes=new WorkbookCodeNames(repo::codes);
        var roster=members(g,data.date(),region);
        var scopes=new ArrayList<>(daily.districts(g).stream().filter(d->d.regionCode().equals(region)).toList());
        if(g.scope().type()==ScopeType.ALL && !scopes.isEmpty())scopes.add(new DailyEvangelismData.DistrictOption(region,"_DIRECT","지역장가편",scopes.getFirst().regionName()));
        for(var d:scopes) {
            var activity=new ArrayList<DailyEvangelismData.RecordedActivity>();
            var targets=new ArrayList<Entry>();
            for(var e:data.rows()) {
                if(!eq(e.district(),d.name())&&!eq(e.district(),d.districtCode()))continue;
                if(e.sheet().equals(DailySheets.ACTIVITY)){
                    if(!e.get("활동여부").matches("[1-4]"))throw DailySheets.invalid("활동 여부는 1~4여야 합니다.");
                    var matching=roster.stream().filter(member->eq(member.district(),d.districtCode()) && eq(member.name(),e.get("이름"))).toList();
                    String title=matching.size()==1?matching.getFirst().titleName():"";
                    activity.add(new DailyEvangelismData.RecordedActivity(data.date(),0,e.get("이름"),workbookCodes.value("PS02",e.get("반")),Integer.parseInt(e.get("활동여부")),title));continue;
                }
                targets.add(workbookCodes.entry(e));
            }
            if(!activity.isEmpty()||!targets.isEmpty())groups.add(new DailyEvangelismWorkbook.Input(d,activity,new Data(data.date(),targets),fromClean)
                    .withRoster(roster.stream().filter(member->eq(member.district(),d.districtCode()))
                            .map(member->new DailyEvangelismData.Employee(Long.parseLong(member.id()),member.name(),member.className(),member.titleName())).toList()));
        }
        if(groups.isEmpty())throw DailySheets.invalid("누적할 기록이 없습니다.");
        return bytes==null ? DailyEvangelismWorkbook.create(groups)
                : DailyEvangelismWorkbook.apply(new java.io.ByteArrayInputStream(bytes),password,groups);
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public View apply(AccessGrant g,Data data,String region,String version) {
        records.lockBusinessWrites(library.id(),AuditStamp.current());
        var ordered=daily.districts(g).stream().filter(d->d.regionCode().equals(region))
                .map(d->new DistrictKey(d.regionCode(),d.districtCode())).sorted().toList();
        // 모든 일보 편집과 같은 순서로 구역을 고정한 다음 미리보기 결과를 재대조한다.
        ordered.forEach(repo::lockDistrict);
        var plan=plan(g,data,region);
        if(plan.view.errors()>0 || !plan.view.version().equals(version))
            throw ApiException.conflict("IMPORT_CHANGED","파일 또는 저장된 자료가 달라졌습니다. 미리보기를 다시 확인하세요.");
        Map<String,String> resolvedIds=new HashMap<>(), revisions=new HashMap<>();
        var refreshed=new HashMap<DistrictKey,java.util.Set<LocalDate>>();
        for (var cmd:plan.commands) if (cmd.affectsDistrictReport()) {
            daily.requireEditable(g,cmd.district,data.date());
            if(!data.date().equals(cmd.effective)) daily.requireEditable(g,cmd.district,cmd.effective);
            var days=refreshed.computeIfAbsent(cmd.district,ignored->new java.util.TreeSet<>());
            days.add(data.date());days.add(cmd.effective);
        }
        for(var cmd:plan.commands) save(g,cmd,data.date(),resolvedIds,revisions);
        refreshed.forEach((district,days)->days.forEach(day->daily.refreshConfirmed(g,district,day)));
        return plan.view;
    }
    private Plan plan(AccessGrant g,Data data,String region) {
        var all=daily.districts(g).stream().filter(d->d.regionCode().equals(region)).toList();
        if(all.isEmpty()) throw ApiException.forbidden("OUT_OF_SCOPE","접근할 수 없는 지역입니다.");
        var members=new HashMap<LocalDate,List<Member>>();
        var targets=new HashMap<DistrictKey,List<DailyEvangelismData.Person>>();
        var virtualPhones=new HashMap<Long,String>();
        var arrivals=new HashMap<JournalDay,Set<Arrival>>();
        var closed=new HashMap<List<Object>,Boolean>();
        var policy=regional.readRules();
        var timeRows=new HashMap<List<String>,List<Map<String,Object>>>();
        var statuses=new HashMap<String,Integer>();
        Set<String> reported=data.activityDistricts()==null?null:data.activityDistricts().stream()
                .map(DailySheets::key).collect(java.util.stream.Collectors.toSet());
        var output=new ArrayList<Result>();var commands=new ArrayList<Cmd>();var identities=new HashSet<String>();
        var sheetCounts=new LinkedHashMap<String,Map<String,Integer>>();
        var digest=new org.apache.commons.codec.digest.DigestUtils("SHA-256").getMessageDigest();int errors=0,skips=0,warnings=0;
        var orderedRows=reported==null?data.rows():data.rows().stream().sorted(Comparator.comparing(
                (Entry entry)->DailySheets.ACTIVITY.equals(entry.sheet()) && !reported.contains(DailySheets.key(entry.district())))).toList();
        for(var entry:orderedRows) {
            String name=entry.get(entry.sheet().equals(DailySheets.ACTIVITY)?"이름":entry.sheet().equals(DailySheets.TIMES)?"활동자":"대상자");
            String display=entry.district(); String action,detail="";
            try {
                boolean status=entry.sheet().equals(DailySheets.ACTIVITY), time=entry.sheet().equals(DailySheets.TIMES);
                if(status) writePermission(g,"regionalActivity"); else if(time) writePermission(g,"activities"); else targetProgram(g);
                LocalDate day=time?validDate(entry.get("날짜"),data.date()):data.date();
                var roster=members.computeIfAbsent(day,d->members(g,d,region));
                boolean direct=status && eq(display,"지역장가편") && g.scope().type()==ScopeType.ALL;
                String[] qualified=name.split(" · ",2);
                String rawName=qualified[0];
                var employeeName=status||time?rawName:entry.get("인도자");
                var matching=roster.stream().filter(m->eq(m.name,policy.displayName(m.district.isBlank()?null:new DistrictKey(region,m.district),employeeName))).toList();
                if(time && qualified.length==2) {
                    var path=Arrays.stream(qualified[1].split("[/·>]")).map(String::strip).toList();
                    if(path.stream().filter(p->p.endsWith("지역")).anyMatch(p->all.stream().noneMatch(d->eq(d.regionName(),p))))
                        throw new IllegalArgumentException("활동자의 지역 경로가 선택한 지역과 다릅니다.");
                    var found=all.stream().filter(d->path.stream().anyMatch(p->eq(d.name(),p))).toList();
                    if(found.size()!=1 || !display.isBlank() && !eq(display,found.getFirst().name()) && !eq(display,found.getFirst().districtCode()))
                        throw new IllegalArgumentException("활동자의 소속 경로와 기본 구역을 확인하세요.");
                    display=found.getFirst().name();
                    var classes=path.stream().filter(p->p.endsWith("반")).toList();
                    if(classes.size()==1) matching=matching.stream().filter(m->eq(m.className,classes.getFirst())).toList();
                }
                if(time && display.isBlank() && matching.size()==1) display=matching.getFirst().districtName;
                final String label=display;
                var districts=all.stream().filter(d->eq(d.name(),label)||eq(d.districtCode(),label)).toList();
                if(!entry.region().isBlank() && all.stream().noneMatch(d->eq(d.regionName(),entry.region())||eq(d.regionCode(),entry.region())))
                    throw new IllegalArgumentException("파일의 지역이 선택과 다릅니다.");
                if(!direct && districts.size()!=1) throw new IllegalArgumentException("원본 구역을 확인하거나 파일의 기본 구역을 선택하세요.");
                var district=direct?null:new DistrictKey(region,districts.getFirst().districtCode());
                var rowGrant=rowGrant(g,entry,district);
                var match=matching.stream().filter(m->direct?m.district.isBlank():m.district.equals(district.districtCode())).toList();
                if(match.isEmpty()) {
                    var eligible=roster.stream().filter(m->direct?m.district.isBlank():m.district.equals(district.districtCode())).toList();
                    match=MemberNames.matching(eligible,policy.displayName(district,employeeName),Member::name);
                }
                Cmd command;
                if(status) {
                    if(!entry.get("활동여부").matches("[1-4]")) throw new IllegalArgumentException("활동여부는 1~4로 입력하세요.");
                    if(name.isBlank())throw new IllegalArgumentException("활동자 이름을 입력하세요.");
                    int value=Integer.parseInt(entry.get("활동여부"));
                    boolean outside=reported!=null && !reported.contains(DailySheets.key(display));
                    command=null;
                    if(!policy.hides(district,name) && (!outside || value==4)) {
                        var worker=activityMember(roster,district,policy.displayName(district,name),entry.get("반"));
                        Integer previous=statuses.get(worker.id);
                        if(previous!=null && previous!=value && !outside)
                            throw new IllegalArgumentException("같은 구성원의 활동여부가 서로 다릅니다.");
                        if(previous==null && (!outside || worker.status==0 || worker.status==value)) {
                            statuses.put(worker.id,value);
                            if(worker.status!=value)command=new Cmd(entry,district,worker.id,"",""+worker.status,"","활동 상태",day);
                        }
                    }
                } else if(time) {
                    var worker=one(match,"활동일에 유효한 명부 이름과 구역을 확인하세요.");
                    var rowKey=List.of(day.toString(),region,district.districtCode());
                    var existing=timeRows.computeIfAbsent(rowKey,x->mapper.times(Map.of("day",db(day),"region",region,"district",district.districtCode())));
                    String start=clock(entry.get("시작시간")),end=clock(entry.get("종료시간"));
                    if(entry.get("활동장소").isBlank()) throw new IllegalArgumentException("활동장소를 입력하세요.");
                    unique(identities,"T:"+List.of(day.toString(),worker.id,start,end,entry.get("활동장소"),entry.get("회차ID")));
                    String session=entry.get("회차ID");
                    var matched=existing.stream().filter(t->v(t,"worker").equals(worker.id) && eq(v(t,"place"),entry.get("활동장소"))
                            && v(t,"startTime").equals(start.replace(":","")) && v(t,"endTime").equals(end.replace(":",""))
                            && (session.isBlank() || v(t,"sessionKey").isBlank() || eq(v(t,"sessionKey"),session))).toList();
                    if(!matched.isEmpty() && matched.stream().noneMatch(t->eq(v(t,"memo"),entry.get("활동메모")) && eq(v(t,"kind"),entry.get("활동종류"))
                            && (entry.get("회차ID").isEmpty() || eq(v(t,"sessionKey"),entry.get("회차ID")))))
                        throw new IllegalArgumentException("같은 활동 구간의 종류·주관자 또는 회차가 다릅니다.");
                    command=matched.isEmpty()?new Cmd(entry,district,worker.id,"","","","활동시간",day):null;
                } else {
                    var candidates=targets.computeIfAbsent(district,k->new ArrayList<>(repo.targets(k,data.date())));
                    command=target(rowGrant,entry,district,data.date(),match,candidates,identities,virtualPhones,policy,arrivals);
                }
                if(command==null) {action="동일";skips++;}
                else {
                    var scope=command.district;
                    var effective=command.effective;
                    if(!g.superAdmin() && command.affectsDistrictReport() && (closed.computeIfAbsent(List.of(scope,data.date()),ignored->repo.readConfirmation(scope,data.date())) ||
                            closed.computeIfAbsent(List.of(scope,effective),ignored->repo.readConfirmation(scope,effective)) ||
                            repo.isFinalized(scope.regionCode(),data.date()) || repo.isFinalized(scope.regionCode(),effective)))
                        throw new IllegalArgumentException("확정된 보고일 또는 적용일입니다.");
                    commands.add(command);action=command.action;digest.update((entry.sheet()+"|"+entry.line()+"|"+command.id+"|"+command.revision+"|"+command.member+"|"+action+"\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
                }
            } catch(NeedsReview warning){action="확인 필요";detail=warning.getMessage();warnings++;}
              catch(IllegalArgumentException error){action="입력 오류";detail=error.getMessage();errors++;}
            digest.update((entry.sheet()+"|"+entry.line()+"|"+action+"|"+detail+"\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
            sheetCounts.computeIfAbsent(entry.sheet(),ignored->new LinkedHashMap<>()).merge(action,1,Integer::sum);
            if(output.size()<500) output.add(new Result(entry.sheet(),entry.line(),PhoneMasker.mask(name).text(),display,action,detail,
                    PhoneMasker.maskForDisplay(entry.get("탈락사유"))));
        }
        return new Plan(commands,new View(data.rows().size(),commands.size(),skips,errors,warnings,output,
                HexFormat.of().formatHex(digest.digest()),sheetCounts));
    }
    private Cmd target(AccessGrant g,Entry e,DistrictKey key,LocalDate day,List<Member> workers,List<DailyEvangelismData.Person> people,Set<String> seen,
            Map<Long,String> virtualPhones,RegionalActivityStore.Rules policy,Map<JournalDay,Set<Arrival>> arrivals) {
        boolean finding=DailySheets.FIND.equals(e.sheet()),drop=!e.get("탈락").isEmpty() && !eq(e.get("탈락사유"),"상신");
        String requestedLabel=finding && e.get("단계").isBlank()?"찾B":e.get("단계");
        String label=finding && eq(requestedLabel,"찾B") && !e.get("만픽").isBlank() && !drop?"만픽":requestedLabel;
        if(e.get("대상자").isBlank())throw new IllegalArgumentException("대상자명을 입력하세요.");
        if(drop && e.get("탈락사유").codePointCount(0,e.get("탈락사유").length())>255)
            throw new IllegalArgumentException("자료에 반영할 탈락 사유는 255자 이내로 입력하세요.");
        if(e.get("탈락").isBlank() && !e.get("탈락사유").isBlank()) throw new IllegalArgumentException("탈락 사유에 해당하는 탈락일을 입력하세요.");
        var stages=repo.codes("JD01");
        String stage=stages.stream().filter(s->eq(s.code(),label)||eq(s.name(),label))
                .map(DailyEvangelismData.Stage::code).findFirst().orElse("");
        if(label.equals("복음방") && stage.isBlank()) stage=stages.stream().filter(s->s.code().equals("BS") || s.code().equals("BB"))
                .map(DailyEvangelismData.Stage::code).findFirst().orElse("");
        if(finding && !stage.equals("CB") && !stage.equals("MP") || !drop && stage.isEmpty()) throw new IllegalArgumentException("단계 코드를 확인하세요.");
        String phone=DailySheets.phone(e.get("연락처"));String worker=e.get("인도자");
        var matches=people.stream().filter(p->eq(p.name(),e.get("대상자")) && (worker.isBlank() ||
                eq(policy.displayName(key,p.employeeName()),policy.displayName(key,worker)) ||
                workers.size()==1 && (Objects.toString(p.employeeId(),"").equals(workers.getFirst().id) ||
                        eq(policy.displayName(key,p.employeeName()),workers.getFirst().name)))).toList();
        if(worker.isBlank() && phone.length()<8) throw new IllegalArgumentException("인도자 또는 전체 연락처가 필요합니다.");
        if(!e.get("찾B").isBlank()) {
            LocalDate found=validDate(e.get("찾B"),day);
            var byDate=matches.stream().filter(p->Objects.equals(p.findDate(),found)).toList();
            if(!finding && !matches.isEmpty() && byDate.isEmpty()) throw new IllegalArgumentException("기존 대상자의 찾기일이 정리본과 다릅니다.");
            matches=byDate;
        }
        if(!matches.isEmpty() && phone.length()>=8) {
            var exact=new ArrayList<DailyEvangelismData.Person>();
            var missing=new ArrayList<DailyEvangelismData.Person>();
            for(var p:matches) {
                String recorded=p.id()<0?virtualPhones.get(p.id()):DailySheets.phone(v(editor.read(g,targetProgram(g,key),key.regionCode(),key.districtCode(),p.id()),"phone"));
                if(recorded.isBlank())missing.add(p);else if(phone.equals(recorded))exact.add(p);
            }
            if(exact.isEmpty() && (worker.isBlank() || matches.size()>1 || missing.isEmpty()))
                throw new IllegalArgumentException("기존 대상자와 일치하는 전체 연락처를 확인하세요.");
            matches=exact.isEmpty()?missing:exact;
        }
        boolean newManpik=!drop && stage.equals("MP") && matches.isEmpty();
        if(finding && stage.equals("CB") || newManpik) {
            if(matches.size()>1) throw new NeedsReview("신규 대상자가 기존 여러 건과 일치합니다.");
            if(matches.size()==1) return null;
            if(workers.size()!=1)throw new NeedsReview("신규 대상자의 인도자가 명부에서 한 명이어야 합니다.");
            var member=workers.getFirst();
            if(!newManpik && e.get("찾B").isBlank()) throw new IllegalArgumentException("신규 찾B 대상자명과 찾기일을 입력하세요.");
            code(e.get(DailySheets.FIRST),"AT03");code(e.get(DailySheets.SECOND),"AT02");code(e.get("성별"),"PS04");
            clock(e.get("찾기시간"));
            LocalDate found=validDate(e.get(newManpik?"만픽":"찾B"),day);
            long pendingId=-1L-virtualPhones.size();
            virtualPhones.put(pendingId,phone);
            String initialStage=newManpik?"MP":"CB";
            people.add(new DailyEvangelismData.Person(pendingId,Long.valueOf(member.id),e.get("대상자"),member.name,member.className,initialStage,
                    found,null,null,"MANUAL","",e.get(DailySheets.FIRST),e.get(DailySheets.SECOND)));
            if(newManpik)seen.add("P:"+List.of(pendingId,"MP",found));
            return new Cmd(e,key,member.id,Long.toString(pendingId),"",initialStage,newManpik?"신규 만픽":"신규 찾B",found);
        }
        if(matches.size()>1) {
            var active=matches.stream().filter(p->p.failDate()==null).toList();
            if(active.size()==1)matches=active;
        }
        if(matches.size()!=1)throw new NeedsReview("이름·인도자·구역·찾기일에 일치하는 대상자 한 명을 확인하세요.");
        var p=matches.getFirst();
        String heading=List.of("BC","BB","BA","BS").contains(stage)?"복신":switch(label){case "합A"->"합A\n(육따)";default->label;};
        if(!drop && !e.get("탈락").isBlank() && e.get(heading).isBlank()) throw new NeedsReview("상신 단계와 적용일을 확인하세요.");
        var effective=validDate(drop?e.get("탈락"):e.get(heading),day);
        if(p.findDate()!=null && effective.isBefore(p.findDate())) throw new IllegalArgumentException("적용일이 찾기일보다 이릅니다.");
        if(drop && p.failDate()!=null) {
            if(p.failDate().equals(effective) && (e.get("탈락사유").isBlank() || e.get("탈락사유").equals(p.failReason())))return null;
            throw new NeedsReview("기존 탈락일 또는 사유가 다릅니다.");
        }
        if(!drop && p.failDate()!=null) throw new NeedsReview("탈락 대상자의 단계는 변경할 수 없습니다.");
        // A generic legacy label cannot promote an existing 복C to the fallback 복B.
        boolean unspecifiedGospel="복음방".equals(label) && "BC".equals(p.stageCode());
        if(!drop && (unspecifiedGospel || STAGES.indexOf(p.stageCode())>=STAGES.indexOf(stage))) {
            String field=MILESTONES.get(label);
            if(seen.contains("P:"+List.of(p.id(),stage,effective))) return null;
            if(p.id()>0 && List.of("BC","BB","BA").contains(stage) && !unspecifiedGospel
                    && arrivals.computeIfAbsent(new JournalDay(key,effective),this::stageArrivals)
                            .contains(new Arrival(Long.toString(p.id()),stage))) return null;
            if(field!=null && p.id()>0 && effective.toString().equals(
                    v(editor.read(g,targetProgram(g,key),key.regionCode(),key.districtCode(),p.id()),field))) return null;
            throw new NeedsReview("현재 단계·기존 최초 도달일을 확인하세요.");
        }
        seen.add("P:"+List.of(p.id(),stage,effective));
        people.set(people.indexOf(p),new DailyEvangelismData.Person(p.id(),p.employeeId(),p.name(),p.employeeName(),p.className(),drop?p.stageCode():stage,
                p.findDate(),drop?effective:null,drop?e.get("탈락사유"):null,p.source(),p.revision(),p.type1(),p.type2()));
        return new Cmd(e,key,"",Long.toString(p.id()),p.revision(),stage,drop?"탈락":"단계 향상",effective);
    }
    private Set<Arrival> stageArrivals(JournalDay key) {
        // BS_DATE cannot distinguish a replay of a later step from a new transition.
        var arrivals=new HashSet<Arrival>();
        for(var change:repo.changes(key.district(),key.date(),key.date())) {
            if("NEW".equals(change.action()) || "STAGE".equals(change.action()))
                arrivals.add(new Arrival(change.personId(),change.toStage()));
        }
        return arrivals;
    }
    private static void unique(Set<String> seen,String key) { if(!seen.add(key)) throw new IllegalArgumentException("파일 안에 동일한 기록이 두 번 나옵니다."); }
    private Member activityMember(List<Member> members,DistrictKey district,String name,String className) {
        var eligible=members.stream().filter(m->district==null?m.district.isBlank():m.district.equals(district.districtCode()))
                .filter(m->className.isBlank() || eq(m.className.replaceFirst("반$",""),className.replaceFirst("반$",""))).toList();
        var matches=MemberNames.matching(eligible,name,Member::name);
        if(matches.size()!=1)throw new NeedsReview("해당 날짜의 명부에서 이름·구역·반이 한 명과 일치해야 합니다.");
        return matches.getFirst();
    }
    private static <T>T one(List<T> list,String message){if(list.size()!=1)throw new IllegalArgumentException(message);return list.getFirst();}
    private static LocalDate validDate(String s,LocalDate day){
        try {var d=s.isEmpty()?day:LocalDate.parse(s);if(d.isAfter(day))throw new IllegalArgumentException();return d;}
        catch(RuntimeException e){throw new IllegalArgumentException("보고일 이전의 올바른 적용일을 입력하세요.");}
    }
    private static String clock(String v){
        if(v.isBlank())return "";
        if(!v.matches("([01][0-9]|2[0-3]):[0-5][0-9]")) throw new IllegalArgumentException("시작·종료 시각은 HH:mm으로 입력하세요.");return v;
    }
    private void save(AccessGrant g,Cmd c,LocalDate day,Map<String,String> resolvedIds,Map<String,String> revisions) {
        var e=c.entry;
        g=rowGrant(g,e,c.district);
        if(c.action.equals("활동 상태")){mapper.saveStatus(Map.of("id",c.member,"day",db(day),"status","AT"+e.get("활동여부"),"stamp",AuditStamp.current()));return;}
        Map<String,String> fields=new LinkedHashMap<>();fields.put("date",day.toString());fields.put("regionCode",c.district.regionCode());fields.put("districtCode",c.district.districtCode());
        if(c.action.equals("활동시간")){
            fields.putAll(Map.of("date",c.effective.toString(),"workerId",c.member,"place",e.get("활동장소"),"classification2","LB","type",e.get("활동종류"),
                    "startTime",e.get("시작시간"),"endTime",e.get("종료시간"),"memo",e.get("활동메모"),"sessionKey",e.get("회차ID")));
            times.create(g,fields);return;
        }
        if(c.action.equals("신규 찾B") || c.action.equals("신규 만픽")){
            fields.putAll(Map.of("name",e.get("대상자"),"employeeId",c.member,"findDate",c.effective.toString(),"stageCode","CB","type1",code(e.get(DailySheets.FIRST),"AT03"),
                    "type2",code(e.get(DailySheets.SECOND),"AT02"),"gender",code(e.get("성별"),"PS04"),"age",e.get("나이"),"tool",e.get("도구")));
            fields.put("residence",e.get("거주지"));fields.put("place",e.get("찾기장소"));fields.put("foundTime",e.get("찾기시간"));fields.put("teacher",e.get("상담사"));
            if(c.action.equals("신규 만픽")) {
                fields.put("stageCode","MP"); fields.put("manpikDate",c.effective.toString()); fields.put("date",c.effective.toString());
            }
            if(DailySheets.phone(e.get("연락처")).length()>=8) fields.put("phone",DailySheets.phone(e.get("연락처")));
            String id=editor.save(g,targetProgram(g,c.district),null,fields);
            resolvedIds.put(c.id,id);
            revisions.put(c.id,repo.lockTarget(c.district,day,Long.parseLong(id)).revision());
            return;
        }
        boolean drop=c.action.equals("탈락");
        var changed=daily.changeTarget(g,c.district,c.effective,Long.parseLong(resolvedIds.getOrDefault(c.id,c.id)),new DailyEvangelismData.UpdateTargetRequest(
                c.effective.toString(),c.district.regionCode(),c.district.districtCode(),drop?null:c.stage,
                drop?(e.get("탈락사유").isBlank()?"구역 일보 탈락":e.get("탈락사유")):null,revisions.getOrDefault(c.id,c.revision)));
        revisions.put(c.id,changed.revision());
    }
    private String code(String v,String group) {
        if(v.isBlank()) return "";
        return repo.codes(group).stream().filter(s->eq(v,s.name())||eq(v,s.code())).map(DailyEvangelismData.Stage::code).findFirst()
                .orElseThrow(()->new IllegalArgumentException("분류·성별 값이 등록된 공통코드에 없습니다."));
    }
}
