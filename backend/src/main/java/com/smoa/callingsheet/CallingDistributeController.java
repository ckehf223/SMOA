package com.smoa.callingsheet;

import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import com.fasterxml.jackson.databind.JsonNode;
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
 * 콜링 배분(콜링자용 "내 콜링") API({@code /api/programs/callingDistribute/**}). 이 메뉴의 권한과 구역만으로
 * 배분된 건을 조회하고 통화 결과를 기록한다. 작성자와 관계없이 차수별 최근 결과 한 건을 수정하거나 초기화한다.
 * 담당 지정과 시트 행 편집·내보내기는 허용하지 않는다.
 * 실제 저장은 콜링시트와 같은 서비스를 거쳐 같은 검증·버전 확인·중복 방지를 쓴다.
 */
@RestController
@RequestMapping("/api/programs/callingDistribute")
public class CallingDistributeController {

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
        result.put("resultColors", preferences.readColors(grant));
        var results = attempts.getIfAvailable();
        result.put("canRecordAttempts", results != null && results.canWrite(grant));
        return result;
    }

    @GetMapping("/worksheet")
    public ResponseEntity<Map<String, Object>> worksheet(@RequestParam Map<String, String> params) {
        var grant = grant();
        var results = attempts.getIfAvailable();
        var page = results == null ? service.worksheet(grant, params)
                : results.worksheetRead(() -> service.worksheet(grant, params));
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

    @GetMapping("/result-message")
    public ResponseEntity<List<CallingSheetAttemptsService.MessageEntry>> resultMessage(
            @RequestParam String callerEmployeeId, @RequestParam String from, @RequestParam String to) {
        var grant = grant();
        var results = attempts.getIfAvailable();
        if (results == null) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "RESULTS_UNAVAILABLE", "콜링 결과를 조회할 수 없습니다.");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(results.resultMessage(grant, callerEmployeeId, from, to));
    }

    /** 콜링 결과 선택지(조회만). */
    @GetMapping("/result-options")
    public Map<String, Object> resultOptions() {
        return preferences.readOptions(grant());
    }

    @PutMapping("/result-colors")
    public JsonNode saveColor(@RequestBody JsonNode body) {
        return preferences.saveColor(grant(), body);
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

    @PostMapping("/results/change")
    public Map<String,Object> change(@RequestBody CallingSheetAttemptsService.CallerCorrection input) {
        var results = attempts.getIfAvailable();
        if (results == null) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "RESULTS_UNAVAILABLE", "차수별 결과 저장을 사용할 수 없습니다.");
        return results.correctCallerResult(grant(), input);
    }

    private static ApiException invalid(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "INVALID_DISTRIBUTE_REQUEST", message);
    }

    private AccessGrant grant() {
        return CallingSheetAccess.forDistribute(CurrentAccount.require(), request);
    }
}
