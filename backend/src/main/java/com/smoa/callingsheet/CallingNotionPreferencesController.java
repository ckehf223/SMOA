package com.smoa.callingsheet;

import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import com.fasterxml.jackson.databind.JsonNode;
import com.smoa.security.CurrentAccount;

@RestController
@RequestMapping("/api/programs/callingSheetNotion/notion")
public class CallingNotionPreferencesController {
    private final CallingNotionPreferencesService service;
    public CallingNotionPreferencesController(CallingNotionPreferencesService service) { this.service=service; }
    @GetMapping("/views") public Map<String,Object> views() { return service.readViews(CurrentAccount.require()); }
    @PutMapping("/views") public Map<String,Object> saveViews(@RequestBody JsonNode body) { return service.saveViews(CurrentAccount.require(),body); }
    @GetMapping("/result-options") public Map<String,Object> options() { return service.readOptions(CurrentAccount.require()); }
    @PutMapping("/result-options") public Map<String,Object> saveOptions(@RequestBody JsonNode body) { return service.saveOptions(CurrentAccount.require(),body); }
}
