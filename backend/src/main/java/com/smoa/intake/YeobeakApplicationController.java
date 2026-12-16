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
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.RequestBody;

import com.smoa.security.CurrentAccount;

@RestController
@Profile({"local", "prod"})
@RequestMapping("/api/programs/{program:yeobeakApplications|applicationReview}")
public class YeobeakApplicationController {
    private final YeobeakApplicationService applications;
    private final ApplicationManagementService management;

    public YeobeakApplicationController(YeobeakApplicationService applications,ApplicationManagementService management) {
        this.applications = applications;
        this.management=management;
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

    @GetMapping("/entry-options")
    public ResponseEntity<ApplicationManagementService.Options> options(@PathVariable String program,
            @RequestParam(required=false) String date,@RequestParam(required=false) String regionCode,@RequestParam(required=false) String districtCode){
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(management.options(CurrentAccount.require(),program,date,regionCode,districtCode));
    }
    @PostMapping("/items")
    public ApplicationManagementService.State create(@PathVariable String program,@RequestBody ApplicationManagementService.Create input){
        return management.create(CurrentAccount.require(),program,input);
    }
    @GetMapping("/items/{applicationId}/management")
    public ResponseEntity<ApplicationManagementService.State> state(@PathVariable String program,@PathVariable String applicationId){
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(management.state(CurrentAccount.require(),program,applicationId));
    }
    @PostMapping("/items/{applicationId}/apply")
    public ApplicationManagementService.State publish(@PathVariable String program,@PathVariable String applicationId,@RequestBody ApplicationManagementService.Publish input){
        return management.publish(CurrentAccount.require(),program,applicationId,input);
    }
    @DeleteMapping("/items/{applicationId}")
    public ResponseEntity<Void> delete(@PathVariable String program,@PathVariable String applicationId,@RequestBody ApplicationManagementService.Delete input){
        management.delete(CurrentAccount.require(),program,applicationId,input);return ResponseEntity.noContent().build();
    }
}
