package com.smoa.callingsheet;

import java.util.List;
import java.util.Map;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.program.ProgramAction;
import com.smoa.security.CurrentAccount;

import jakarta.servlet.http.HttpServletRequest;

@RestController
@RequestMapping("/api/programs/callingAssign/assignments")
public class CallingAssignmentController {
    public record Batch(List<CallingAssignmentService.Change> items) {}
    private final CallingAssignmentService service;

    public CallingAssignmentController(CallingAssignmentService service) {
        this.service = service;
    }

    public record Team(List<String> ids) {}

    @GetMapping("/defaults")
    public ResponseEntity<Map<String,Object>> defaults(HttpServletRequest request) {
        var grant = CallingSheetAccess.forRequest(CurrentAccount.require(), request);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.defaults(grant));
    }

    @PutMapping("/defaults")
    public Map<String,Object> defaults(@RequestBody Team team, HttpServletRequest request) {
        var grant = CallingSheetAccess.forRequest(CurrentAccount.require(), request)
                .restrictedTo(CallingSheetAccess.ASSIGN_PROGRAM, ProgramAction.READ);
        return service.saveDefaults(grant, team.ids());
    }

    @GetMapping
    public ResponseEntity<Map<String,Object>> history(@RequestParam String assignedFrom, @RequestParam String assignedTo,
            @RequestParam(defaultValue = "1") int page, HttpServletRequest request) {
        var grant = CallingSheetAccess.forRequest(CurrentAccount.require(), request);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.history(grant, assignedFrom, assignedTo, page));
    }

    @PostMapping
    public Map<String,Integer> save(@RequestBody Batch body, HttpServletRequest request) {
        var grant = CallingSheetAccess.forRequest(CurrentAccount.require(), request)
                .restrictedTo(CallingSheetAccess.ASSIGN_PROGRAM, ProgramAction.READ);
        return Map.of("saved", service.save(grant, body.items()));
    }
}
