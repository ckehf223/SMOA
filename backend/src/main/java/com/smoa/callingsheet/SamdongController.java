package com.smoa.callingsheet;

import com.smoa.access.AccessGrant;
import com.smoa.calling.CallingSheetAttemptsService;
import com.smoa.common.ApiException;
import com.smoa.dailyevangelism.DailyEvangelismService;
import com.smoa.program.ProgramAction;
import com.smoa.reference.ReferenceRepository;
import com.smoa.security.CurrentAccount;
import jakarta.servlet.http.HttpServletRequest;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Pattern;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
class SamdongController {
    private static final Pattern DISTRICT = Pattern.compile("^(?:3지역\\s*)?0?(10|[1-9])\\s*구역$");
    private final CallingSheetService sheets;
    private final ObjectProvider<CallingSheetAttemptsService> attempts;
    private final ReferenceRepository reference;
    private final DailyEvangelismService roster;
    private final SamdongClient samdong;

    SamdongController(CallingSheetService sheets, ObjectProvider<CallingSheetAttemptsService> attempts,
            ReferenceRepository reference, DailyEvangelismService roster, SamdongClient samdong) {
        this.sheets = sheets;
        this.attempts = attempts;
        this.reference = reference;
        this.roster = roster;
        this.samdong = samdong;
    }

    record Input(String action, Long rowVersion, String roundCode, String attemptId, String attemptVersion,
                 String districtNumber, String category, String introducerName, String districtLeader, String meeting, String text, String version, String requestId,
                 String schoolWork, String preferredPlace, String mbti, String consultTopic, String tool, String style) {
        @Override public String toString() { return "SamdongInput"; }
    }

    record AccountInput(String action, String version, String confirm) {
        @Override public String toString() { return "SamdongAccountInput"; }
    }

    @PostMapping("/api/auth/samdong")
    ResponseEntity<?> account(@RequestBody AccountInput input) {
        var user = CurrentAccount.require();
        if (input.action() == null || !Set.of("status", "begin", "confirm", "unlink", "cancel").contains(input.action()))
            throw invalid();
        if ("confirm".equals(input.action()) && !nonce(input.confirm())
                || "unlink".equals(input.action()) && !nonce(input.version())) throw invalid();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(
                samdong.account(user.accountId(), input.action(), input.version(), input.confirm()));
    }

    private static boolean nonce(String value) {
        return value != null && value.matches("[A-Za-z0-9_-]{32}");
    }

    @PostMapping({"/api/programs/{program:callingAssign|callingDistribute}/samdong/{id}",
            "/api/programs/{program:callingAssign}/export/samdong/{id}"})
    ResponseEntity<?> prepare(@PathVariable String program, @PathVariable long id, @RequestBody Input input,
            HttpServletRequest request) {
        var current = CurrentAccount.require();
        var access = (CallingSheetAccess.DISTRIBUTE_PROGRAM.equals(program)
                ? CallingSheetAccess.forDistribute(current, request) : CallingSheetAccess.forRequest(current, request))
                .restrictedTo(CallingSheetService.PROGRAM_ID, ProgramAction.READ);
        if (input.rowVersion() == null || id < 1 || !("defaults".equals(input.action()) || "prepare".equals(input.action())))
            throw invalid();
        var calls = attempts.getIfAvailable();
        if (calls == null) throw ApiException.badRequest("RESULTS_UNAVAILABLE", "콜링 결과를 다시 확인해 주세요.");
        var row = calls.worksheetRead(() -> checkedRow(access, id, input, program));
        String last4 = row.phoneLast4() != null && row.phoneLast4().matches("[0-9]{4}") ? row.phoneLast4() : "";
        Object result;
        if ("defaults".equals(input.action())) {
            var key = row.districtKey();
            String name = key == null ? "" : reference.findDistrict(key).map(d -> d.name()).orElse("");
            var matcher = DISTRICT.matcher(name.strip());
            String leader = roster.districtLeader(access, key, LocalDate.now(ZoneId.of("Asia/Seoul")));
            result = Map.of("districtNumber", matcher.matches() ? matcher.group(1) : "", "districtLeader", leader, "phoneLast4", last4);
        } else {
            if (input.text() == null || input.text().isBlank() || input.text().length() > 12000
                    || input.category() == null || !Set.of("노방", "소셜링").contains(input.category())
                    || !clean(input.districtNumber()).matches("(?:[1-9]|10)?")
                    || !clean(input.meeting()).matches("(?:\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2})?")
                    || clean(row.targetName()).isBlank()) throw invalid();
            String introducer = clean(input.introducerName());
            if (introducer.isBlank() || introducer.contains("|")) throw invalid();
            var recruitment = new SamdongClient.Recruitment(clean(row.sexCode()), clean(row.ageText()), last4,
                    line(input.schoolWork()), line(row.residence()), line(input.tool()), line(input.preferredPlace()),
                    line(input.consultTopic()), clean(input.mbti()), line(input.style()));
            result = samdong.send(current.accountId(), input.version(), input.requestId(), new SamdongClient.Form(clean(input.districtNumber()), clean(row.targetName()),
                    input.category(), introducer, clean(input.districtLeader()), clean(input.meeting()),
                    PhoneMasker.maskForDisplay(input.text()), recruitment));
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(result);
    }

    // Recheck scope, the assignment and the displayed attempt at both steps. Never fetch the phone.
    private SheetRow checkedRow(AccessGrant access, long id, Input input, String program) {
        var row = sheets.get(access, id, false);
        if (row.rowVersion() != input.rowVersion()) throw CallingSheetService.versionConflict();
        var item = sheets.worksheetItems(access, java.util.List.of(row), false).getFirst();
        Object call;
        if (input.roundCode() != null) {
            if (!(CallingSheetAccess.DISTRIBUTE_PROGRAM.equals(program) || CallingSheetAccess.ASSIGN_PROGRAM.equals(program))
                    || row.rounds().stream().noneMatch(r -> input.roundCode().equals(r.code())
                    && (r.callerEmployeeId() != null || r.callerName() != null && !r.callerName().isBlank())))
                throw CallingSheetService.versionConflict();
            call = item.get("roundResults") instanceof Map<?,?> rounds ? rounds.get(input.roundCode()) : null;
            String result = call instanceof Map<?,?> saved ? (String) saved.get("result")
                    : MigratedRoundResults.read(row.sourceEnc()).get(input.roundCode());
            if (!CallingSheetService.isManpik(result)) throw CallingSheetService.versionConflict();
        } else {
            if (CallingSheetAccess.DISTRIBUTE_PROGRAM.equals(program) || !CallingSheetService.isManpik(row.callResult()))
                throw CallingSheetService.versionConflict();
            call = item.get("latestAttempt");
            if (call instanceof Map<?,?> latest && !CallingSheetService.isManpik((String) latest.get("result"))) call = null;
        }
        Map<?,?> data = call instanceof Map<?,?> map ? map : Map.of();
        if (!Objects.equals(input.attemptId(), data.get("id")) || !Objects.equals(input.attemptVersion(), data.get("rowVersion")))
            throw CallingSheetService.versionConflict();
        return row;
    }

    private static String line(String text) {
        String value = Objects.toString(text, "").strip();
        if (value.length() > 200 || value.matches("(?s).*[\\p{Cc}\\p{Zl}\\p{Zp}].*")) throw invalid();
        return PhoneMasker.maskForDisplay(value);
    }

    private static String clean(String text) {
        String value = Objects.toString(text, "").strip();
        if (value.length() > 60 || value.matches("(?s).*[\\p{Cc}\\p{Zl}\\p{Zp}].*")) throw invalid();
        return PhoneMasker.maskForDisplay(value);
    }

    private static ApiException invalid() {
        return ApiException.badRequest("INVALID_SAMDONG", "대상자와 만픽 양식의 입력 내용을 확인해 주세요.");
    }
}
