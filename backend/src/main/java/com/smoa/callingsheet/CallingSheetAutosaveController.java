package com.smoa.callingsheet;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.access.AccessGrant;
import com.smoa.program.ProgramAction;
import com.smoa.security.CurrentAccount;

import jakarta.servlet.http.HttpServletRequest;

/** Only the Notion menu and the assignment menu built on it expose this read/write worksheet contract. */
@RestController
@RequestMapping({"/api/programs/callingSheetNotion/items/{id:\\d{1,18}}",
        "/api/programs/callingAssign/items/{id:\\d{1,18}}"})
public class CallingSheetAutosaveController {
    private final CallingSheetAutosaveService autosave;

    public CallingSheetAutosaveController(CallingSheetAutosaveService autosave) {
        this.autosave = autosave;
    }

    @GetMapping("/worksheet")
    public ResponseEntity<CallingSheetAutosaveService.Response> read(@PathVariable long id, HttpServletRequest request) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(autosave.read(grant(request), id));
    }

    @PostMapping("/autosave")
    public ResponseEntity<CallingSheetAutosaveService.Response> save(@PathVariable long id,
            @RequestBody CallingSheetAutosaveService.Input input, HttpServletRequest request) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(autosave.save(grant(request), id, input));
    }

    private static AccessGrant grant(HttpServletRequest request) {
        // The response contains the worksheet phone. A broader WRITE scope alone cannot expose it.
        return CallingSheetAccess.forRequest(CurrentAccount.require(), request)
                .restrictedTo(CallingSheetAccess.NOTION_PROGRAM, ProgramAction.READ);
    }
}
