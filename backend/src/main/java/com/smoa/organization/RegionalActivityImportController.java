package com.smoa.organization;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;

import org.springframework.context.annotation.Profile;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.util.WebUtils;

import com.smoa.common.ApiException;
import com.smoa.security.CurrentAccount;

import jakarta.servlet.http.HttpSession;

@RestController
@RequestMapping("/api/programs/regionalActivity/import")
@Profile({"local", "prod"})
class RegionalActivityImportController {
    private static final String SESSION_KEY = RegionalActivityImportController.class.getName() + ".preview";
    private static final Duration LIFE = Duration.ofMinutes(10);
    private final RegionalActivityImport importer;

    RegionalActivityImportController(RegionalActivityImport importer) {
        this.importer = importer;
    }

    record Confirm(String token) {}
    private record Pending(RegionalActivityImport.Plan plan, Instant expires, RegionalActivityImport.Applied applied) {}

    @PostMapping(value = "/preview", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    RegionalActivityImport.Preview preview(HttpSession session, @RequestParam MultipartFile file,
            @RequestParam(required = false) String month, @RequestParam(required = false) String regionCode,
            @RequestParam(required = false) String districtCode) throws IOException {
        if (file.isEmpty() || file.getSize() > RegionalActivityWorkbook.MAX_FILE) {
            throw ApiException.badRequest("INVALID_ACTIVITY_WORKBOOK", "5MB 이하의 활동기록 XLSX 파일을 선택해 주세요.");
        }
        synchronized (WebUtils.getSessionMutex(session)) {
            session.removeAttribute(SESSION_KEY);
            var plan = importer.preview(CurrentAccount.require(), file.getBytes(), month, regionCode, districtCode);
            if (plan.preview().canApply()) session.setAttribute(SESSION_KEY, new Pending(plan, Instant.now().plus(LIFE), null));
            return plan.preview();
        }
    }

    @PostMapping("/apply")
    RegionalActivityImport.Applied apply(HttpSession session, @RequestBody Confirm request) {
        synchronized (WebUtils.getSessionMutex(session)) {
            if (!(session.getAttribute(SESSION_KEY) instanceof Pending pending) || request == null
                    || !pending.plan().preview().token().equals(request.token()) || !Instant.now().isBefore(pending.expires())) {
                throw ApiException.conflict("ACTIVITY_IMPORT_EXPIRED", "미리보기가 만료되었습니다. 파일을 다시 불러와 주세요.");
            }
            if (pending.applied() != null) return pending.applied();
            var result = importer.apply(CurrentAccount.require(), pending.plan());
            session.setAttribute(SESSION_KEY, new Pending(pending.plan(), pending.expires(), result));
            return result;
        }
    }
}
