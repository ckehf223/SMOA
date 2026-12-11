package com.smoa.records;

import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.*;
import com.smoa.security.CurrentAccount;
import com.smoa.dailyevangelism.PersonDeletionService;

@RestController
@Profile({"local","prod"})
@RequestMapping("/api/programs/people/items/{id}/deletion")
public class PersonDeletionController {
    private final PersonDeletionService service;
    public PersonDeletionController(PersonDeletionService service){this.service=service;}
    @GetMapping public PersonDeletionService.View preview(@PathVariable String id){return service.preview(CurrentAccount.require(),id);}
    @PostMapping public PersonDeletionService.View delete(@PathVariable String id,@RequestBody PersonDeletionService.Request input){return service.change(CurrentAccount.require(),id,input,false);}
    @PostMapping("/restore") public PersonDeletionService.View restore(@PathVariable String id,@RequestBody PersonDeletionService.Request input){return service.change(CurrentAccount.require(),id,input,true);}
}
