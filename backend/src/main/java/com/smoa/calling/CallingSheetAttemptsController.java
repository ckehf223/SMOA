package com.smoa.calling;

import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.smoa.security.CurrentAccount;
import com.smoa.access.AccessGrant;
import com.smoa.callingsheet.CallingSheetAccess;
import jakarta.servlet.http.HttpServletRequest;

@RestController
@Profile({"local", "prod", "local-memory & calling-round-preview"})
@RequestMapping({"/api/programs/callingSheet/items/{id:\\d{1,18}}/attempts",
        "/api/programs/callingSheetNotion/items/{id:\\d{1,18}}/attempts",
        "/api/programs/callingAssign/items/{id:\\d{1,18}}/attempts"})
public class CallingSheetAttemptsController {
    private final CallingSheetAttemptsService preview;
    private final HttpServletRequest request;
    public CallingSheetAttemptsController(CallingSheetAttemptsService preview, HttpServletRequest request) {
        this.preview = preview;
        this.request = request;
    }
    @GetMapping
    public ResponseEntity<List<Map<String, Object>>> history(@PathVariable long id) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(preview.history(grant(), id));
    }
    @PostMapping
    public ResponseEntity<Map<String, Object>> save(@PathVariable long id, @RequestBody CallingSheetAttemptsService.Input input) {
        return ResponseEntity.status(201).cacheControl(CacheControl.noStore()).body(preview.save(grant(), id, input));
    }
    @PutMapping
    public ResponseEntity<Map<String,Object>> edit(@PathVariable long id, @RequestBody CallingSheetAttemptsService.EditInput input) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(preview.edit(grant(), id, input));
    }
    @PostMapping("/reset")
    public ResponseEntity<Map<String,Object>> reset(@PathVariable long id, @RequestBody CallingSheetAttemptsService.ResetInput input) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(preview.reset(grant(), id, input));
    }

    private AccessGrant grant() { return CallingSheetAccess.forRequest(CurrentAccount.require(), request); }
}
