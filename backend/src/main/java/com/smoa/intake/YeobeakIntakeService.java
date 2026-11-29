package com.smoa.intake;

import java.text.Normalizer;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.account.UnitOfWork;
import com.smoa.callingsheet.PhoneMasker;
import com.smoa.common.ApiException;
import com.smoa.crypto.ContactVault;
import com.smoa.intake.persistence.YeobeakIntakeMapper;

@Service
@Profile({"local", "prod"})
class YeobeakIntakeService {
    private static final Set<String> DIRECTING = Set.of("커리어", "멘탈 관리", "아우라", "아이덴티티");
    private static final Set<String> PLANS = Set.of("여행", "해외 유학 / 교환학생 / 워홀", "직장 / 알바",
            "대외 활동 (동아리 / 공모전 / 인턴십)", "군입대", "기타", "없음");
    private static final Set<String> GENDERS = Set.of("남", "여");
    private static final Set<String> PLACES = Set.of("잠실", "건대", "군자", "천호");
    private static final Set<String> OCCUPATIONS = Set.of("학생", "직장인", "기타");
    private static final int MAX_FREE_FORMAT_LENGTH = 64;
    private static final Pattern BIRTH_DATE_PARTS = Pattern.compile(
            "([0-9]{4})[ ./년-]+([0-9]{1,2})[ ./월-]+([0-9]{1,2})[.일]?");
    private static final Pattern PHONE_NUMBER = Pattern.compile("\\+?[\\p{Nd}\\p{Zs}().\\p{Pd}]+");

    private final YeobeakIntakeMapper mapper;
    private final UnitOfWork transaction;
    private final ContactVault vault;
    private final ObjectMapper json;

    YeobeakIntakeService(YeobeakIntakeMapper mapper, UnitOfWork transaction, ContactVault vault, ObjectMapper json) {
        this.mapper = mapper;
        this.transaction = transaction;
        this.vault = vault;
        this.json = json;
    }

    record Accepted(String applicationId, boolean created) {
    }

    Accepted accept(YeobeakIntakeRequest request, String remoteAddress) {
        String applicationId = validate(request);
        try {
            return transaction.execute(() -> save(request, applicationId, remoteAddress));
        } catch (DuplicateKeyException error) {
            // 동시 재전송은 먼저 성공한 트랜잭션의 접수 결과를 다시 사용한다.
            if (mapper.findApplication(applicationId) != null) {
                return transaction.execute(() -> existing(applicationId));
            }
            throw error;
        }
    }

    private Accepted save(YeobeakIntakeRequest request, String applicationId, String remoteAddress) {
        if (mapper.findApplication(applicationId) != null) return existing(applicationId);

        Long documentId = mapper.findConsentDocument(request.privacyConsent().version());
        if (documentId == null || documentId < 1) {
            throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, "CONSENT_VERSION_UNKNOWN",
                    "등록된 개인정보 수집·이용 동의 문구를 확인해 주세요.");
        }

        var answers = request.answers();
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("applicationId", applicationId);
        row.put("appliedAt", LocalDateTime.ofInstant(request.submittedAt(), ZoneOffset.UTC));
        row.put("consentedAt", LocalDateTime.ofInstant(request.privacyConsent().agreedAt(), ZoneOffset.UTC));
        row.put("consentVersion", request.privacyConsent().version());
        row.put("documentId", documentId);
        row.put("name", PhoneMasker.mask(answers.name()).text());
        row.put("gender", "남".equals(answers.gender()) ? "MM" : "FM");
        row.put("birthDate", standardBirthDate(answers.birthDate(), request.submittedAt()));
        row.put("residence", PhoneMasker.mask(answers.residence()).text());
        row.put("place", answers.location());
        row.put("consultTopic", answers.directing());
        row.put("referral", PhoneMasker.mask(answers.referral()).text());
        row.put("notes", PhoneMasker.mask(answers.notes()).text());
        row.put("phoneEnvelope", vault.sealText(answers.phone(), aad(applicationId, "PHONE_ENC")));
        row.put("phoneLast4", phoneLast4(answers.phone()));
        row.put("applicationDetail", vault.sealText(applicationDetail(answers), aad(applicationId, "APPLICATION_DETAIL_ENC")));
        row.put("remoteAddress", remoteAddress == null ? "" : remoteAddress);

        saved(mapper.insertSheet(row));
        saved(mapper.insertPerson(row));
        if (!(row.get("personId") instanceof Number id) || id.longValue() < 1) throw saveFailure();
        saved(mapper.linkPerson(row));
        saved(mapper.insertConsent(row));
        saved(mapper.archiveApplication(applicationId));
        return new Accepted(applicationId, true);
    }

    private Accepted existing(String applicationId) {
        if (mapper.findArchivedApplication(applicationId) == null) {
            saved(mapper.archiveApplication(applicationId));
        }
        return new Accepted(applicationId, false);
    }

    private String applicationDetail(YeobeakIntakeRequest.Answers answers) {
        Map<String, Object> values = new LinkedHashMap<>();
        values.put("name", answers.name());
        values.put("birthDate", answers.birthDate());
        values.put("residence", answers.residence());
        values.put("directing", answers.directing());
        values.put("plans", answers.plans());
        values.put("occupation", answers.occupation());
        values.put("field", answers.field());
        values.put("availability", answers.availability());
        values.put("referral", answers.referral());
        values.put("notes", answers.notes());
        try {
            return json.writeValueAsString(values);
        } catch (JsonProcessingException error) {
            throw saveFailure();
        }
    }

    private static String validate(YeobeakIntakeRequest request) {
        if (request == null || request.privacyConsent() == null || request.answers() == null) throw invalid();
        String applicationId;
        try {
            applicationId = UUID.fromString(text(request.applicationId(), 36, true)).toString();
            if (!applicationId.equalsIgnoreCase(request.applicationId())) throw invalid();
        } catch (IllegalArgumentException error) {
            throw invalid();
        }

        Instant submittedAt = request.submittedAt();
        Instant agreedAt = request.privacyConsent().agreedAt();
        text(request.privacyConsent().version(), 40, true);
        if (submittedAt == null || agreedAt == null || agreedAt.isAfter(submittedAt)) throw invalid();

        var answers = request.answers();
        try {
            LocalDate received = LocalDate.ofInstant(submittedAt, ZoneOffset.UTC);
            LocalDate consented = LocalDate.ofInstant(agreedAt, ZoneOffset.UTC);
            if (received.getYear() > 9999 || consented.getYear() < 1900) throw invalid();
        } catch (DateTimeException error) {
            throw invalid();
        }

        text(answers.name(), 80, true);
        text(answers.residence(), 120, true);
        text(answers.field(), 200, true);
        text(answers.availability(), 400, true);
        text(answers.referral(), 100, false);
        text(answers.notes(), 2000, false);
        text(answers.birthDate(), MAX_FREE_FORMAT_LENGTH, true);
        text(answers.phone(), MAX_FREE_FORMAT_LENGTH, true);
        choice(answers.directing(), DIRECTING);
        choice(answers.gender(), GENDERS);
        choice(answers.location(), PLACES);
        choice(answers.occupation(), OCCUPATIONS);
        var plans = answers.plans();
        if (plans == null || plans.selected() == null || plans.selected().isEmpty()
                || plans.selected().size() > PLANS.size()) throw invalid();
        plans.selected().forEach(plan -> choice(plan, PLANS));
        if (plans.selected().contains("없음") && plans.selected().size() != 1) throw invalid();
        text(plans.other(), 400, plans.selected().contains("기타"));
        return applicationId;
    }

    private static String standardBirthDate(String answer, Instant submittedAt) {
        String text = Normalizer.normalize(answer, Normalizer.Form.NFKC).strip();
        try {
            LocalDate date;
            if (text.matches("[0-9]{8}")) {
                date = LocalDate.parse(text, DateTimeFormatter.BASIC_ISO_DATE);
            } else {
                var parts = BIRTH_DATE_PARTS.matcher(text);
                if (!parts.matches()) return null;
                date = LocalDate.of(Integer.parseInt(parts.group(1)), Integer.parseInt(parts.group(2)),
                        Integer.parseInt(parts.group(3)));
            }
            LocalDate received = LocalDate.ofInstant(submittedAt, ZoneOffset.UTC);
            return date.getYear() >= 1900 && !date.isAfter(received) ? date.format(DateTimeFormatter.BASIC_ISO_DATE) : null;
        } catch (DateTimeException ignored) {
            return null;
        }
    }

    private static String phoneLast4(String answer) {
        String text = Normalizer.normalize(answer, Normalizer.Form.NFKC).strip();
        if (!PHONE_NUMBER.matcher(text).matches()) return null;
        StringBuilder digits = new StringBuilder();
        text.codePoints().filter(Character::isDigit).forEach(codePoint -> digits.append(Character.digit(codePoint, 10)));
        return digits.length() >= 7 && digits.length() <= 15 ? digits.substring(digits.length() - 4) : null;
    }

    private static String text(String value, int limit, boolean required) {
        if (value == null) {
            if (required) throw invalid();
            return "";
        }
        if (value.length() > limit || required && value.isBlank()) throw invalid();
        return value;
    }

    private static void choice(String value, Set<String> allowed) {
        if (value == null || !allowed.contains(value)) throw invalid();
    }

    private static ApiException invalid() {
        return ApiException.badRequest("INVALID_APPLICATION", "신청서 필수 입력과 값 형식을 확인해 주세요.");
    }

    private static void saved(int count) {
        if (count != 1) throw saveFailure();
    }

    private static ApiException saveFailure() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "APPLICATION_SAVE_FAILED", "접수 내용을 저장하지 못했습니다.");
    }

    static String aad(String applicationId, String field) {
        return "SMOA:v1:CALLING_SHEET:application:" + applicationId + ':' + field;
    }
}
