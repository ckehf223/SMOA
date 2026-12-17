package com.smoa.dailyevangelism;

import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.smoa.security.CurrentAccount;

@RestController
@Profile({"local","prod"})
@RequestMapping("/api/programs/dailyEvangelism/data")
public class DailyHoldController {
    private final DailyHoldService service;
    public DailyHoldController(DailyHoldService service) { this.service=service; }
    @PostMapping("/targets/{personId}/hold")
    public DailyHoldData.Item hold(@PathVariable String personId,@RequestBody DailyHoldData.Submit input) {
        return service.hold(CurrentAccount.require(),personId,input);
    }
    @DeleteMapping("/holds/{holdId}")
    public ResponseEntity<Void> delete(@PathVariable String holdId, @RequestBody DailyHoldData.Delete input) {
        service.delete(CurrentAccount.require(),holdId,input);
        return ResponseEntity.noContent().build();
    }
    @GetMapping("/holds")
    public ResponseEntity<DailyHoldData.ListView> list(@RequestParam String regionCode,@RequestParam String districtCode) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(service.list(CurrentAccount.require(),regionCode,districtCode));
    }
}
