package com.smoa.records;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.context.annotation.Profile;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.stereotype.Service;
import com.smoa.access.AccessGrant;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.dailyevangelism.DailyEvangelismMapper;
import com.smoa.module.mapper.RecordsMapper;
import com.smoa.permission.DistrictKey;
import com.smoa.program.ProgramAction;
import com.smoa.scope.ScopeEnforcer;


@Service
@Profile({"local","prod"})
public class ActivityTimeService {
    private final RecordsMapper mapper;
    private final DailyEvangelismMapper roster;
    private final RecordsService records;
    private final ScopeEnforcer scope;
    ActivityTimeService(RecordsMapper mapper, DailyEvangelismMapper roster, RecordsService records, ScopeEnforcer scope) {
        this.mapper = mapper; this.roster = roster; this.records = records; this.scope = scope;
    }
    private void requireWrite(AccessGrant grant) {
        if (!grant.canAll("activities",ProgramAction.ACCESS,ProgramAction.READ,ProgramAction.WRITE))
            throw ApiException.forbidden("ACTIVITY_EDIT_DENIED","활동 기록 편집 권한이 필요합니다.");
        if (!records.activitiesAreTimeSegments()) throw ApiException.notFound("활동 시간 저장소를 찾을 수 없습니다.");
    }
    private DistrictKey district(AccessGrant grant, String region, String district) {
        if (!DistrictKey.valid(region,district) || !scope.visible(grant,new DistrictKey(region,district)))
            throw ApiException.forbidden("OUT_OF_SCOPE","접근할 수 없는 구역입니다.");
        return new DistrictKey(region,district);
    }
    private static String date(String value) {
        try { return LocalDate.parse(value).format(DateTimeFormatter.BASIC_ISO_DATE); }
        catch (RuntimeException e) { throw ApiException.badRequest("INVALID_DATE","활동일을 확인해 주세요."); }
    }
    private List<Map<String,Object>> members(DistrictKey key, String date) {
        return roster.roster(Map.of("regionCode",key.regionCode(),"districtCode",key.districtCode(),"from",date));
    }
    public List<Map<String,Object>> members(AccessGrant grant, String regionCode, String districtCode, String date) {
        requireWrite(grant);
        return members(district(grant,regionCode,districtCode),date(date)).stream().map(row->Map.<String,Object>of(
                "id",row.get("employeeId").toString(),"name",row.get("name"),"className",Objects.toString(row.get("className"),""))).toList();
    }
    private Map<String,Object> lock(AccessGrant grant, long id) {
        var row = mapper.lockTimeSegment(id);
        if (row == null) throw ApiException.notFound("활동 기록이 없습니다.");
        var activity = records.getActivity(grant,Long.toString(id));
        row.put("date",activity.date());
        row.put("regionCode",activity.str(ActivityField.REGION_CODE)); row.put("districtCode",activity.str(ActivityField.DISTRICT_CODE));
        row.put("startTime", activity.str(ActivityField.START_TIME)); row.put("endTime",activity.str(ActivityField.END_TIME));
        row.put("place",activity.str(ActivityField.PLACE));
        return row;
    }
    @Transactional
    public Map<String,Object> read(AccessGrant grant, long id) {
        requireWrite(grant);
        return lock(grant,id);
    }

    @Transactional
    public Map<String,String> create(AccessGrant grant, Map<String,String> fields) { return save(grant,null,fields); }
    @Transactional
    public Map<String,String> update(AccessGrant grant, long id, Map<String,String> fields) { return save(grant,id,fields); }

    private Map<String,String> save(AccessGrant grant, Long id, Map<String,String> fields) {
        requireWrite(grant);
        var old = id == null ? Map.<String,Object>of() : lock(grant,id);
        if (id != null && !Objects.equals(old.get("revision"),fields.get("revision"))) throw stale();
        boolean linked = old.get("linkedReport") instanceof Number n ? n.intValue()!=0 : Boolean.TRUE.equals(old.get("linkedReport"));
        Map<String,Object> row = new HashMap<>(old);
        row.put("stamp",AuditStamp.current()); row.put("linkedReport",linked);
        row.put("place",text(fields,"place",80,true)); row.put("memo",text(fields,"memo",1000,false));
        for (String key : List.of("startTime","endTime")) {
            String time = text(fields,key,5,false);
            if (!time.isEmpty() && !time.matches("([01][0-9]|2[0-3]):[0-5][0-9]")) throw ApiException.badRequest("INVALID_TIME","활동 시각을 확인해 주세요.");
            row.put(key,time.isEmpty() ? null : time.replace(":",""));
        }
        if (!linked) {
            var key = district(grant,fields.get("regionCode"),fields.get("districtCode"));
            row.put("regionCode",key.regionCode()); row.put("districtCode",key.districtCode());
            String day = date(fields.get("date")); row.put("date",day);
            row.put("classification2",text(fields,"classification2",20,true)); row.put("type",text(fields,"type",60,false));
            row.put("sessionKey",text(fields,"sessionKey",100,false));
            String workerId=text(fields,"workerId",20,false);
            if (!workerId.isBlank()) {
                var worker = members(key,day).stream().filter(r->r.get("employeeId").toString().equals(workerId)).findFirst()
                        .orElseThrow(()->ApiException.badRequest("INVALID_WORKER","활동일과 구역의 명부에서 활동자를 선택해 주세요."));
                row.put("workerId",worker.get("employeeId"));row.put("worker",worker.get("name"));row.put("className",worker.get("classCode"));
            } else {
                row.put("workerId",null);row.put("worker",text(fields,"worker",80,true));row.put("className",text(fields,"className",60,false));
            }
            String classCode = Objects.toString(row.get("className"),"");
            if (classCode.matches("[123](반)?")) row.put("className",classCode.substring(0,1) + "B");
        }
        if (id == null) mapper.insertTimeSegment(row);
        else if (mapper.updateTimeSegment(row)!=1) throw stale();
        return Map.of("id",row.get("id").toString());
    }
    private static String text(Map<String,String> fields,String key,int max,boolean required) {
        String value=Objects.toString(fields.get(key),"").strip();
        if (required && value.isEmpty() || value.codePointCount(0,value.length())>max) throw ApiException.badRequest("INVALID_ACTIVITY_FIELD","활동 기록 입력값을 확인해 주세요.");
        return value;
    }
    private static ApiException stale() { return ApiException.conflict("ACTIVITY_CHANGED","활동 기록이 변경되었습니다. 다시 조회해 주세요."); }
}
