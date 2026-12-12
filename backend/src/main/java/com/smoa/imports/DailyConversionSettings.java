package com.smoa.imports;

import java.time.LocalDate;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.dailyevangelism.DailyWorkbookImport;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.organization.persistence.BusinessMapper;
import com.smoa.permission.ScopeType;
import com.smoa.program.ProgramAction;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Profile({"local","prod"})
public class DailyConversionSettings {
    private static final String KEY = "DAILY_CONVERSION_OPTIONS_V1";
    private static final Set<String> STAGES = Set.of("찾B","만픽","찾A","합B","합A","영따","복음방","신카접수","센터등록","입교","콜링");
    private static final Set<String> FIELDS = Set.of("date","classification1","classification2","method","name","gender","age",
            "phone","residence","place","time","teacher","introducer","reason","status");
    public record Order(String part, String district, String className, String name) {}
    public record Options(Map<String,List<String>> layouts, List<Order> order, String revision) {}
    public record View(Map<String,List<String>> layouts,List<Order> order,String revision,boolean hasOrder,boolean writable) {}
    private final BusinessMapper mapper;
    private final RecordsMapper records;
    private final LibraryContext library;
    private final ObjectMapper json;
    private final DailyWorkbookImport importer;
    private final ReportWorkbookService reports;

    DailyConversionSettings(BusinessMapper mapper,RecordsMapper records,LibraryContext library,ObjectMapper json,
                            DailyWorkbookImport importer,ReportWorkbookService reports) {
        this.mapper=mapper; this.records=records; this.library=library; this.json=json;
        this.importer=importer; this.reports=reports;
    }

    private Options load() {
        String value=mapper.selectRegionalActivitySetting(library.id(),KEY);
        if(value==null || value.isBlank()) return new Options(Map.of(),List.of(),"default");
        try {return json.readValue(value,Options.class);}
        catch(JsonProcessingException ex){throw ApiException.conflict("DAILY_OPTIONS_INVALID","저장된 일보 변환 설정을 확인하세요.");}
    }

    private static View view(AccessGrant grant,Options options) {
        boolean all=grant.scope().type()==ScopeType.ALL;
        return new View(options.layouts(),all?options.order():List.of(),options.revision(),!options.order().isEmpty(),
                grant.canAll("daily",ProgramAction.ACCESS,ProgramAction.READ,ProgramAction.WRITE) && grant.scopeFor("daily",ProgramAction.WRITE).type()==ScopeType.ALL);
    }

    @Transactional(readOnly=true)
    public View get(AccessGrant grant) {return view(grant,load());}

    @Transactional(readOnly=true)
    public List<Order> order(AccessGrant grant,String region,LocalDate date) {
        var regionName=reports.districts(grant).stream().filter(d->d.regionCode().equals(region)).findFirst()
                .orElseThrow(()->ApiException.forbidden("OUT_OF_SCOPE","조회 가능한 지역을 선택하세요.")).regionName();
        var options=load();
        if(grant.scope().type()==ScopeType.ALL || options.order().isEmpty()) return options.order();
        var roster=importer.members(grant,date,region).stream().collect(Collectors.groupingBy(m->baseName(m.name())));
        return options.order().stream().filter(o->o.part().isEmpty() || DailySheets.key(o.part()).equals(DailySheets.key(regionName)))
                .flatMap(o->roster.getOrDefault(baseName(o.name()),List.of()).stream()
                        .filter(m->o.district().isEmpty() || DailySheets.key(o.district()).equals(DailySheets.key(m.districtName())))
                        .filter(m->o.className().isEmpty() || classKey(o.className()).equals(classKey(m.className())))
                        .filter(m->DailySheets.key(o.name()).equals(DailySheets.key(m.name())) || DailySheets.key(o.name()).equals(baseName(m.name())))
                        .map(m->o))
                .distinct().toList();
    }

    private static String baseName(String name) {return DailySheets.key(name).replaceFirst("[A-Za-z]$","");}
    private static String classKey(String name) {return DailySheets.key(name).replaceFirst("^0*(\\d+)반?$","$1");}

    @Transactional
    public View save(AccessGrant grant,Options input) throws JsonProcessingException {
        if(!grant.canAll("daily",ProgramAction.ACCESS,ProgramAction.READ,ProgramAction.WRITE) || grant.scopeFor("daily",ProgramAction.WRITE).type()!=ScopeType.ALL)
            throw ApiException.forbidden("DAILY_OPTIONS_SCOPE","전체 구역의 일보 편집 권한이 필요합니다.");
        validate(input);
        var stamp=AuditStamp.current();
        records.lockBusinessWrites(library.id(),stamp);
        var previous=load();
        if(!previous.revision().equals(input.revision())) throw ApiException.conflict("DAILY_OPTIONS_CONFLICT","다른 사용자가 일보 변환 설정을 변경했습니다. 화면을 다시 열어 주세요.");
        var next=new Options(input.layouts(),input.order(),UUID.randomUUID().toString());
        mapper.saveRegionalActivitySetting(library.id(),KEY,"일보 입력 형식과 활동자 순서",json.writeValueAsString(next),stamp);
        return view(grant,next);
    }

    static void validate(Options input) {
        if(input==null || input.layouts()==null || input.order()==null || input.order().size()>30000)
            throw DailySheets.invalid("입력 형식과 활동자 순서를 확인하세요.");
        for(var entry:input.layouts().entrySet()) {
            var fields=entry.getValue();
            if(entry.getKey()==null || !STAGES.contains(entry.getKey()) || fields==null || fields.size()>FIELDS.size() ||
                    fields.stream().anyMatch(f->f==null || !FIELDS.contains(f)) ||
                    fields.size()!=new HashSet<>(fields).size() || !fields.containsAll(Set.of("date","name")))
                throw DailySheets.invalid("단계별 입력 형식의 항목과 날짜·대상자명을 확인하세요.");
        }
        var identities=new HashSet<List<String>>(); long size=0;
        for(var o:input.order()) {
            if(o==null || o.part()==null || o.district()==null || o.className()==null || o.name()==null || o.name().isBlank())
                throw DailySheets.invalid("활동자 순서의 부·구역·반·이름을 확인하세요.");
            var cells=List.of(o.part(),o.district(),o.className(),o.name());
            if(cells.stream().anyMatch(s->s.length()>100 || s.matches("(?s).*[\\r\\n\\t].*")) ||
                    !identities.add(cells.stream().map(DailySheets::key).toList())) throw DailySheets.invalid("활동자 순서의 중복 또는 항목 길이를 확인하세요.");
            size+=cells.stream().mapToInt(String::length).sum()+4;
        }
        if(size>500004) throw DailySheets.invalid("활동자 순서는 500,000자 이내로 입력하세요.");
    }
}
