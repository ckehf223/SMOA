package com.smoa.intake.qualification;
import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.smoa.security.CurrentAccount;
@RestController @Profile({"local","prod"})
public class QualificationController {
 private final QualificationService service;
 public QualificationController(QualificationService service){this.service=service;}
 @GetMapping("/api/programs/settings/data/qualification") public QualificationService.Settings settings(){return service.settings(CurrentAccount.require());}
 @PutMapping("/api/programs/settings/data/qualification") public QualificationService.Settings save(@RequestBody QualificationRules rules){return service.saveSettings(CurrentAccount.require(),rules);}
 @GetMapping("/api/programs/{program:yeobeakApplications|applicationReview}/items/{id}/qualification")
 public ResponseEntity<QualificationService.View> view(@PathVariable String program,@PathVariable String id){return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.view(CurrentAccount.require(),program,id));}
 @GetMapping("/api/programs/dailyEvangelism/data/targets/{personId}/qualification")
 public ResponseEntity<QualificationService.DailyOpinion> dailyOpinion(@PathVariable String personId,
         @RequestParam String date,@RequestParam String regionCode,@RequestParam String districtCode) {
     return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(
             service.dailyOpinion(CurrentAccount.require(),date,regionCode,districtCode,personId));
 }
 @PutMapping("/api/programs/applicationReview/items/{id}/evaluate")
 public QualificationService.View evaluate(@PathVariable String id,@RequestBody QualificationService.EvaluateRequest input){return service.evaluate(CurrentAccount.require(),id,input);}
 @PutMapping("/api/programs/applicationReview/items/{id}/review")
 public QualificationService.View review(@PathVariable String id,@RequestBody QualificationService.ReviewRequest input){return service.review(CurrentAccount.require(),id,input);}
 @GetMapping("/api/programs/applicationReview/assignment-options")
 public QualificationService.AssignmentOptions options(@RequestParam(required=false) String regionCode,@RequestParam(required=false) String districtCode,@RequestParam(required=false) String date,@RequestParam(required=false) String applicationId){return service.options(CurrentAccount.require(),regionCode,districtCode,date,applicationId);}
}
