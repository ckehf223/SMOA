package com.smoa.callingsheet;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.util.HashSet;
import java.util.HexFormat;
import com.smoa.reference.ReferenceRepository;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.smoa.access.AccessGrant;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.program.ProgramAction;

/** Shared UI configuration. Record visibility is always decided by the normal sheet APIs. */
@Service
public class CallingNotionPreferencesService {
    static final String VIEWS = "CALLING_NOTION_VIEWS_V1";
    static final String VIEW_ORDER = "CALLING_VIEW_ORDER_V1";
    private static final Pattern VIEW_KEY = Pattern.compile(
            "all|new|unassigned|manpik|round-[1-4]|custom-[a-zA-Z0-9-]{1,80}"
            + "|(?:district|recall)-[\\p{L}\\p{N}_.:@-]{1,64}\\u001f[\\p{L}\\p{N}_.:@-]{1,64}");
    static final String RESULT_COLORS = "CALLING_RESULT_COLORS_V1";
    private static final Set<String> COLORS = Set.of("gray","brown","orange","yellow","green","blue","purple","pink","red");
    private static final ObjectMapper JSON = new ObjectMapper();
    // Display layout only. Filter and sort keys remain validated by their own allow-lists.
    private static final Set<String> LAYOUT_KEYS = Set.of("callStatus","foundDate","callResult","history","targetName","phone",
            "introducerName","district","sexCode","ageText","residence","preferredPlace","notes","consultTopic",
            "manpikConfirmedAt","manpikInfo","round-1","round-2","round-3","round-4","round-5","assignedUserName");
    private static final Set<String> QUERY_KEYS = Set.of("q","targetName","introducerName","callerEmployeeId","district",
            "callStatus","callResult","foundFrom","foundTo","createdFrom","assigned","manpik","roundCode","roundState",
            "phoneLast4","sort","dir","trash","rules","sortBy");
    private final NotionPreferenceRepository repository;
    private final ReferenceRepository reference;
    public CallingNotionPreferencesService(NotionPreferenceRepository repository, ReferenceRepository reference) {
        this.repository = repository;
        this.reference = reference;
    }

    public Map<String,Object> readViews(AccessGrant grant) { require(grant,false);return read(grant,VIEWS,"views"); }

    // 두 메뉴가 자료실별 순서를 공유한다. 이동만으로 공용 필터·열 설정의 버전이 바뀌지 않는다.
    public Map<String,Object> readViewOrder(AccessGrant grant) {
        require(grant,false);
        String raw = repository.read(VIEW_ORDER);
        var visible = JSON.createArrayNode();
        var scope = orderScope(grant);
        for (var key : storedOrder(raw)) if (visibleKey(key.asText(),scope)) visible.add(key);
        return Map.of("revision", revision(raw), "keys", visible);
    }

    private static ArrayNode storedOrder(String raw) {
        try {
            return raw == null ? JSON.createArrayNode() : orderKeys(JSON.readTree(raw));
        } catch (JsonProcessingException | ApiException error) {
            throw ApiException.conflict("VIEW_ORDER_UNAVAILABLE", "저장된 보기 순서를 확인할 수 없습니다.");
        }
    }

    public Map<String,Object> saveViewOrder(AccessGrant grant, JsonNode body) {
        require(grant,true);
        only(body, Set.of("revision", "keys"));
        String previous = text(body.get("revision"), 64, false);
        if (!previous.equals("default") && !previous.matches("[a-f0-9]{64}")) throw invalidOrder();
        ArrayNode keys = orderKeys(body.get("keys"));
        var scope = orderScope(grant);
        for (var key : keys) if (!visibleKey(key.asText(),scope)) throw invalidOrder();
        return repository.serialized(() -> {
            String current = repository.read(VIEW_ORDER);
            if (!revision(current).equals(previous))
                throw ApiException.conflict("VIEW_ORDER_CONFLICT", "다른 사용자가 보기 순서를 변경했습니다. 최신 순서를 확인하고 다시 이동해 주세요.");
            // 편집자에게 보이지 않는 구역은 기존 위치를 지킨다. 빈 배열은 전체 기본 순서 복원이다.
            var merged = JSON.createArrayNode();
            if (!keys.isEmpty()) {
                checkSavedKeys(keys);
                var next = keys.elements();
                for (var old : storedOrder(current)) {
                    if (!visibleKey(old.asText(),scope)) merged.add(old);
                    else if (next.hasNext()) merged.add(next.next());
                }
                next.forEachRemaining(merged::add);
            }
            String encoded = orderKeys(merged).toString();
            if (!encoded.equals(current)) repository.save(VIEW_ORDER, encoded, AuditStamp.current());
            return Map.of("revision", revision(encoded), "keys", keys);
        });
    }

    private void checkSavedKeys(ArrayNode keys) {
        var saved = new HashSet<String>();
        for (var view : data(VIEWS, repository.read(VIEWS))) saved.add(view.path("key").asText());
        var requested = new HashSet<String>();
        for (var key : keys) if (key.asText().startsWith("custom-")) requested.add(key.asText());
        if (!saved.equals(requested))
            throw ApiException.conflict("SHARED_VIEWS_CHANGED", "저장된 보기가 변경되었습니다. 공용 보기 새로고침 후 다시 이동해 주세요.");
    }

    private ScopeSpec orderScope(AccessGrant grant) {
        return ScopeSpec.of(grant.forProgram(CallingSheetAccess.NOTION_PROGRAM, ProgramAction.READ), reference);
    }

    private static boolean visibleKey(String key, ScopeSpec scope) {
        int split = key.indexOf('\u001f');
        return split < 0 || scope.covers(key.substring(key.indexOf('-') + 1, split), key.substring(split + 1));
    }

    private static ArrayNode orderKeys(JsonNode keys) {
        if (!(keys instanceof ArrayNode array) || array.size() > 500) throw invalidOrder();
        var seen = new HashSet<String>();
        for (JsonNode item : array) {
            if (!item.isTextual() || !VIEW_KEY.matcher(item.textValue()).matches() || !seen.add(item.textValue()))
                throw invalidOrder();
        }
        return array;
    }

    private static ApiException invalidOrder() {
        return ApiException.badRequest("INVALID_VIEW_ORDER", "이동할 보기와 순서를 확인해 주세요.");
    }

    public Map<String,Object> readOptions(AccessGrant grant) {
        require(grant,false);
        var values = CallingResultCodes.options(reference);
        return Map.of("revision",revision(JSON.valueToTree(values).toString()),"options",values,"writable",false,
                "resultColors",readColors(grant));
    }

    public ObjectNode readColors(AccessGrant grant) {
        require(grant,false);
        String raw = repository.read(RESULT_COLORS);
        if (raw == null) return JSON.createObjectNode();
        try {
            if (JSON.readTree(raw) instanceof ObjectNode colors) {
                var values = colors.elements();
                while (values.hasNext()) if (!COLORS.contains(values.next().asText())) throw invalid();
                return colors;
            }
        } catch (JsonProcessingException error) {
            throw invalid();
        }
        throw invalid();
    }

    /** 조회 가능한 사용자는 공용 표시 색상만 바꿀 수 있다. 다른 결과의 동시 변경은 보존한다. */
    public ObjectNode saveColor(AccessGrant grant, JsonNode body) {
        require(grant,false);
        only(body,Set.of("value","color","previous"));
        String value = text(body.get("value"),100,false);
        String color = text(body.get("color"),10,false);
        String previous = text(body.get("previous"),10,false);
        if (!CallingResultCodes.options(reference).contains(value)
                || !("default".equals(color) || COLORS.contains(color))
                || !("default".equals(previous) || COLORS.contains(previous))) throw invalid();
        return repository.serialized(() -> {
            var colors = readColors(grant);
            String current = colors.path(value).asText("default");
            if (current.equals(color)) return colors;
            if (!current.equals(previous)) throw ApiException.conflict("RESULT_COLOR_CONFLICT",
                    "다른 사용자가 이 결과의 색상을 변경했습니다. 최신 색상을 확인하고 다시 선택해 주세요.");
            if ("default".equals(color)) colors.remove(value);
            else colors.put(value,color);
            repository.save(RESULT_COLORS,colors.toString(),AuditStamp.current());
            return colors;
        });
    }
    public Map<String,Object> saveViews(AccessGrant grant,JsonNode body) { return save(grant,VIEWS,"views",body); }
    public Map<String,Object> saveOptions(AccessGrant grant,JsonNode body) {
        require(grant,true);
        throw ApiException.forbidden("RESULT_CODES_ONLY", "콜링 결과는 공통코드의 콜링 결과(CA02)에서 관리해 주세요.");
    }

    private Map<String,Object> read(AccessGrant grant,String code,String key) {
        String raw=repository.read(code);
        return envelope(grant,key,raw,data(code,raw));
    }
    private Map<String,Object> save(AccessGrant grant,String code,String key,JsonNode body) {
        require(grant,true);
        only(body,Set.of("revision",key));
        String revision=text(body.get("revision"),64,false);
        if(!revision.equals("default")&&!revision.matches("[a-f0-9]{64}"))throw invalid();
        ArrayNode normalized=views(body.get(key));
        String encoded=normalized.toString();
        if(encoded.getBytes(StandardCharsets.UTF_8).length>200000)throw invalid();
        return repository.serialized(()->{
            String current=repository.read(code);
            if(!revision(current).equals(revision))throw ApiException.conflict("SHARED_NOTION_WRITE_CONFLICT",
                    "공용 보기 또는 옵션이 변경되었습니다. 새로 조회한 뒤 저장해 주세요.");
            if(!encoded.equals(current))repository.save(code,encoded,AuditStamp.current());
            return envelope(grant,key,encoded,normalized);
        });
    }
    private ArrayNode data(String code,String raw) {
        if(raw==null)return JSON.createArrayNode();
        try { return views(JSON.readTree(raw)); }
        catch(JsonProcessingException|ApiException error) {
            throw ApiException.conflict("SHARED_NOTION_CONFIG_UNAVAILABLE","저장된 공용 설정을 확인할 수 없습니다. 관리자에게 문의해 주세요.");
        }
    }
    private static Map<String,Object> envelope(AccessGrant grant,String key,String raw,ArrayNode data) {
        return Map.of("revision",revision(raw),key,data,"writable",grant.canAll(CallingSheetAccess.NOTION_PROGRAM,ProgramAction.ACCESS,ProgramAction.READ,ProgramAction.WRITE));
    }
    private static String revision(String raw) {
        if(raw==null)return "default";
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8))); }
        catch(java.security.NoSuchAlgorithmException impossible){throw new IllegalStateException(impossible);}
    }
    private static void require(AccessGrant grant,boolean write) {
        if(grant==null||!grant.canAll(CallingSheetAccess.NOTION_PROGRAM,ProgramAction.ACCESS,ProgramAction.READ)
                ||write&&!grant.can(CallingSheetAccess.NOTION_PROGRAM,ProgramAction.WRITE))
            throw ApiException.forbidden("ACCESS_DENIED","콜링시트 조회 또는 편집 권한이 필요합니다.");
    }

    private static ArrayNode views(JsonNode node) {
        if(node==null||!node.isArray()||node.size()>30||node.toString().getBytes(StandardCharsets.UTF_8).length>200000)throw invalid();
        var result=JSON.createArrayNode();var ids=new HashSet<String>();
        for(var view:node) {
            only(view,Set.of("key","label","custom","saved","columnLayout","columnLayoutVersion"));
            String key=text(view.get("key"),87,false);
            if(!key.matches("custom-[a-zA-Z0-9-]{1,80}")||!ids.add(key)||!view.path("custom").isBoolean()||!view.path("custom").booleanValue())throw invalid();
            var saved=view.get("saved");only(saved,Set.of("query","columns","member"));
            var query=query(saved.get("query"));
            var columns=saved.get("columns");
            if(columns==null||!columns.isObject())throw invalid();
            for(var filter:SheetColumnFilter.parse(columns.toString()))for(String value:filter.values()) {
                if(filter.key().equals("phone")&&!value.isEmpty()&&!value.matches("[0-9]{4}"))throw invalid();
                safeFilterText(value);
            }
            var member=saved.get("member");JsonNode normalizedMember=JSON.nullNode();
            if(member!=null&&!member.isNull()) {
                only(member,Set.of("id","name"));
                String id=text(member.get("id"),100,false);
                if(!id.matches("[\\p{L}\\p{N}_.:@-]{1,100}"))throw invalid();
                normalizedMember=JSON.createObjectNode().put("id",id).put("name",label(member.get("name"),100));
            }
            var layout=view.get("columnLayout");
            if(layout==null||!layout.isArray()||layout.isEmpty()||layout.size()>LAYOUT_KEYS.size())throw invalid();
            var layoutKeys=new HashSet<String>();var normalizedLayout=JSON.createArrayNode();
            for(var column:layout){String columnKey=text(column,50,false);if(!LAYOUT_KEYS.contains(columnKey)||!layoutKeys.add(columnKey))throw invalid();normalizedLayout.add(columnKey);}
            if(!layoutKeys.contains("targetName"))throw invalid();
            var layoutVersion=view.get("columnLayoutVersion");
            if(layoutVersion!=null&&(!layoutVersion.isIntegralNumber()||!layoutVersion.canConvertToInt()||layoutVersion.intValue()!=2))throw invalid();
            var output=JSON.createObjectNode().put("key",key).put("label",label(view.get("label"),50)).put("custom",true);
            if(layoutVersion!=null)output.put("columnLayoutVersion",2);
            output.putObject("saved").set("query",query);
            ((ObjectNode)output.get("saved")).set("columns",columns.deepCopy());
            ((ObjectNode)output.get("saved")).set("member",normalizedMember);
            output.set("columnLayout",normalizedLayout);result.add(output);
        }
        return result;
    }
    private static ObjectNode query(JsonNode node) {
        only(node,QUERY_KEYS);var result=JSON.createObjectNode();
        var iterator=node.fields();
        while(iterator.hasNext()) {
            var field=iterator.next();String key=field.getKey();var raw=field.getValue();
            if(key.equals("trash")){if(!raw.isBoolean())throw invalid();result.put(key,raw.booleanValue());continue;}
            String value=text(raw,key.equals("rules")?16000:key.equals("sortBy")?2000:200,true);
            if(value.isEmpty()){result.put(key,"");continue;}
            if(Set.of("q","targetName","introducerName","callResult").contains(key)&&PhoneMasker.containsPhone(value))throw invalid();
            switch(key) {
                case "rules" -> {for(var condition:SheetAdvancedFilter.parse(value).conditions()) {
                    safeFilterText(condition.value());safeFilterText(condition.valueTo());
                }}
                case "sortBy" -> {SheetSort.parse(value);}
                case "sort" -> {if(!SheetQuery.SORT_KEYS.contains(value))throw invalid();}
                case "dir" -> {if(!Set.of("asc","desc").contains(value))throw invalid();}
                case "assigned","manpik" -> {if(!Set.of("any","none").contains(value))throw invalid();}
                case "roundState" -> {if(!Set.of("has","none").contains(value))throw invalid();}
                case "roundCode" -> {if(value.length()>20||!RoundEntry.CODE.matcher(value).matches())throw invalid();}
                case "phoneLast4" -> {if(!value.matches("[0-9]{4}"))throw invalid();}
                case "foundFrom","foundTo","createdFrom" -> {try{var date=LocalDate.parse(value);if(date.getYear()<1900||date.getYear()>2100)throw invalid();}catch(java.time.format.DateTimeParseException error){throw invalid();}}
                case "district" -> {if(!value.matches("[\\p{L}\\p{N}_.:@-]{1,60}\\u001f[\\p{L}\\p{N}_.:@-]{1,60}"))throw invalid();}
                case "callerEmployeeId" -> {if(!value.matches("[\\p{L}\\p{N}_.:@-]{1,100}"))throw invalid();}
                default -> {if(value.length()>100)throw invalid();}
            }
            result.put(key,value);
        }
        String from=result.path("foundFrom").asText(),to=result.path("foundTo").asText();
        if(!from.isEmpty()&&!to.isEmpty()&&from.compareTo(to)>0)throw invalid();
        return result;
    }
    private static void only(JsonNode node,Set<String> allowed) {
        if(node==null||!node.isObject())throw invalid();
        var keys=node.fieldNames();while(keys.hasNext())if(!allowed.contains(keys.next()))throw invalid();
    }
    private static String text(JsonNode node,int max,boolean blank) {
        if(node==null||!node.isTextual()||node.textValue().length()>max||!blank&&node.textValue().isBlank())throw invalid();
        return node.textValue();
    }
    private static String label(JsonNode node,int max) {
        String value=text(node,max,false).strip();
        if(value.chars().anyMatch(Character::isISOControl)||PhoneMasker.containsPhone(value))throw invalid();
        return value;
    }
    private static void safeFilterText(String value) {
        if(value!=null&&PhoneMasker.containsPhone(value))throw invalid();
    }
    private static ApiException invalid(){return ApiException.badRequest("INVALID_SHARED_NOTION_SETTINGS","공용 보기 또는 결과 옵션의 이름과 조건을 확인해 주세요.");}
}
