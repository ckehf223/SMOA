package com.smoa.organization;

import java.time.LocalDate;
import org.springframework.context.annotation.Profile;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;
import com.smoa.security.CurrentAccount;
import com.smoa.organization.OrganizationPlan.*;

@RestController
@Profile({"local","prod"})
@RequestMapping("/api/programs/organization/data/reorganization")
public class ReorganizationController {
    private final ReorganizationService service;

    public ReorganizationController(ReorganizationService service) {
        this.service=service;
    }

    @GetMapping
    public Board load(@RequestParam String region,
                      @RequestParam @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate day) {
        return service.load(CurrentAccount.require(),region,day);
    }

    @PostMapping("/preview")
    public Review preview(@RequestBody Plan input) {
        return service.preview(CurrentAccount.require(),input);
    }

    @PostMapping("/apply")
    public Checked apply(@RequestBody Confirm input) {
        return service.apply(CurrentAccount.require(),input);
    }
}
