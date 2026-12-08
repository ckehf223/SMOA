package com.smoa.intake;

import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.smoa.security.CurrentAccount;
import com.smoa.intake.qualification.QualificationService.AssignmentOptions;

@RestController @Profile({"local","prod"})
public class ApplicationResubmissionController {
    private final ApplicationResubmissionService service;
    public ApplicationResubmissionController(ApplicationResubmissionService service){this.service=service;}
    @GetMapping("/api/programs/applicationReview/items/{id}/resubmission")
    public ResponseEntity<ApplicationResubmissionService.View> view(@PathVariable String id){
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.view(CurrentAccount.require(),id));
    }
    @PostMapping("/api/programs/applicationReview/items/{id}/resubmit")
    public ApplicationResubmissionService.Result resubmit(@PathVariable String id,@RequestBody ApplicationResubmissionService.Request input){
        return service.resubmit(CurrentAccount.require(),id,input);
    }
    @PostMapping("/api/programs/dailyEvangelism/data/holds/{id}/resubmit")
    public ApplicationResubmissionService.Result resubmitHold(@PathVariable String id,@RequestBody ApplicationResubmissionService.Request input){
        return service.resubmitHold(CurrentAccount.require(),id,input);
    }
    @PostMapping("/api/programs/dailyEvangelism/data/holds/{id}/restore")
    public ApplicationResubmissionService.Result restoreHold(@PathVariable String id,@RequestBody ApplicationResubmissionService.Restore input){
        return service.restoreHold(CurrentAccount.require(),id,input);
    }
    @GetMapping("/api/programs/dailyEvangelism/data/holds/{id}/resubmission-options")
    public AssignmentOptions options(@PathVariable String id,@RequestParam String date,@RequestParam(required=false) String regionCode,@RequestParam(required=false) String districtCode){
        return service.holdOptions(CurrentAccount.require(),id,date,regionCode,districtCode);
    }
}
