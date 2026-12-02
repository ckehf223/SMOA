package com.smoa.imports;

import java.time.LocalDate;
import java.util.List;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.smoa.security.CurrentAccount;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile({"local","prod"})
@RequestMapping("/api/programs/daily/workbook/settings")
public class DailyConversionSettingsController {
    private final DailyConversionSettings settings;

    DailyConversionSettingsController(DailyConversionSettings settings) {this.settings=settings;}

    @GetMapping
    public DailyConversionSettings.View get() {return settings.get(CurrentAccount.require());}

    @GetMapping("/order")
    public List<DailyConversionSettings.Order> order(@RequestParam String region,@RequestParam LocalDate date) {
        return settings.order(CurrentAccount.require(),region,date);
    }

    @PutMapping
    public DailyConversionSettings.View save(@RequestBody DailyConversionSettings.Options input) throws JsonProcessingException {
        return settings.save(CurrentAccount.require(),input);
    }
}
