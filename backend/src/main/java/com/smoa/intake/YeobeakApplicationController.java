package com.smoa.intake;

import java.util.Map;

import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.security.CurrentAccount;

@RestController
@Profile({"local", "prod"})
@RequestMapping("/api/programs/{program:yeobeakApplications|applicationReview}")
public class YeobeakApplicationController {
    private final YeobeakApplicationService applications;

    public YeobeakApplicationController(YeobeakApplicationService applications) {
        this.applications = applications;
    }

    @GetMapping("/page")
    public ResponseEntity<YeobeakApplicationService.Page> page(@PathVariable String program, @RequestParam Map<String, String> filters) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(applications.page(CurrentAccount.require(), program, filters));
    }

    @GetMapping("/items/{applicationId}")
    public ResponseEntity<YeobeakApplicationService.Detail> detail(@PathVariable String program, @PathVariable String applicationId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(applications.detail(CurrentAccount.require(), program, applicationId));
    }
}
