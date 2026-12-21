package com.smoa.afterreport;

import java.time.LocalDate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.smoa.security.CurrentAccount;

@RestController
@RequestMapping("/api/admin/after-telegram")
class AfterTelegramController {
    private final AfterTelegramService service;

    AfterTelegramController(AfterTelegramService service) {
        this.service = service;
    }

    @GetMapping("/preview")
    DailyActivity.Summary preview(@RequestParam(required = false) LocalDate day,
            @RequestParam(required = false) Integer commentLimit) {
        return service.preview(CurrentAccount.require(), day == null ? LocalDate.now(AfterTelegramService.SEOUL) : day, commentLimit);
    }

    @GetMapping
    ObjectNode status() {
        return service.status(CurrentAccount.require());
    }

    @PostMapping("/test-send")
    AfterTelegramService.TestResult sendTest(@RequestBody AfterTelegramService.TestSend request) {
        return service.sendTest(CurrentAccount.require(), request);
    }

    @PostMapping
    ObjectNode change(@RequestBody AfterTelegramService.Change input) {
        return service.change(CurrentAccount.require(), input);
    }
}
