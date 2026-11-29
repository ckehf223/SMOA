package com.smoa.dailyevangelism;

import java.util.Map;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.smoa.security.CurrentAccount;

@RestController
@RequestMapping("/api/programs/{program:people|dailyEvangelism}/target-editor")
public class TargetEditorController {
    private final TargetEditorService editor;
    TargetEditorController(TargetEditorService editor) { this.editor = editor; }

    @GetMapping("/options")
    public Map<String,Object> options(@PathVariable String program, @RequestParam String date,
            @RequestParam(required=false) String regionCode, @RequestParam(required=false) String districtCode) {
        return editor.options(CurrentAccount.require(), program, date, regionCode, districtCode);
    }

    @GetMapping("/items/{id}")
    public ResponseEntity<Map<String,Object>> read(@PathVariable String program, @PathVariable long id,
            @RequestParam String regionCode, @RequestParam String districtCode) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(editor.read(CurrentAccount.require(), program, regionCode, districtCode, id));
    }

    @PostMapping("/items")
    public Map<String,String> create(@PathVariable String program, @RequestBody Map<String,String> fields) {
        return Map.of("id", editor.save(CurrentAccount.require(), program, null, fields));
    }

    @PutMapping("/items/{id}")
    public Map<String,String> update(@PathVariable String program, @PathVariable long id, @RequestBody Map<String,String> fields) {
        return Map.of("id", editor.save(CurrentAccount.require(), program, id, fields));
    }
}
