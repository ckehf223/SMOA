package com.smoa.afterreport;

import java.time.Instant;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Locale;
import java.util.Optional;
import java.time.LocalDate;
import java.util.function.Consumer;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Repository;

import com.smoa.afterreport.AfterReportData.Draft;
import com.smoa.afterreport.AfterReportData.Filter;
import com.smoa.afterreport.AfterReportData.ReportKey;
import com.smoa.afterreport.AfterReportData.Role;
import com.smoa.afterreport.AfterReportData.Row;
import com.smoa.afterreport.AfterReportData.NameSource;
import com.smoa.afterreport.AfterReportData.NameMember;
import com.smoa.afterreport.AfterReportData.NameApplied;
import com.smoa.afterreport.AfterReportData.Payload;
import com.smoa.audit.AuditStamp;

@Repository
@Profile("local-memory")
class MemoryAfterReportRepository implements AfterReportRepository {
    private static final Comparator<Row> ORDER = Comparator.<Row, java.time.LocalDate>comparing(r -> r.key().date())
            .reversed().thenComparing(r -> r.key().slot()).thenComparing(r -> r.key().role())
            .thenComparing(Comparator.comparingLong((Row r) -> Long.parseLong(r.id())).reversed());
    private final Map<String, Row> rows = new LinkedHashMap<>();
    private final Map<String, Long> revisions = new LinkedHashMap<>();
    private final Map<ReportKey, String> organizers = new LinkedHashMap<>();
    private long nextId = 1;
    private final List<NameMember> members;

    public MemoryAfterReportRepository() {
        this(List.of(new NameMember("1", "가상 주관자", "R1", "D1", "1"),
                new NameMember("2", "가상 활동자", "R1", "D1", "2"),
                new NameMember("3", "가상 활동자", "R2", "D1", "3")));
    }

    MemoryAfterReportRepository(List<NameMember> members) { this.members = List.copyOf(members); }

    @Override
    public synchronized Results find(Filter filter) {
        List<Row> matched = rows.values().stream().filter(row -> matches(row, filter)).sorted(ORDER).toList();
        return new Results(matched.stream().skip(filter.offset()).limit(filter.size()).toList(), matched.size());
    }

    @Override
    public synchronized void visit(Filter filter, Consumer<Row> visitor) {
        rows.values().stream().filter(row -> matches(row, filter)).forEach(visitor);
    }

    @Override
    public synchronized Row save(Draft draft) {
        ReportKey key = draft.key();
        String id = key.role() == Role.ORGANIZER
                ? organizers.computeIfAbsent(key, unused -> Long.toString(nextId++)) : Long.toString(nextId++);
        Row row = new Row(id, key, draft.payload(), Instant.now().toString());
        rows.put(id, row);
        revisions.merge(id, 1L, Long::sum);
        return row;
    }

    @Override
    public synchronized Optional<NameSource> nameSource(String id, Role role) {
        Row row = rows.get(id);
        if (row == null || row.key().role() != role) return Optional.empty();
        var district = row.key().district();
        String memberId = members.stream().filter(member -> member.name().equals(row.payload().name())
                && member.district().equals(district)).map(NameMember::id).findFirst().orElse(null);
        return Optional.of(new NameSource(id, role, row.key().date(), row.payload().name(), memberId,
                district == null ? null : district.regionCode(), district == null ? null : district.districtCode(),
                Long.toString(revisions.get(id)), row.payload().timeRanges().size()));
    }

    @Override public List<NameMember> nameMembers(LocalDate date) { return members; }

    @Override
    public synchronized NameApplied correctName(NameSource expected, NameMember member, AuditStamp stamp) {
        if (!nameSource(expected.id(), expected.role()).filter(expected::equals).isPresent() || !members.contains(member))
            throw AfterReportService.nameConflict();
        Row previous = rows.get(expected.id());
        Payload p = previous.payload();
        Payload next = new Payload(p.location(), member.name(), p.timeRanges(), p.findings(), p.headcount(),
                p.personalFindings(), p.potionName(), p.organizerChecklist(), p.notes(), p.participantScores(), p.remarks());
        rows.put(expected.id(), new Row(expected.id(), new ReportKey(expected.date(), previous.key().slot(), member.district(), expected.role()),
                next, Instant.now().toString(), member.id()));
        revisions.merge(expected.id(), 1L, Long::sum);
        return new NameApplied(expected.id(), member.name(), member.regionCode(), member.districtCode(), expected.activityRows());
    }

    private static boolean matches(Row row, Filter filter) {
        ReportKey key = row.key();
        return (key.district() == null ? filter.includeUnassigned() : filter.districts().contains(key.district()))
                && (filter.role() == null || key.role() == filter.role())
                && (filter.from() == null || !key.date().isBefore(filter.from()))
                && (filter.to() == null || !key.date().isAfter(filter.to()))
                && (filter.name() == null || row.payload().name().toLowerCase(Locale.ROOT)
                    .contains(filter.name().toLowerCase(Locale.ROOT)));
    }
}
