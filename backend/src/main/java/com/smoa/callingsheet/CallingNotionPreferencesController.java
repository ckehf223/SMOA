package com.smoa.callingsheet;

import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import com.fasterxml.jackson.databind.JsonNode;
import com.smoa.access.AccessGrant;
import com.smoa.security.CurrentAccount;
import jakarta.servlet.http.HttpServletRequest;

/** 콜링시트 공용 보기·결과 선택지. 콜링 배분하기 메뉴는 같은 설정을 그 메뉴의 권한으로 쓴다. */
@RestController
@RequestMapping({"/api/programs/callingSheetNotion/notion", "/api/programs/callingAssign/notion"})
public class CallingNotionPreferencesController {
    private final CallingNotionPreferencesService service;
    private final HttpServletRequest request;
    public CallingNotionPreferencesController(CallingNotionPreferencesService service, HttpServletRequest request) {
        this.service=service;
        this.request=request;
    }
    @GetMapping("/views") public Map<String,Object> views() { return service.readViews(grant()); }
    @PutMapping("/views") public Map<String,Object> saveViews(@RequestBody JsonNode body) { return service.saveViews(grant(),body); }
    @GetMapping("/view-order") public Map<String,Object> viewOrder() { return service.readViewOrder(grant()); }
    @PutMapping("/view-order") public Map<String,Object> saveViewOrder(@RequestBody JsonNode body) { return service.saveViewOrder(grant(),body); }
    @GetMapping("/result-options") public Map<String,Object> options() { return service.readOptions(grant()); }
    @PutMapping("/result-colors") public JsonNode saveColor(@RequestBody JsonNode body) { return service.saveColor(grant(),body); }
    @PutMapping("/result-options") public Map<String,Object> saveOptions(@RequestBody JsonNode body) { return service.saveOptions(grant(),body); }

    private AccessGrant grant() {
        var account = CurrentAccount.require();
        return request.getRequestURI().startsWith("/api/programs/callingAssign/")
                ? CallingSheetAccess.forRequest(account, request) : account;
    }
}
