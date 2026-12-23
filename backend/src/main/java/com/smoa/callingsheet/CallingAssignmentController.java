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
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.program.ProgramAction;
import com.smoa.security.CurrentAccount;

import jakarta.servlet.http.HttpServletRequest;

@RestController
@RequestMapping("/api/programs/callingAssign")
public class CallingAssignmentController {
    public record Batch(List<CallingAssignmentService.Change> items) {}
    private final CallingAssignmentService service;

    public CallingAssignmentController(CallingAssignmentService service) {
        this.service = service;
    }

    @RequestMapping(value = "/export/manpik", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseEntity<List<Map<String,Object>>> manpik(@RequestParam Map<String,String> params,
            @RequestBody(required = false) Map<String,String> selection, HttpServletRequest request) {
        var grant = CallingSheetAccess.forRequest(CurrentAccount.require(), request)
                .restrictedTo(CallingSheetService.PROGRAM_ID, ProgramAction.READ);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.manpik(grant, params, selection));
    }

    public record Team(List<String> ids) {}

    @GetMapping("/assignments/defaults")
    public ResponseEntity<Map<String,Object>> defaults(HttpServletRequest request) {
        var grant = CallingSheetAccess.forRequest(CurrentAccount.require(), request);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.defaults(grant));
    }

    @PutMapping("/assignments/defaults")
    public Map<String,Object> defaults(@RequestBody Team team, HttpServletRequest request) {
        var grant = CallingSheetAccess.forRequest(CurrentAccount.require(), request)
                .restrictedTo(CallingSheetAccess.ASSIGN_PROGRAM, ProgramAction.READ);
        return service.saveDefaults(grant, team.ids());
    }

    @GetMapping("/assignments")
    public ResponseEntity<Map<String,Object>> history(@RequestParam String assignedFrom, @RequestParam String assignedTo,
            @RequestParam(defaultValue = "1") int page, HttpServletRequest request) {
        var grant = CallingSheetAccess.forRequest(CurrentAccount.require(), request);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.history(grant, assignedFrom, assignedTo, page));
    }

    @GetMapping("/assignments/history")
    public ResponseEntity<List<CallingAssignmentService.HistoryEvent>> roundHistory(@RequestParam long id,
            @RequestParam String code, @RequestParam long rowVersion, HttpServletRequest request) {
        var grant = CallingSheetAccess.forRequest(CurrentAccount.require(), request);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.roundHistory(grant, id, code, rowVersion));
    }

    public record DateChange(Long id, Long rowVersion, String code, String assignedDate) {}
    public record DateBatch(String assignedDate, List<CallingAssignmentService.DateTarget> items) {}

    @PutMapping("/assignments/date")
    public Map<String,String> changeDate(@RequestBody DateChange body, HttpServletRequest request) {
        var grant = CallingSheetAccess.forRequest(CurrentAccount.require(), request)
                .restrictedTo(CallingSheetAccess.ASSIGN_PROGRAM, ProgramAction.READ);
        var target = new CallingAssignmentService.DateTarget(body.id(), body.rowVersion(), body.code());
        var dates = service.changeDates(grant, body.assignedDate(), List.of(target));
        return Map.of("assignedAt", dates.get(body.id()).get(body.code()));
    }

    @PutMapping("/assignments/date/batch")
    public Map<String,Integer> changeDates(@RequestBody DateBatch body, HttpServletRequest request) {
        var grant = CallingSheetAccess.forRequest(CurrentAccount.require(), request)
                .restrictedTo(CallingSheetAccess.ASSIGN_PROGRAM, ProgramAction.READ);
        service.changeDates(grant, body.assignedDate(), body.items());
        return Map.of("saved", body.items().size());
    }

    @PostMapping("/assignments")
    public Map<String,Integer> save(@RequestBody Batch body, HttpServletRequest request) {
        var grant = CallingSheetAccess.forRequest(CurrentAccount.require(), request)
                .restrictedTo(CallingSheetAccess.ASSIGN_PROGRAM, ProgramAction.READ);
        return Map.of("saved", service.save(grant, body.items()));
    }
}
