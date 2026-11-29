package com.smoa.records;

import java.util.List;
import java.util.Map;

import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.*;
import com.smoa.security.CurrentAccount;

@RestController
@Profile({"local","prod"})
@RequestMapping("/api/programs/activities/time-segments")
public class ActivityTimeController {
    private final ActivityTimeService service;

    ActivityTimeController(ActivityTimeService service) {
        this.service = service;
    }

    @GetMapping("/members")
    public List<Map<String,Object>> members(@RequestParam String regionCode, @RequestParam String districtCode, @RequestParam String date) {
        return service.members(CurrentAccount.require(),regionCode,districtCode,date);
    }

    @GetMapping("/{id}")
    public Map<String,Object> read(@PathVariable long id) {
        return service.read(CurrentAccount.require(),id);
    }

    @PostMapping
    public Map<String,String> create(@RequestBody Map<String,String> fields) {
        return service.create(CurrentAccount.require(),fields);
    }

    @PutMapping("/{id}")
    public Map<String,String> update(@PathVariable long id, @RequestBody Map<String,String> fields) {
        return service.update(CurrentAccount.require(),id,fields);
    }
}
