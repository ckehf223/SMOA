package com.smoa.calling;

import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.smoa.security.CurrentAccount;

@RestController
@Profile({"local", "prod", "local-memory & calling-round-preview"})
@RequestMapping("/api/programs/callingSheet/items/{id:\\d{1,18}}/attempts")
public class CallingSheetAttemptsController {
    private final CallingSheetAttemptsService preview;
    public CallingSheetAttemptsController(CallingSheetAttemptsService preview) { this.preview = preview; }
    @GetMapping
    public ResponseEntity<List<Map<String, Object>>> history(@PathVariable long id) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(preview.history(CurrentAccount.require(), id));
    }
    @PostMapping
    public ResponseEntity<Map<String, Object>> save(@PathVariable long id, @RequestBody CallingSheetAttemptsService.Input input) {
        return ResponseEntity.status(201).cacheControl(CacheControl.noStore()).body(preview.save(CurrentAccount.require(), id, input));
    }
}
