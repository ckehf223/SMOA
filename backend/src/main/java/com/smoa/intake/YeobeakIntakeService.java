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
import java.util.Objects;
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
import com.smoa.intake.ApplicationManagementService.Destination;
import com.smoa.common.ApiException;
import com.smoa.crypto.ContactVault;
import com.smoa.dailyevangelism.DailyEvangelismService;
import com.smoa.intake.persistence.YeobeakIntakeMapper;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.MemberNames;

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
    private static final Pattern PHONE_NUMBER = Pattern.compile("\\+?[\\p{Nd}\\p{Zs}().\\p{Pd}]+");
    private static final DateTimeFormatter FIND_TIME = DateTimeFormatter.ofPattern("HHmm");

    private final YeobeakIntakeMapper mapper;
    private final UnitOfWork transaction;
    private final ContactVault vault;
    private final ObjectMapper json;
    private final DailyEvangelismService daily;
    private final com.smoa.intake.qualification.QualificationService qualification;

    YeobeakIntakeService(YeobeakIntakeMapper mapper, UnitOfWork transaction, ContactVault vault, ObjectMapper json,
            DailyEvangelismService daily) {
        this(mapper,transaction,vault,json,daily,null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    YeobeakIntakeService(YeobeakIntakeMapper mapper, UnitOfWork transaction, ContactVault vault, ObjectMapper json,
            DailyEvangelismService daily, com.smoa.intake.qualification.QualificationService qualification) {
        this.qualification = qualification;
        this.mapper = mapper;
        this.transaction = transaction;
        this.vault = vault;
        this.json = json;
        this.daily = daily;
    }

    record Accepted(String applicationId, boolean created) {
    }

    Accepted accept(YeobeakIntakeRequest request, String remoteAddress) {
        String applicationId = validate(request);
        try {
            return transaction.execute(() -> save(request, applicationId, remoteAddress));
        } catch (DuplicateKeyException error) {
            // 동시 재전송은 먼저 성공한 트랜잭션의 접수 결과를 다시 사용한다.
            return transaction.execute(() -> {
                if (!alreadyAccepted(applicationId)) throw error;
                return new Accepted(applicationId, false);
            });
        }
    }

    private Accepted save(YeobeakIntakeRequest request, String applicationId, String remoteAddress) {
        return save(request,applicationId,remoteAddress,null,null,false,Destination.ALL,false);
    }

    Accepted publishManual(YeobeakIntakeRequest request,String remoteAddress,Map<String,Object> employee,LocalDate day,Destination destination) {
        String id=validate(request);
        if(destination==null||!assignable(employee))throw invalid();
        return save(request,id,remoteAddress,employee,day,true,destination,false);
    }

    // Only the locked management flow may extend a stand-alone sheet. Public intake stays idempotent.
    Accepted attachDaily(YeobeakIntakeRequest request,String remoteAddress,Map<String,Object> employee,LocalDate day) {
        String id=validate(request);
        if(!assignable(employee) || !mapper.callingOnly(id) || mapper.findApplication(id)==null
                || mapper.findDeletedApplication(id)!=null || mapper.findArchivedApplication(id)!=null) throw invalid();
        return save(request,id,remoteAddress,employee,day,true,Destination.DAILY,true);
    }

    private Accepted save(YeobeakIntakeRequest request,String applicationId,String remoteAddress,
            Map<String,Object> selectedEmployee,LocalDate selectedDay,boolean manual,Destination destination,boolean attach) {
        if (!attach && alreadyAccepted(applicationId)) return new Accepted(applicationId, false);

        Long documentId = mapper.findConsentDocument(request.privacyConsent().version());
        if (documentId == null || documentId < 1) {
            throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, "CONSENT_VERSION_UNKNOWN",
                    "등록된 개인정보 수집·이용 동의 문구를 확인해 주세요.");
        }

        if (qualification != null) qualification.lockWrites();
        var answers = request.answers();
        var submittedInKorea = request.submittedAt().atOffset(ZoneOffset.ofHours(9));
        LocalDate day = submittedInKorea.toLocalDate();
        var facts = new com.smoa.intake.qualification.QualificationRules.Facts(answers.birthDate(),answers.occupation(),
                answers.field(),answers.availability(),answers.residence(),java.util.Map.of(),null);
        var assessment = qualification == null ? null : qualification.assess(facts,day);
        String referral = answers.referral();
        Map<String,Object> introducer = selectedEmployee;
        if (!manual && referral != null && !referral.isBlank()) {
            String rosterDate=day.format(java.time.format.DateTimeFormatter.BASIC_ISO_DATE);
            var matches=MemberNames.matching(mapper.members(rosterDate),referral,member -> Objects.toString(member.get("name"),""));
            if (matches.size()==1) {
                introducer=matches.getFirst();
                referral=Objects.toString(introducer.get("name"),referral);
            }
        }
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("foundTime", submittedInKorea.format(FIND_TIME));
        row.put("type1", "GC");
        row.put("type2", "노방");
        row.put("tool", "여백");
        row.put("autoAssigned",false);
        // Qualification is advisory; only the matched referrer and report state control routing.
        LocalDate findingDay=selectedDay==null?day:selectedDay;
        if (assignable(introducer) && (manual || daily.lockUnconfirmedDay(new DistrictKey(
                (String)introducer.get("regionCode"),(String)introducer.get("districtCode")),findingDay))) {
            row.put("autoAssigned",true);
            row.put("employeeId",introducer.get("memberId"));
            row.put("employeeName",introducer.get("name"));
            for (String key : java.util.List.of("regionCode","districtCode","regionName","districtName","className"))
                row.put(key,introducer.get(key));
            row.put("findDate",findingDay.format(java.time.format.DateTimeFormatter.BASIC_ISO_DATE));
        }
        row.put("applicationId", applicationId);
        row.put("appliedAt", LocalDateTime.ofInstant(request.submittedAt(), ZoneOffset.UTC));
        row.put("consentedAt", LocalDateTime.ofInstant(request.privacyConsent().agreedAt(), ZoneOffset.UTC));
        row.put("consentVersion", request.privacyConsent().version());
        row.put("documentId", documentId);
        row.put("name", PhoneMasker.mask(answers.name()).text());
        row.put("gender", "남".equals(answers.gender()) ? "MM" : "FM");
        var age = YeobeakAge.parse(answers.birthDate(), request.submittedAt());
        row.put("birthDate", age.birthDate());
        // Business age must not depend on enabled/available qualification settings.
        row.put("personAge", age.personAge());
        row.put("callingAge", age.personAge());
        row.put("residence", PhoneMasker.mask(answers.residence()).text());
        row.put("place", answers.location());
        row.put("consultTopic", answers.directing());
        row.put("referral", PhoneMasker.mask(referral).text());
        row.put("notes", PhoneMasker.mask(answers.notes()).text());
        row.put("phoneEnvelope", vault.sealText(answers.phone(), aad(applicationId, "PHONE_ENC")));
        row.put("phoneLast4", phoneLast4(answers.phone()));
        row.put("applicationDetail", vault.sealText(applicationDetail(answers,referral,manual?ApplicationSource.MANUAL:ApplicationSource.YEOBAEK), aad(applicationId, "APPLICATION_DETAIL_ENC")));
        row.put("remoteAddress", remoteAddress == null ? "" : remoteAddress);

        if (destination!=Destination.DAILY) saved(mapper.insertSheet(row));
        if (destination==Destination.CALLING) return new Accepted(applicationId,true);
        saved(mapper.insertPerson(row));
        if (!(row.get("personId") instanceof Number id) || id.longValue() < 1) throw saveFailure();
        if (destination==Destination.DAILY) {
            row.put("personPhoneEnvelope",vault.sealText(answers.phone(),"SMOA:v1:PERSON_MSTR:"+id+":PHONE_ENC"));
            saved(mapper.attachPersonPhone(row));
            if (attach) saved(mapper.linkPerson(row));
        } else saved(mapper.linkPerson(row));
        if (Boolean.TRUE.equals(row.get("autoAssigned"))) saved(mapper.insertFinding(row));
        saved(mapper.insertConsent(row));
        if (destination==Destination.DAILY) saved(mapper.archiveDailyApplication(row));
        else saved(mapper.archiveApplication(applicationId));
        if (qualification != null) {
            boolean assigned=Boolean.TRUE.equals(row.get("autoAssigned"));
            if(manual)qualification.saveManualInitial(applicationId,facts,assessment);
            else if (!assigned && assignable(introducer)) qualification.saveInitial(applicationId,facts,assessment,false,
                    new com.smoa.intake.qualification.QualificationService.PendingDistrict((String)introducer.get("regionCode"),
                        (String)introducer.get("districtCode"),Objects.toString(introducer.get("memberId")),day.toString()));
            else qualification.saveInitial(applicationId,facts,assessment,assigned);
        }
        return new Accepted(applicationId, true);
    }

    private static boolean assignable(Map<String,Object> member) {
        return member != null && member.get("memberId") instanceof Number id && id.longValue()>0
                && "Y".equals(member.get("assignable"))
                && member.get("regionCode") instanceof String region && !region.isBlank()
                && member.get("districtCode") instanceof String district && !district.isBlank();
    }

    private boolean alreadyAccepted(String applicationId) {
        if(mapper.findDeletedApplication(applicationId)!=null)return true;
        // 일보에서 신규 건을 삭제해도 원신청서는 보존된다. 재전송으로 시트나 대상자를 되살리지 않는다.
        if (mapper.findArchivedApplication(applicationId) != null) return true;
        if (mapper.findApplication(applicationId) == null) return false;
        if (mapper.callingOnly(applicationId)) return true;
        // 원본 보관 도입 전에 접수된 행만 기존 시트로부터 보강한다.
        saved(mapper.archiveApplication(applicationId));
        return true;
    }

    private String applicationDetail(YeobeakIntakeRequest.Answers answers,String referral,ApplicationSource source) {
        Map<String, Object> values = new LinkedHashMap<>();
        values.put("source", source);
        values.put("name", answers.name());
        values.put("birthDate", answers.birthDate());
        values.put("residence", answers.residence());
        values.put("directing", answers.directing());
        values.put("plans", answers.plans());
        values.put("occupation", answers.occupation());
        values.put("field", answers.field());
        values.put("availability", answers.availability());
        values.put("referral", referral);
        if (!java.util.Objects.equals(referral,answers.referral())) values.put("referralOriginal",answers.referral());
        values.put("notes", answers.notes());
        try {
            return json.writeValueAsString(values);
        } catch (JsonProcessingException error) {
            throw saveFailure();
        }
    }

    static String validate(YeobeakIntakeRequest request) {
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
        text(answers.availability(), 400, false);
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
