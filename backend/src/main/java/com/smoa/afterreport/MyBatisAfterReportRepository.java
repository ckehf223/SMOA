package com.smoa.afterreport;

import java.io.IOException;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Consumer;
import java.util.stream.IntStream;

import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.afterreport.AfterReportData.Draft;
import com.smoa.afterreport.AfterReportData.Filter;
import com.smoa.afterreport.AfterReportData.Payload;
import com.smoa.afterreport.AfterReportData.ReportKey;
import com.smoa.afterreport.AfterReportData.Role;
import com.smoa.afterreport.AfterReportData.Row;
import com.smoa.afterreport.AfterReportData.TimeRange;
import com.smoa.afterreport.AfterReportData.NameSource;
import com.smoa.afterreport.AfterReportData.NameMember;
import com.smoa.afterreport.AfterReportData.NameApplied;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.permission.DistrictKey;

@Repository
@Profile({"local", "prod"})
class MyBatisAfterReportRepository implements AfterReportRepository {
    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("HH:mm");

    private final AfterReportMapper mapper;
    private final AfterReportIngressService ingress;

    MyBatisAfterReportRepository(AfterReportMapper mapper, AfterReportIngressService ingress) {
        this.mapper = mapper;
        this.ingress = ingress;
    }

    @Override
    @Transactional(readOnly = true)
    public Results find(Filter filter) {
        if (!filter.hasScope()) return new Results(List.of(), 0);
        long total = mapper.count(filter);
        return new Results(total > filter.offset()
                ? mapper.find(filter).stream().map(row -> decode(row, true)).toList() : List.of(), total);
    }

    @Override
    @Transactional(readOnly = true)
    public void visit(Filter filter, Consumer<Row> visitor) {
        if (!filter.hasScope()) return;
        try (var rows = mapper.scan(filter)) {
            // The analysis only uses counts and checklist answers.
            for (var row : rows) visitor.accept(decode(row, false));
        } catch (IOException error) {
            throw storageUnavailable();
        }
    }

    @Override
    @Transactional
    public Row save(Draft draft) {
        var receipt = ingress.saveFromSmoa(draft);
        return decode(mapper.findSaved(Long.parseLong(receipt.reportId()), draft.key()), true);
    }

    @Override
    public Optional<NameSource> nameSource(String id, Role role) {
        Long key = reportId(id, role);
        return key == null ? Optional.empty() : Optional.ofNullable(mapper.findNameSource(key, role, false)).map(row -> nameSource(row, role));
    }

    @Override
    public List<NameMember> nameMembers(LocalDate date) {
        return mapper.nameMembers(date.format(DateTimeFormatter.BASIC_ISO_DATE));
    }

    @Override
    @Transactional
    public NameApplied correctName(NameSource expected, NameMember member, AuditStamp stamp) {
        Long id = reportId(expected.id(), expected.role());
        Map<String, Object> locked = id == null ? null : mapper.findNameSource(id, expected.role(), true);
        if (locked == null) throw AfterReportService.nameConflict();
        NameSource fresh = nameSource(locked, expected.role());
        if (!fresh.equals(expected)) throw AfterReportService.nameConflict();
        var currentMembers = nameMembers(fresh.date()).stream().filter(row -> row.id().equals(member.id())).toList();
        if (currentMembers.size() != 1 || !member.equals(currentMembers.getFirst())) throw AfterReportService.nameConflict();
        if (fresh.activityRows() == 0) throw AfterReportService.nameConflict();
        int reportRows = mapper.correctReportName(id, fresh.role(), member, stamp);
        boolean sameIdentity = java.util.Objects.equals(fresh.memberId(), member.id()) && java.util.Objects.equals(fresh.name(), member.name())
                && java.util.Objects.equals(fresh.district(), member.district());
        if (reportRows != 1 && !(reportRows == 0 && sameIdentity)) throw AfterReportService.nameConflict();
        String date = fresh.date().format(DateTimeFormatter.BASIC_ISO_DATE);
        mapper.correctActivityNames(id, fresh.role(), date, member, stamp);
        // Drivers may report only changed rows. Verify final identities so an unchanged reapplication also succeeds.
        if (mapper.countNamedActivities(id, fresh.role(), date, member) != fresh.activityRows()) throw AfterReportService.nameConflict();
        return new NameApplied(fresh.id(), member.name(), member.regionCode(), member.districtCode(), fresh.activityRows());
    }

    private static Long reportId(String id, Role role) {
        if (id == null || role == null || !id.matches("[MA][1-9][0-9]{0,18}")
                || id.charAt(0) != (role == Role.ORGANIZER ? 'M' : 'A')) return null;
        try { return Long.valueOf(id.substring(1)); } catch (NumberFormatException ignored) { return null; }
    }

    private static NameSource nameSource(Map<String, Object> row, Role role) {
        return new NameSource((role == Role.ORGANIZER ? "M" : "A") + text(row, "id"), role,
                LocalDate.parse(text(row, "baseDate"), DateTimeFormatter.BASIC_ISO_DATE), text(row, "name"),
                text(row, "memberId"), text(row, "regionCode"), text(row, "districtCode"), text(row, "revision"),
                ((Number) row.get("activityRows")).intValue());
    }

    private static Row decode(Map<String, Object> row, boolean includeTimes) {
        if (row == null) throw storageUnavailable();
        String region = text(row, "regionCode");
        String district = text(row, "districtCode");
        var scope = DistrictKey.valid(region, district) ? new DistrictKey(region, district) : null;
        Role role = Role.valueOf(text(row, "reportRole"));
        boolean organizer = role == Role.ORGANIZER;
        var key = new ReportKey(LocalDate.parse(text(row, "baseDate"), DateTimeFormatter.BASIC_ISO_DATE),
                text(row, "slotCode"), scope, role);
        var times = includeTimes ? timeRanges(row) : List.<TimeRange>of();
        var checklist = organizer ? IntStream.rangeClosed(1, 4)
                .mapToObj(i -> organizerAnswer(text(row, "answer" + i))).toList() : null;
        var scores = organizer ? null : IntStream.rangeClosed(1, 4)
                .mapToObj(i -> participantAnswer(text(row, "answer" + i))).toList();
        Long findings = number(row, "findings");
        String remarks = text(row, "note");
        var payload = new Payload(text(row, "location"), text(row, "reportName"), times, findings == null ? 0 : findings,
                number(row, "headcount"), number(row, "personalFindings"), text(row, "potionName"), checklist,
                organizer ? remarks : null, scores, organizer ? null : remarks);
        String id = (organizer ? "M" : "A") + text(row, "reportId");
        return new Row(id, key, payload, text(row, "updatedAt"), text(row, "memberId"));
    }

    private static List<TimeRange> timeRanges(Map<String, Object> row) {
        String segments = text(row, "segments");
        if (segments == null) {
            TimeRange range = timeRange(text(row, "startTime"), text(row, "endTime"));
            return range == null ? List.of() : List.of(range);
        }
        List<TimeRange> ranges = new ArrayList<>();
        for (String segment : segments.split(",")) {
            String[] limits = segment.split("-", -1);
            if (limits.length == 2) {
                TimeRange range = timeRange(limits[0], limits[1]);
                if (range != null) ranges.add(range);
            }
        }
        return List.copyOf(ranges);
    }

    private static TimeRange timeRange(String start, String end) {
        if (start == null || end == null) return null;
        String formattedStart = time(start);
        String formattedEnd = time(end);
        return formattedStart == null || formattedEnd == null ? null : new TimeRange(formattedStart, formattedEnd);
    }

    private static String time(String raw) {
        try {
            String value = raw.strip();
            return LocalTime.parse(value.length() == 4 ? value.substring(0, 2) + ":" + value.substring(2) : value)
                    .format(CLOCK);
        } catch (java.time.format.DateTimeParseException error) {
            return null;
        }
    }

    private static Boolean organizerAnswer(String raw) {
        if (raw == null) return null;
        return switch (raw.strip().toLowerCase(java.util.Locale.ROOT)) {
            case "예", "y", "1", "true" -> true;
            case "아니오", "n", "0", "false" -> false;
            default -> null;
        };
    }

    private static Integer participantAnswer(String raw) {
        if (raw == null) return null;
        return switch (raw.strip()) {
            case "1" -> 1;
            case "2" -> 2;
            case "3" -> 3;
            default -> null;
        };
    }

    private static String text(Map<String, Object> row, String key) {
        Object value = row.get(key);
        return value == null ? null : value.toString();
    }

    private static Long number(Map<String, Object> row, String key) {
        return row.get(key) instanceof Number number ? number.longValue() : null;
    }

    private static ApiException storageUnavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "AFTER_REPORT_STORAGE_UNAVAILABLE",
                "사후 보고 저장소를 이용할 수 없습니다. 관리자에게 문의해 주세요.");
    }
}
