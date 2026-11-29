package com.smoa.organization;

import static com.smoa.organization.BusinessService.text;
import static com.smoa.organization.RegionalActivityWorkbook.clean;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.access.AccessGrant;
import com.smoa.common.ApiException;
import com.smoa.organization.BusinessService.Filters;
import com.smoa.organization.BusinessWriteService.ActivityInput;
import com.smoa.organization.RegionalActivityWorkbook.Entry;
import com.smoa.organization.RegionalActivityWorkbook.Issue;
import com.smoa.organization.persistence.BusinessMapper;
import com.smoa.permission.DistrictKey;

@Service
@Profile({"local", "prod"})
class RegionalActivityImport {
    private static final int MAX_DATES = 366;
    private static final int DISPLAY_LIMIT = 100;

    private final BusinessMapper mapper;
    private final BusinessService read;
    private final BusinessWriteService write;

    RegionalActivityImport(BusinessMapper mapper, BusinessService read, BusinessWriteService write) {
        this.mapper = mapper;
        this.read = read;
        this.write = write;
    }

    record Preview(String token, boolean canApply, int total, int insert, int replace, int unchanged, int errorCount,
            List<PreviewRow> rows, List<Issue> errors) {}
    record PreviewRow(int row, String name, String district, LocalDate date, YearMonth month, int status, String action) {}
    record Applied(int inserted, int replaced, int unchanged) {}
    record Plan(Preview preview, List<Change> changes) {}

    private record Member(String id, String code, String name, String district, DistrictKey districtKey) {}
    private record Key(String memberId, String period) {}
    private record Existing(String id, String version, int status) {}
    private record Change(ActivityInput input, String existingId) {}

    @Transactional(readOnly = true)
    public Plan preview(AccessGrant grant, byte[] workbook, String month, String region, String district) {
        LocalDate today = LocalDate.now(BusinessService.SEOUL);
        YearMonth fallback = month(month, today);
        var query = read.query(grant, filters(region, district, "all", null));
        var parsed = RegionalActivityWorkbook.read(workbook, fallback);
        if (parsed.entries().stream().map(Entry::date).filter(Objects::nonNull).distinct().count() > MAX_DATES) {
            throw ApiException.badRequest("TOO_MANY_ACTIVITY_DATES", "한 파일에는 서로 다른 날짜를 366개까지 넣을 수 있습니다.");
        }
        var known = existing(grant, query, parsed.entries(), fallback);
        var rules = read.regionalActivityStore().readRules();
        var roster = new HashMap<LocalDate, List<Member>>();
        var firstByKey = new HashMap<Key, Integer>();
        var duplicates = new HashSet<Key>();
        var issues = new ArrayList<>(parsed.errors());
        var rows = new ArrayList<PreviewRow>();
        var changes = new ArrayList<Change>();
        int inserted = 0, replaced = 0, unchanged = 0;
        for (Entry entry : parsed.entries()) {
            LocalDate rosterDate = entry.date() != null ? entry.date() : RegionalActivityStore.rosterDate(fallback, today);
            var members = roster.computeIfAbsent(rosterDate, date -> members(query, date));
            try {
                Member member = member(members, entry, rules);
                var key = key(member.id(), entry.date(), entry.month());
                var first = firstByKey.putIfAbsent(key, entry.row());
                if (first != null) {
                    String message = "같은 기간의 동일 구성원 기록이 파일에 두 번 이상 있습니다.";
                    if (duplicates.add(key)) issues.add(new Issue(first, message));
                    issues.add(new Issue(entry.row(), message));
                    continue;
                }
                Existing record = known.get(key);
                String action;
                if (record != null && record.status() == entry.status()) {
                    unchanged++;
                    action = "unchanged";
                } else {
                    var input = new ActivityInput(member.id(), entry.date(), entry.month().toString(), entry.status(),
                            record == null ? null : record.version());
                    changes.add(new Change(input, record == null ? null : record.id()));
                    if (record == null) {
                        inserted++;
                        action = "insert";
                    } else {
                        replaced++;
                        action = "replace";
                    }
                }
                if (rows.size() < DISPLAY_LIMIT) rows.add(new PreviewRow(entry.row(),
                        rules.displayName(member.districtKey(), member.name()), member.district(),
                        entry.date(), entry.month(), entry.status(), action));
            } catch (IllegalArgumentException ex) {
                issues.add(new Issue(entry.row(), ex.getMessage()));
            }
        }
        issues.sort(java.util.Comparator.comparingInt(Issue::row));
        var valid = !rows.isEmpty() && issues.isEmpty();
        var preview = new Preview(valid ? UUID.randomUUID().toString() : null, valid, parsed.total(), inserted, replaced,
                unchanged, issues.size(), List.copyOf(rows), List.copyOf(issues.subList(0, Math.min(issues.size(), DISPLAY_LIMIT))));
        return new Plan(preview, valid ? List.copyOf(changes) : List.of());
    }

    @Transactional
    public Applied apply(AccessGrant grant, Plan plan) {
        for (Change change : plan.changes()) {
            write.saveActivity(grant, change.existingId(), change.input());
        }
        var preview = plan.preview();
        return new Applied(preview.insert(), preview.replace(), preview.unchanged());
    }

    private Map<Key, Existing> existing(AccessGrant grant, Map<String, Object> scope, List<Entry> entries, YearMonth month) {
        var known = new LinkedHashMap<Key, Existing>();
        var dates = entries.stream().map(Entry::date).filter(Objects::nonNull).sorted().toList();
        if (!dates.isEmpty()) {
            var query = new LinkedHashMap<>(scope);
            query.put("activityDays", dates.stream().distinct().map(BusinessService.ROSTER_DATE::format).toList());
            mapper.selectRegionalRecords(query).forEach(row -> include(known, row, "date"));
        }
        if (!entries.isEmpty() && dates.size() != entries.size()) {
            var region = scope.get("regionCode");
            var district = scope.get("districtCode");
            for (var row : read.regionalActivityStore().monthRows(grant, month, month)) {
                if (region == null || (region.equals(row.get("regionCode")) && Objects.equals(district, row.get("districtCode")))) {
                    include(known, row, "month");
                }
            }
        }
        return known;
    }

    private static void include(Map<Key, Existing> known, Map<?, ?> row, String periodField) {
        String id = Objects.toString(row.get("id"), "");
        String memberId = Objects.toString(row.get("memberId"), "");
        String period = Objects.toString(row.get(periodField), "");
        if (id.isEmpty() || memberId.isEmpty() || period.isEmpty()) return;
        int status = row.get("status") instanceof Number value ? value.intValue() : 0;
        known.put(new Key(memberId, period), new Existing(id, Objects.toString(row.get("version"), ""), status));
    }

    private List<Member> members(Map<String, Object> scope, LocalDate date) {
        var query = new LinkedHashMap<>(scope);
        query.put("memberAsOf", date.format(BusinessService.ROSTER_DATE));
        query.put("regionalRosterFallback", true);
        return mapper.selectOrganizationMembers(query).stream().filter(BusinessService::activeMember)
                .filter(row -> DistrictKey.valid(text(row, "regionCode"), text(row, "districtCode")))
                .map(row -> new Member(text(row, "id"), text(row, "storedCode"), clean(text(row, "name")),
                        clean(text(row, "districtName")), new DistrictKey(text(row, "regionCode"), text(row, "districtCode"))))
                .toList();
    }

    private static Member member(List<Member> roster, Entry entry, RegionalActivityStore.Rules rules) {
        var candidates = roster.stream().filter(member -> entry.district().isEmpty() || entry.district().equals(member.district()))
                .filter(member -> entry.memberCode().isEmpty() ? sameName(member, entry.name(), rules)
                        : entry.memberCode().equals(member.code()) || entry.memberCode().equals(member.id()))
                .toList();
        if (candidates.isEmpty()) throw new IllegalArgumentException("해당 기간과 구역의 명부에 일치하는 구성원이 없습니다.");
        if (candidates.size() != 1) throw new IllegalArgumentException("동명이인이 있습니다. 구역 또는 구성원ID를 함께 확인해 주세요.");
        var member = candidates.getFirst();
        if (!entry.name().isEmpty() && !sameName(member, entry.name(), rules))
            throw new IllegalArgumentException("이름과 구성원ID가 같은 명부 항목을 가리키지 않습니다.");
        return member;
    }

    private static boolean sameName(Member member, String name, RegionalActivityStore.Rules rules) {
        return rules.displayName(member.districtKey(), name).equals(rules.displayName(member.districtKey(), member.name()));
    }

    private static Key key(String id, LocalDate date, YearMonth month) {
        return new Key(id, Objects.toString(date, month.toString()));
    }

    private static YearMonth month(String raw, LocalDate today) {
        try {
            if (raw == null || raw.isBlank()) return YearMonth.from(today);
            var month = YearMonth.parse(raw);
            if (month.getYear() >= 1000 && month.getYear() <= 9999) return month;
        } catch (DateTimeException ignored) {
            // 잘못된 날짜를 응답에 포함하지 않는다.
        }
        throw ApiException.badRequest("INVALID_ACTIVITY_MONTH", "조회월을 확인해 주세요.");
    }

    private static Filters filters(String region, String district, String mode, String month) {
        return new Filters(region, district, null, null, null, null, mode, month, null, null, null, null, null, null);
    }
}
