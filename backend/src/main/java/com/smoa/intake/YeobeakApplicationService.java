package com.smoa.intake;

import java.io.IOException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonUnwrapped;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.access.AccessGrant;
import com.smoa.callingsheet.PhoneMasker;
import com.smoa.callingsheet.ScopeSpec;
import com.smoa.common.ApiException;
import com.smoa.crypto.ContactCrypto.ContactCryptoException;
import com.smoa.crypto.ContactVault;
import com.smoa.intake.persistence.YeobeakApplicationMapper;
import com.smoa.program.ProgramAction;
import com.smoa.reference.ReferenceRepository;

@Service
@Profile({"local", "prod"})
public class YeobeakApplicationService {
    public static final String PROGRAM = "yeobeakApplications";
    private static final ZoneId KOREA = ZoneId.of("Asia/Seoul");
    private static final Set<String> ASSIGNMENTS = Set.of("all", "assigned", "unassigned", "cancelled");

    private final YeobeakApplicationMapper mapper;
    private final ReferenceRepository reference;
    private final ContactVault vault;
    private final ObjectMapper json;
    private final String libraryId;

    YeobeakApplicationService(YeobeakApplicationMapper mapper, ReferenceRepository reference, ContactVault vault,
            ObjectMapper json, com.smoa.config.LibraryContext library) {
        this.mapper = mapper;
        this.reference = reference;
        this.vault = vault;
        this.json = json;
        this.libraryId = library.id();
    }

    public record Summary(String applicationId, String submittedAt, String name, String phoneLast4, String gender,
            String birthDate, String location, String regionCode, String districtCode, String districtName,
            boolean assigned, String personId, boolean findingCancelled,
            @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String phone, String qualificationStatus, String qualificationDecision,
            boolean manual,boolean businessApplied) {
        @Override public String toString() { return "Summary[applicationId=" + applicationId + ", contact=redacted]"; }
    }

    public record PageItem(@JsonUnwrapped Summary summary, String referral) {
        @Override public String toString() { return "PageItem[applicationId=" + summary.applicationId() + ", details=redacted]"; }
    }

    public record Page(List<PageItem> items, long total, int page, int size) { }

    public record Plans(List<String> selected, String other) { }

    // 열람 전용 응답은 관리자용 Summary가 확장돼도 새 항목이 자동으로 노출되지 않게 분리한다.
    public record ViewerItem(String applicationId, String submittedAt, String name, String gender,
            String phoneLast4, String districtName, String location, String referral) {
        @Override public String toString() { return "ViewerItem[redacted]"; }
    }

    public record ViewerPage(List<ViewerItem> items, long total, int page, int size) { }

    public record ViewerDetail(@JsonUnwrapped ViewerItem item, String age, String directing, Plans plans,
            String occupation, String field, String availability, String notes, String phone) {
        @Override public String toString() { return "ViewerDetail[redacted]"; }
    }

    public record ViewerPhone(String phone) {
        @Override public String toString() { return "ViewerPhone[redacted]"; }
    }

    public record Detail(@JsonUnwrapped Summary summary, String originalBirthDate, String age, String residence, String directing, Plans plans,
            String occupation, String field, String availability, String referral, String notes,
            boolean consented, String consentVersion, String consentedAt, ApplicationSource source) { }

    public record Filter(String qLike, String phoneLast4, LocalDateTime from, LocalDateTime until,
            String assignment, String place, int page, int size, long offset) { }

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record OriginalAnswers(String name, String birthDate, String residence, String directing, Plans plans, String occupation,
            String field, String availability, String referral, String notes, ApplicationSource source) {
        @Override
        public String toString() {
            return "OriginalAnswers[redacted]";
        }
    }

    @Transactional(readOnly = true)
    public Page page(AccessGrant grant, Map<String, String> filters) { return page(grant, PROGRAM, filters); }

    @Transactional(readOnly = true)
    public Page page(AccessGrant grant, String program, Map<String, String> filters) {
        requireRead(grant,program);
        Filter filter = parse(filters);
        var scope = scope(grant, program);
        if (scope.isEmpty()) return new Page(List.of(), 0, filter.page(), filter.size());

        var districts = scope.districtPairs();
        long total = mapper.count(filter, scope.unassigned(), districts, libraryId);
        var items = filter.offset() < total ? mapper.page(filter, scope.unassigned(), districts, libraryId).stream()
                .map(row -> new PageItem(summary(row, value(row, "name"), false), referral(row))).toList() : List.<PageItem>of();
        return new Page(items, total, filter.page(), filter.size());
    }

    @Transactional(readOnly = true)
    public Detail detail(AccessGrant grant, String applicationId) { return detail(grant,PROGRAM,applicationId); }

    @Transactional(readOnly = true)
    public Detail detail(AccessGrant grant, String program, String applicationId) {
        requireRead(grant,program);
        String id = canonicalId(applicationId);
        var scope = scope(grant, program);
        if (scope.isEmpty()) throw notFound();
        var row = mapper.detail(id, scope.unassigned(), scope.districtPairs(), libraryId);
        if (row == null || row.isEmpty()) throw notFound();

        OriginalAnswers answers = readAnswers(id, value(row, "applicationDetail"));
        var summary = summary(row, answers.name() == null ? value(row, "name") : answers.name(), true);
        return new Detail(summary, masked(answers.birthDate()), submittedAge(answers.birthDate(), summary.submittedAt()),
                masked(answers.residence()), masked(answers.directing()),
                maskedPlans(answers.plans()), masked(answers.occupation()),
                masked(answers.field()), masked(answers.availability()), masked(answers.referral()), masked(answers.notes()),
                "Y".equals(value(row, "consentInd")), masked(value(row, "consentVersion")), value(row, "consentedAt"), answers.source() == null ? ApplicationSource.YEOBAEK : answers.source());
    }

    // 전용 세션을 확인한 열람 컨트롤러에서만 사용한다. 요청으로 구역이나 업무 상태를 지정하지 않는다.
    @Transactional(readOnly = true)
    public ViewerPage viewerPage(Map<String, String> filters) {
        if (filters == null || !Set.of("q", "referral", "from", "to", "page", "size").containsAll(filters.keySet())) {
            throw invalidFilters();
        }
        Filter filter = parse(filters);
        String referral = text(filters.get("referral"), 100);
        var districts = viewerDistricts();
        if (referral != null) return viewerByReferral(filter, districts, referral);
        long total = mapper.viewerCount(filter, districts, libraryId);
        var items = filter.offset() < total ? mapper.viewerPage(filter, districts, libraryId).stream()
                .map(row -> viewerItem(row, value(row, "name"), referral(row))).toList() : List.<ViewerItem>of();
        return new ViewerPage(items, total, filter.page(), filter.size());
    }

    // 추천인이 암호화된 원본에만 남은 건도 포함해 일치 여부를 먼저 판정한 뒤 요청한 페이지만 보관한다.
    private ViewerPage viewerByReferral(Filter filter, List<Map<String, String>> districts, String query) {
        String needle = query.toLowerCase(Locale.ROOT);
        var items = new ArrayList<ViewerItem>(filter.size());
        long total = 0;
        try (var rows = mapper.viewerReferralCandidates(filter, likePattern(needle), districts, libraryId)) {
            for (var row : rows) {
                String name = referral(row);
                if (name == null || !name.toLowerCase(Locale.ROOT).contains(needle)) continue;
                if (total >= filter.offset() && items.size() < filter.size()) {
                    items.add(viewerItem(row, value(row, "name"), name));
                }
                total++;
            }
        } catch (IOException unavailable) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "APPLICATION_SEARCH_UNAVAILABLE",
                    "신청서를 검색할 수 없습니다. 잠시 후 다시 시도해 주세요.");
        }
        return new ViewerPage(List.copyOf(items), total, filter.page(), filter.size());
    }

    @Transactional(readOnly = true)
    ViewerDetail viewerDetail(String applicationId) {
        String id = canonicalId(applicationId);
        var row = mapper.viewerDetail(id, viewerDistricts(), libraryId);
        if (row == null || row.isEmpty()) throw notFound();

        OriginalAnswers answers = readAnswers(id, value(row, "applicationDetail"));
        var item = viewerItem(row, answers.name() == null ? value(row, "name") : answers.name(),
                masked(answers.referral()));
        return new ViewerDetail(item, submittedAge(answers.birthDate(), item.submittedAt()),
                masked(answers.directing()), maskedPlans(answers.plans()), masked(answers.occupation()),
                masked(answers.field()), masked(answers.availability()), masked(answers.notes()),
                phone(id, value(row, "phoneEnvelope")));
    }

    // 상세를 열어 둔 동안 공유가 중지될 수 있으므로 복사 시점에도 해당 건의 열람 범위를 확인한다.
    @Transactional(readOnly = true)
    ViewerPhone viewerPhone(String applicationId) {
        String id = canonicalId(applicationId);
        String envelope = mapper.viewerPhone(id, viewerDistricts(), libraryId);
        if (envelope == null || envelope.isBlank()) throw notFound();
        return new ViewerPhone(phone(id, envelope));
    }

    private List<Map<String, String>> viewerDistricts() {
        return new ScopeSpec(true, reference.activeDistricts()).districtPairs();
    }

    private static ViewerItem viewerItem(Map<String, Object> row, String name, String maskedReferral) {
        return new ViewerItem(value(row, "applicationId"), value(row, "submittedAt"), masked(name),
                masked(value(row, "gender")), phoneLast4(row), masked(value(row, "districtName")),
                masked(value(row, "location")), maskedReferral);
    }

    private static Plans maskedPlans(Plans plans) {
        var selected = plans == null || plans.selected() == null ? List.<String>of()
                : plans.selected().stream().filter(Objects::nonNull).map(YeobeakApplicationService::masked).toList();
        return new Plans(selected, plans == null ? null : masked(plans.other()));
    }

    private static String submittedAge(String answer, String submittedAt) {
        if (submittedAt == null) return null;
        try {
            return YeobeakAge.parse(answer, Instant.parse(submittedAt)).displayAge();
        } catch (DateTimeParseException ignored) {
            return null;
        }
    }

    private OriginalAnswers readAnswers(String applicationId, String envelope) {
        try {
            if (envelope != null) {
                String plaintext = vault.openText(envelope, YeobeakIntakeService.aad(applicationId, "APPLICATION_DETAIL_ENC"));
                OriginalAnswers answers = json.readValue(plaintext, OriginalAnswers.class);
                if (answers != null) return answers;
            }
        } catch (ContactCryptoException | JsonProcessingException ignored) {
            // 원문·봉투가 예외 정보에 포함되지 않도록 응답에는 정해진 메시지만 담는다.
        }
        throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "APPLICATION_DETAIL_UNAVAILABLE",
                "보관된 신청서 내용을 확인할 수 없습니다. 관리자에게 문의해 주세요.");
    }

    private String referral(Map<String, Object> row) {
        String referral = value(row, "referral");
        if (referral == null && value(row, "applicationDetail") != null) {
            try { referral = readAnswers(value(row, "applicationId"), value(row, "applicationDetail")).referral(); }
            catch (ApiException unavailable) { /* A damaged archived answer must not block the receipt list. */ }
        }
        return masked(referral);
    }

    private Summary summary(Map<String, Object> row, String name, boolean includePhone) {
        String region = value(row, "regionCode");
        String district = value(row, "districtCode");
        return new Summary(value(row, "applicationId"), value(row, "submittedAt"), masked(name),
                phoneLast4(row), value(row, "gender"), value(row, "birthDate"),
                masked(value(row, "location")), masked(region), masked(district), masked(value(row, "districtName")),
                region != null && district != null && value(row,"personId") != null && !Set.of("PENDING","CANCELLED").contains(Objects.toString(row.get("qualificationStatus"),"")),  value(row, "personId"),
                List.of("1","true").contains(Objects.toString(row.get("findingCancelled"),"")), includePhone ? phone(value(row,"applicationId"), value(row,"phoneEnvelope")) : null, value(row,"qualificationStatus"), value(row,"qualificationDecision"),
                List.of("1","true").contains(Objects.toString(row.get("manual"),"")),List.of("1","true").contains(Objects.toString(row.get("businessApplied"),"")));
    }

    private static String phoneLast4(Map<String, Object> row) {
        String last4 = value(row, "phoneLast4");
        return last4 != null && last4.matches("[0-9]{4}") ? last4 : null;
    }

    private String phone(String id, String envelope) {
        if (envelope==null || envelope.isBlank()) return null;
        try { return vault.openText(envelope,YeobeakIntakeService.aad(id,"PHONE_ENC")); }
        catch (ContactCryptoException ex) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE,"APPLICATION_PHONE_UNAVAILABLE","신청서 연락처를 확인할 수 없습니다.");
        }
    }

    private static String masked(String text) {
        return PhoneMasker.maskForDisplay(text);
    }

    private static String value(Map<String, Object> row, String key) {
        Object value = row.get(key);
        return value == null ? null : value.toString();
    }

    private static Filter parse(Map<String, String> filters) {
        String query = text(filters.get("q"), 100);
        String last4 = query != null && query.matches("[0-9]{4}") ? query : null;
        String qLike = query == null ? null : likePattern(query);
        LocalDate from = date(filters.get("from"));
        LocalDate until = date(filters.get("to"));
        if (from != null && until != null && from.isAfter(until)) throw invalidFilters();
        String assignment = text(filters.get("assignment"), 16);
        if (assignment == null) assignment = "all";
        if (!ASSIGNMENTS.contains(assignment)) throw invalidFilters();
        int page = number(filters.get("page"), 1, 10_000);
        int size = number(filters.get("size"), 25, 100);
        return new Filter(qLike, last4, utc(from), utc(until == null ? null : until.plusDays(1)), assignment,
                text(filters.get("place"), 100), page, size, (long) (page - 1) * size);
    }

    private static String likePattern(String query) {
        return '%' + query.replace("!", "!!").replace("%", "!%").replace("_", "!_") + '%';
    }

    private static String text(String value, int max) {
        if (value == null || value.isBlank()) return null;
        String clean = value.strip();
        if (clean.length() > max || clean.codePoints().anyMatch(Character::isISOControl)) throw invalidFilters();
        return clean;
    }

    private static int number(String value, int defaultValue, int max) {
        if (value == null || value.isBlank()) return defaultValue;
        try {
            int result = Integer.parseInt(value);
            if (result >= 1 && result <= max) return result;
        } catch (NumberFormatException ignored) {
            // 형식과 범위 오류는 같은 응답으로 처리한다.
        }
        throw invalidFilters();
    }

    private static LocalDate date(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            LocalDate day = LocalDate.parse(value);
            if (day.getYear() >= 1900 && day.getYear() <= 9998) return day;
        } catch (DateTimeParseException ignored) {
            // DB가 저장할 수 있는 날짜와 형식만 받는다.
        }
        throw invalidFilters();
    }

    private static LocalDateTime utc(LocalDate day) {
        return day == null ? null : day.atStartOfDay(KOREA).withZoneSameInstant(ZoneOffset.UTC).toLocalDateTime();
    }

    private static String canonicalId(String raw) {
        if (raw != null && raw.length() == 36) {
            try {
                String id = UUID.fromString(raw).toString();
                if (id.equalsIgnoreCase(raw)) return id;
            } catch (IllegalArgumentException ignored) {
                // 존재하지 않는 번호와 같은 응답으로 처리한다.
            }
        }
        throw notFound();
    }

    private ScopeSpec scope(AccessGrant grant,String program) {
        var original=ScopeSpec.of(grant,reference);
        return "applicationReview".equals(program) ? new ScopeSpec(true,original.districts()) : original;
    }

    private static void requireRead(AccessGrant grant,String program) {
        if (!java.util.Set.of(PROGRAM,"applicationReview").contains(program) || !grant.canAll(program, ProgramAction.ACCESS, ProgramAction.READ)) {
            throw ApiException.forbidden("APPLICATION_ACCESS_DENIED", "신청서 조회 권한을 확인해 주세요.");
        }
    }

    private static ApiException invalidFilters() {
        return ApiException.badRequest("INVALID_APPLICATION_FILTERS", "신청서 검색 조건을 확인해 주세요.");
    }

    private static ApiException notFound() {
        return ApiException.notFound("신청서를 찾을 수 없습니다.");
    }
}
