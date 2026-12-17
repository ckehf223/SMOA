package com.smoa.callingsheet;

import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.access.AccessGrant;
import com.smoa.calling.CallingSheetAttemptsService;
import com.smoa.common.ApiException;
import com.smoa.security.CurrentAccount;

import jakarta.servlet.http.HttpServletRequest;

/**
 * 콜링 배분 API({@code /api/programs/callingDistribute/**}). 콜링 배분 메뉴의 권한과 구역만으로
 * 콜링시트 조회, 차수 담당 지정·회수, 차수 결과 새로 저장을 한다. 시트 행 수정·삭제·내보내기와 결과 수정은 열지 않는다.
 * 실제 저장은 콜링시트와 같은 서비스를 거쳐 같은 검증·버전 확인·중복 방지를 쓴다.
 */
@RestController
@RequestMapping("/api/programs/callingDistribute")
public class CallingDistributeController {
    private static final Set<String> BATCH_KEYS = Set.of("id", "rowVersion", "rounds");
    private static final Set<String> ROUND_KEYS = Set.of("code", "callerEmployeeId", "remove");

    private final CallingSheetService service;
    private final CallingNotionPreferencesService preferences;
    private final ObjectProvider<CallingSheetAttemptsService> attempts;
    private final HttpServletRequest request;

    public CallingDistributeController(CallingSheetService service, CallingNotionPreferencesService preferences,
            ObjectProvider<CallingSheetAttemptsService> attempts, HttpServletRequest request) {
        this.service = service;
        this.preferences = preferences;
        this.attempts = attempts;
        this.request = request;
    }

    @GetMapping("/options")
    public Map<String, Object> options() {
        var grant = grant();
        var result = service.options(grant);
        var results = attempts.getIfAvailable();
        result.put("canRecordAttempts", results != null && results.canWrite(grant));
        return result;
    }

    @GetMapping("/worksheet")
    public ResponseEntity<Map<String, Object>> worksheet(@RequestParam Map<String, String> params) {
        var grant = grant();
        var results = attempts.getIfAvailable();
        var page = results == null ? service.worksheet(grant, params)
                : results.worksheetRead(() -> results.enrich(grant, service.worksheet(grant, params)));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(page);
    }

    @GetMapping("/members")
    public List<Map<String, Object>> members(@RequestParam(required = false) String q,
            @RequestParam(defaultValue = "0") int limit) {
        return service.members(grant(), q, limit).stream().map(l -> {
            Map<String, Object> m = new java.util.LinkedHashMap<>();
            m.put("id", l.id());
            m.put("name", l.name());
            m.put("code", l.code());
            m.put("regionCode", l.regionCode());
            m.put("districtCode", l.districtCode());
            return m;
        }).toList();
    }

    /** 콜링시트 공용 보기(조회만). */
    @GetMapping("/views")
    public Map<String, Object> views() {
        return preferences.readViews(grant());
    }

    /** 콜링 결과 선택지(조회만). */
    @GetMapping("/result-options")
    public Map<String, Object> resultOptions() {
        return preferences.readOptions(grant());
    }

    /** 차수 담당 지정·회수만. 행의 다른 칸은 바꾸지 않는다. */
    @PostMapping("/assignments")
    public Map<String, Object> assign(@RequestBody CallingSheetController.BatchBody body) {
        var items = body == null ? null : body.items();
        if (items != null) for (var item : items) {
            if (item == null || !BATCH_KEYS.containsAll(item.keySet()) || !(item.get("rounds") instanceof List<?> rounds) || rounds.isEmpty())
                throw invalid("차수 담당만 지정할 수 있습니다.");
            for (Object round : rounds)
                if (!(round instanceof Map<?, ?> map) || !ROUND_KEYS.containsAll(map.keySet()))
                    throw invalid("차수 담당만 지정할 수 있습니다.");
        }
        var rows = service.batch(grant(), items).stream().map(CallingSheetService::view).toList();
        return Map.of("items", rows);
    }

    /** 맡은 차수의 통화 결과를 새로 저장한다. 기존 결과 수정·초기화와 행 수정은 하지 않는다. */
    @PostMapping("/results")
    public Map<String, Object> results(@RequestBody CallingSheetController.ResultBatchBody body) {
        var results = attempts.getIfAvailable();
        if (results == null) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "RESULTS_UNAVAILABLE", "차수별 결과 저장을 사용할 수 없습니다.");
        var items = body == null ? null : body.items();
        if (items != null) for (var item : items) {
            if (item == null || item.fields() != null && !item.fields().isEmpty() || item.rounds() != null && !item.rounds().isEmpty()
                    || item.attempts() == null || item.attempts().isEmpty()
                    || item.attempts().stream().anyMatch(a -> a == null || !"create".equals(a.action())))
                throw invalid("통화 결과를 새로 저장하는 것만 할 수 있습니다.");
        }
        return results.bundle(grant(), items);
    }

    private static ApiException invalid(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "INVALID_DISTRIBUTE_REQUEST", message);
    }

    private AccessGrant grant() {
        return CallingSheetAccess.forDistribute(CurrentAccount.require(), request);
    }
}
