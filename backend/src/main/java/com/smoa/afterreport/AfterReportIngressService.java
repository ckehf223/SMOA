package com.smoa.afterreport;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.common.ApiException;
import com.smoa.permission.DistrictKey;
import com.smoa.reference.MemberNames;

@Service
@Profile({"local", "prod"})
public class AfterReportIngressService {
    private static final Set<String> SLOTS = Set.of("1타임", "2타임", "3타임", "4타임", "그 외");
    private static final Pattern TIME = Pattern.compile("(?:[01][0-9]|2[0-3]):[0-5][0-9]");
    private static final List<String> ORGANIZER_QUESTIONS = List.of("묵상 말씀 준비를 하였는가?", "인원 목표를 확인했는가?",
            "분위기를 살펴보며 독려하였는가?", "2인 1조 짝을 잘 지었는가?");
    private static final List<String> PARTICIPANT_QUESTIONS = List.of("나는 긍정적, 할 수 있다는 마음으로 뛰었는가?",
            "혼자 다니지 않고 같이 활동했는가?", "옆사람을 독려했는가?", "목표건을 도달했는가?");
    private static final long MAX_COUNT = 9_999_999_999_999L;
    private final AfterReportIngressMapper mapper;

    public AfterReportIngressService(AfterReportIngressMapper mapper) {
        this.mapper = mapper;
    }

    public record Range(String start, String end) {}

    public record Input(UUID submissionId, String role, String date, String slot, String location, String name,
            List<Range> timeRanges, Long findings, Long headcount, Long personalFindings,
            String potionName, List<Integer> answers, String notes) {
        @Override
        public String toString() {
            return "AfterReportIngressInput";
        }
    }

    public record Receipt(boolean ok, UUID submissionId, String reportId, int activityRows, boolean replay) {}

    @Transactional
    public Receipt save(Input input) {
        return store(input, null, "AFTER_REPORT", false);
    }

    @Transactional
    Receipt saveFromSmoa(AfterReportData.Draft draft) {
        var key = draft.key();
        var payload = draft.payload();
        boolean organizer = key.role() == AfterReportData.Role.ORGANIZER;
        UUID submissionId = organizer
                ? UUID.nameUUIDFromBytes(("SMOA:MANAGER_REPORT\n" + key.date() + "\n" + key.slot() + "\n"
                + key.district().regionCode() + "\n" + key.district().districtCode()).getBytes(StandardCharsets.UTF_8))
                : UUID.randomUUID();
        var input = new Input(submissionId, organizer ? "organizer" : "participant", key.date().toString(),
                key.slot(), payload.location(), payload.name(), payload.timeRanges().stream()
                        .map(time -> new Range(time.start(), time.end())).toList(),
                (long) payload.findings(), asLong(payload.headcount()), asLong(payload.personalFindings()), payload.potionName(),
                organizer ? payload.organizerChecklist().stream().map(value -> value ? 1 : 0).toList()
                        : payload.participantScores(),
                organizer ? payload.notes() : payload.remarks());
        return store(input, key.district(), draft.accountId(), organizer);
    }

    private Receipt store(Input input, DistrictKey scope, String actor, boolean replaceOrganizer) {
        Map<String, Object> row = prepare(input, scope, actor);
        boolean organizer = "organizer".equals(input.role());
        String submissionId = input.submissionId().toString();
        try {
            if (organizer) {
                mapper.insertManager(row);
            } else {
                mapper.insertParticipant(row);
            }
        } catch (DuplicateKeyException collision) {
            Map<String, Object> previous = organizer ? mapper.lockManagerReceipt(submissionId)
                    : mapper.lockParticipantReceipt(submissionId);
            if (previous == null) {
                throw collision;
            }
            if (row.get("submissionHash").equals(previous.get("submissionHash"))) {
                return new Receipt(true, input.submissionId(), previous.get("reportId").toString(), input.timeRanges().size(), true);
            }
            if (!replaceOrganizer) {
                throw ApiException.conflict("AFTER_REPORT_REPLAY_CONFLICT", "같은 접수번호에 다른 사후 내용이 있습니다.");
            }
            long reportId = ((Number) previous.get("reportId")).longValue();
            row.put("reportId", reportId);
            mapper.replaceManager(row);
            mapper.deleteManagerTimes(reportId);
        }
        int segmentNo = 0;
        for (Range range : input.timeRanges()) {
            row.put("segmentNo", ++segmentNo);
            row.put("start", compactTime(range.start()));
            row.put("end", compactTime(range.end()));
            mapper.insertTime(row);
        }
        return new Receipt(true, input.submissionId(), row.get("reportId").toString(), segmentNo, false);
    }

    private Map<String, Object> prepare(Input input, DistrictKey scope, String actor) {
        if (input == null || input.submissionId() == null ||
                (!"organizer".equals(input.role()) && !"participant".equals(input.role()))) {
            throw invalid();
        }
        boolean organizer = "organizer".equals(input.role());
        String slot = bounded(input.slot(), 20, true);
        if (!SLOTS.contains(slot) || organizer && "4타임".equals(slot)) {
            throw invalid();
        }
        String date = date(input.date());
        String location = bounded(input.location(), 80, true);
        String name = bounded(input.name(), 80, true);
        String notes = bounded(input.notes(), 1500, false);
        String potionName = bounded(input.potionName(), 80, false);
        long findings = requiredCount(input.findings());
        Long headcount = organizer ? requiredCount(input.headcount()) : null;
        Long personalFindings = organizer && input.personalFindings() != null ? requiredCount(input.personalFindings()) : null;
        if (!organizer && (input.headcount() != null || input.personalFindings() != null || potionName != null)) {
            throw invalid();
        }
        if (input.answers() == null || input.answers().size() != 4
                || input.answers().stream().anyMatch(score -> score == null || score < (organizer ? 0 : 1)
                        || score > (organizer ? 1 : 3))) {
            throw invalid();
        }
        List<Range> ranges = input.timeRanges();
        if (ranges == null || ranges.isEmpty() || ranges.size() > 40 || organizer && ranges.size() != 1
                || ranges.stream().anyMatch(range -> range == null || !validTime(range.start()) || !validTime(range.end())
                        || range.start().compareTo(range.end()) >= 0)) {
            throw invalid();
        }
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("submissionId", input.submissionId().toString());
        row.put("submissionHash", requestHash(date, input.role(), slot, location, name, notes, potionName,
                headcount, findings, personalFindings, input.answers(), ranges));
        row.put("date", date);
        row.put("slot", slot);
        row.put("location", location);
        row.put("name", name);
        row.put("managerInd", organizer ? "Y" : "N");
        row.put("actor", actor);
        var eligible = mapper.members(date).stream().filter(member -> scope == null ||
                scope.regionCode().equals(member.get("regionCode")) && scope.districtCode().equals(member.get("districtCode"))).toList();
        var candidates = MemberNames.matching(eligible,name,member -> java.util.Objects.toString(member.get("name"),""));
        var member = candidates.size() == 1 ? candidates.getFirst() : Map.<String, Object>of();
        if (!member.isEmpty()) row.put("name", member.get("name"));
        var memberRegion = (String) member.get("regionCode");
        var memberDistrict = (String) member.get("districtCode");
        var memberScope = DistrictKey.valid(memberRegion, memberDistrict) ? new DistrictKey(memberRegion, memberDistrict) : null;
        var reportScope = scope == null ? memberScope : scope;
        row.put("memberId", scope == null || scope.equals(memberScope) ? member.get("memberId") : null);
        row.put("regionCode", reportScope == null ? null : reportScope.regionCode());
        row.put("districtCode", reportScope == null ? null : reportScope.districtCode());
        row.put("notes", notes);
        row.put("potionName", potionName);
        row.put("headcount", headcount);
        row.put("findings", findings);
        row.put("personalFindings", personalFindings);
        row.put("start", ranges.stream().map(Range::start).min(String::compareTo).map(AfterReportIngressService::compactTime).orElseThrow());
        row.put("end", ranges.stream().map(Range::end).max(String::compareTo).map(AfterReportIngressService::compactTime).orElseThrow());
        List<String> questions = organizer ? ORGANIZER_QUESTIONS : PARTICIPANT_QUESTIONS;
        for (int index = 0; index < questions.size(); index++) {
            row.put("question" + (index + 1), questions.get(index));
            int value = input.answers().get(index);
            row.put("answer" + (index + 1), organizer ? (value == 1 ? "예" : "아니오") : value);
        }
        return row;
    }

    private static String requestHash(String date, String role, String slot, String location, String name, String notes,
            String potionName, Long headcount, long findings, Long personalFindings, List<Integer> answers, List<Range> ranges) {
        // Length-prefix every field so delimiters in text and nulls remain distinct.
        List<Object> parts = new ArrayList<>();
        java.util.Collections.addAll(parts, date, role, slot, location, name, notes, potionName, headcount, findings,
                personalFindings);
        parts.addAll(answers);
        for (Range range : ranges) {
            parts.add(range.start());
            parts.add(range.end());
        }
        StringBuilder canonical = new StringBuilder();
        for (Object part : parts) {
            if (part == null) {
                canonical.append("-1:");
            } else {
                var text = part.toString();
                canonical.append(text.length()).append(':').append(text);
            }
        }
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(canonical.toString().getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException("SHA-256 unavailable", impossible);
        }
    }

    private static String bounded(String value, int limit, boolean required) {
        String result = value == null ? "" : value.strip();
        if (result.length() > limit || required && result.isEmpty()) {
            throw invalid();
        }
        return result.isEmpty() ? null : result;
    }

    private static long requiredCount(Long value) {
        if (value == null || value < 0 || value > MAX_COUNT) {
            throw invalid();
        }
        return value;
    }

    private static Long asLong(Number value) {
        return value == null ? null : value.longValue();
    }

    private static String date(String value) {
        if (value == null || !value.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) {
            throw invalid();
        }
        try {
            var date = LocalDate.parse(value);
            if (date.getYear() < 1) {
                throw invalid();
            }
            return date.format(DateTimeFormatter.BASIC_ISO_DATE);
        } catch (DateTimeParseException e) {
            throw invalid();
        }
    }

    private static boolean validTime(String value) {
        return value != null && TIME.matcher(value).matches();
    }

    private static String compactTime(String value) {
        return value.replace(":", "");
    }

    static ApiException invalid() {
        return ApiException.badRequest("AFTER_REPORT_INVALID", "사후 일자, 타임, 시간 구간 및 체크리스트를 확인해 주세요.");
    }
}
