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
    private final DailyReportDraftService drafts;
    TargetEditorController(TargetEditorService editor, DailyReportDraftService drafts) {
        this.editor = editor;
        this.drafts = drafts;
    }

    @GetMapping("/options")
    public Map<String,Object> options(@PathVariable String program, @RequestParam String date,
            @RequestParam(required=false) String regionCode, @RequestParam(required=false) String districtCode) {
        return editor.options(CurrentAccount.require(), program, date, regionCode, districtCode);
    }

    @GetMapping("/items/{id}")
    public ResponseEntity<Map<String,Object>> read(@PathVariable String program, @PathVariable long id,
            @RequestParam(required=false) String date, @RequestParam String regionCode, @RequestParam String districtCode) {
        var grant = CurrentAccount.require();
        var row = DailyEvangelismRules.PROGRAM.equals(program) ? drafts.readForm(grant,date,regionCode,districtCode,id)
                : editor.read(grant,program,regionCode,districtCode,id);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(row);
    }

    @PostMapping("/items")
    public Map<String,String> create(@PathVariable String program, @RequestBody Map<String,String> fields) {
        return save(program,null,fields);
    }

    @PutMapping("/items/{id}")
    public Map<String,String> update(@PathVariable String program, @PathVariable long id, @RequestBody Map<String,String> fields) {
        return save(program,id,fields);
    }

    private Map<String,String> save(String program,Long id,Map<String,String> fields) {
        var grant = CurrentAccount.require();
        return Map.of("id",DailyEvangelismRules.PROGRAM.equals(program) ? drafts.saveForm(grant,id,fields)
                : editor.save(grant,program,id,fields));
    }
}
