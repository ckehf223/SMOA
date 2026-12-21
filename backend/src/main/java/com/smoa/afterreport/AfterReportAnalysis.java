package com.smoa.afterreport;

import java.time.LocalDate;
import java.time.YearMonth;
import java.time.LocalTime;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Map;
import java.util.Comparator;
import java.util.List;
import java.util.NavigableMap;
import java.util.TreeMap;
import java.util.stream.IntStream;

import com.smoa.afterreport.AfterReportData.Analysis;
import com.smoa.afterreport.AfterReportData.ChecklistTotals;
import com.smoa.afterreport.AfterReportData.OpinionTheme;
import com.smoa.afterreport.AfterReportData.PeriodTotals;
import com.smoa.afterreport.AfterReportData.Role;
import com.smoa.afterreport.AfterReportData.Row;
import com.smoa.afterreport.AfterReportData.Overview;
import com.smoa.afterreport.AfterReportData.BreakdownTotals;
import com.smoa.afterreport.AfterReportData.OrganizerChecklistTotals;
import com.smoa.afterreport.AfterReportData.OpinionDetail;

final class AfterReportAnalysis {
    private static final List<List<String>> THEMES = List.of(
            List.of("장소·동선", "장소", "동선", "유동", "이동"),
            List.of("시간·인원 배치", "시간", "타임", "인원", "배치", "합류"),
            List.of("도구·준비", "도구", "물약", "준비", "물품"),
            List.of("소통·팀워크", "소통", "협력", "역할", "팀워크", "공유"),
            List.of("대상자 후속 관리", "연락", "콜링", "후속", "만픽", "약속"));
    private final NavigableMap<LocalDate, Totals> daily = new TreeMap<>(Comparator.reverseOrder());
    private final NavigableMap<YearMonth, Totals> monthly = new TreeMap<>(Comparator.reverseOrder());
    private final List<String> checklistLabels;
    private final long[][] checklistScores;
    private final long[] themes = new long[THEMES.size()];
    private final List<String> organizerLabels;
    private final long[][] organizerScores;
    private final Map<String, Totals> locations = new TreeMap<>();
    private final Map<String, Totals> slots = new TreeMap<>();
    private final Totals total = new Totals();
    private final List<OpinionDetail> opinions = new ArrayList<>();
    private long opinionCount;
    private long unclassifiedOpinionCount;
    private long unassignedReports;
    private long missingTimeReports;

    AfterReportAnalysis(List<String> checklistLabels, List<String> organizerLabels) {
        this.checklistLabels = checklistLabels;
        this.checklistScores = new long[checklistLabels.size()][3];
        this.organizerLabels = organizerLabels;
        this.organizerScores = new long[organizerLabels.size()][3];
    }

    void add(Row row) {
        LocalDate date = row.key().date();
        daily.computeIfAbsent(date, unused -> new Totals()).add(row);
        monthly.computeIfAbsent(YearMonth.from(date), unused -> new Totals()).add(row);
        total.add(row);
        locations.computeIfAbsent(row.payload().location() == null || row.payload().location().isBlank()
                ? "장소 미입력" : row.payload().location(), unused -> new Totals()).add(row);
        slots.computeIfAbsent(row.key().slot() == null ? "타임 미입력" : row.key().slot(), unused -> new Totals()).add(row);
        if (row.key().district() == null) unassignedReports++;
        if (minutes(row) == 0) missingTimeReports++;
        String opinion = row.key().role() == Role.ORGANIZER ? row.payload().notes() : row.payload().remarks();
        if (meaningful(opinion)) {
            opinionCount++;
            var labels = new ArrayList<String>();
            for (int i = 0; i < THEMES.size(); i++) {
                if (THEMES.get(i).stream().skip(1).anyMatch(opinion::contains)) {
                    themes[i]++; labels.add(THEMES.get(i).getFirst());
                }
            }
            if (labels.isEmpty()) unclassifiedOpinionCount++;
            String excerpt = opinion.codePointCount(0, opinion.length()) > 400
                    ? opinion.substring(0, opinion.offsetByCodePoints(0, 400)) + "…" : opinion;
            opinions.add(new OpinionDetail(row.id(), row.key().role(), date, row.payload().location(), excerpt, List.copyOf(labels)));
        }
        if (row.key().role() == Role.PARTICIPANT) {
            List<Integer> scores = row.payload().participantScores();
            for (int index = 0; index < checklistScores.length; index++) {
                Integer score = scores != null && index < scores.size() ? scores.get(index) : null;
                if (score != null && score >= 1 && score <= 3) checklistScores[index][score - 1]++;
            }
        } else {
            var scores = row.payload().organizerChecklist();
            for (int index = 0; index < organizerScores.length; index++) {
                Boolean score = scores != null && index < scores.size() ? scores.get(index) : null;
                organizerScores[index][score == null ? 2 : score ? 0 : 1]++;
            }
        }
    }

    Analysis result() {
        return new Analysis(
                daily.entrySet().stream().map(entry -> entry.getValue().period(entry.getKey().toString())).toList(),
                monthly.entrySet().stream().map(entry -> entry.getValue().period(entry.getKey().toString())).toList(),
                IntStream.range(0, checklistLabels.size()).mapToObj(this::checklist).toList(), opinionCount,
                IntStream.range(0, themes.length).filter(i -> themes[i] > 0)
                        .mapToObj(i -> new OpinionTheme(THEMES.get(i).getFirst(), themes[i]))
                        .sorted(Comparator.comparingLong(OpinionTheme::reports).reversed()).toList(),
                new Overview(daily.size(), total.organizerMinutes, total.participantMinutes, total.organizerPersonalFindings,
                        total.personalFindingReports, unassignedReports, missingTimeReports,
                        total.zeroOrganizer, total.zeroParticipant, unclassifiedOpinionCount),
                breakdown(locations), breakdown(slots), IntStream.range(0, organizerLabels.size()).mapToObj(i -> {
                    long[] scores = organizerScores[i]; long answered = scores[0] + scores[1];
                    return new OrganizerChecklistTotals(organizerLabels.get(i), scores[0], scores[1], scores[2],
                            answered + scores[2], answered == 0 ? null : Math.round(1000.0 * scores[0] / answered) / 10.0);
                }).toList(), opinions.stream().sorted(Comparator.comparing(OpinionDetail::date).reversed()
                        .thenComparing(OpinionDetail::id)).limit(12).toList());
    }

    private List<BreakdownTotals> breakdown(Map<String, Totals> values) {
        return values.entrySet().stream().map(e -> e.getValue().breakdown(e.getKey()))
                .sorted(Comparator.comparingLong(BreakdownTotals::organizerFindings).reversed()
                        .thenComparing(Comparator.comparingLong(BreakdownTotals::participantFindings).reversed())
                        .thenComparing(BreakdownTotals::label)).toList();
    }

    static boolean meaningful(String opinion) {
        return opinion != null && !opinion.isBlank() && !List.of("없음", "없습니다", "특이사항없음", "해당없음", "-", ".")
                .contains(opinion.replaceAll("\\s+", ""));
    }

    static long minutes(Row row) {
        if (row.payload().timeRanges() == null) return 0;
        return row.payload().timeRanges().stream().mapToLong(range -> {
            try { return Math.max(0, Duration.between(LocalTime.parse(range.start()), LocalTime.parse(range.end())).toMinutes()); }
            catch (java.time.DateTimeException | NullPointerException ignored) { return 0; }
        }).sum();
    }

    private ChecklistTotals checklist(int index) {
        long[] scores = checklistScores[index];
        long total = scores[0] + scores[1] + scores[2];
        Double rate = total == 0 ? null : Math.round(1000.0 * scores[2] / total) / 10.0;
        return new ChecklistTotals(checklistLabels.get(index), scores[0], scores[1], scores[2], total, rate);
    }

    private static final class Totals {
        private long organizerReports;
        private long participantReports;
        private long headcount;
        private long organizerFindings;
        private long participantFindings;
        private long organizerMinutes;
        private long participantMinutes;
        private long participantTimedReports;
        private long organizerPersonalFindings;
        private long personalFindingReports;
        private long zeroOrganizer;
        private long zeroParticipant;

        void add(Row row) {
            if (row.key().role() == Role.ORGANIZER) {
                organizerReports++;
                if (row.payload().headcount() != null) headcount += row.payload().headcount();
                organizerFindings += row.payload().findings();
                organizerMinutes += minutes(row);
                if (row.payload().personalFindings() != null) { organizerPersonalFindings += row.payload().personalFindings(); personalFindingReports++; }
                if (row.payload().findings() == 0) zeroOrganizer++;
            } else {
                participantReports++;
                participantFindings += row.payload().findings();
                long duration = minutes(row); participantMinutes += duration;
                if (duration > 0) participantTimedReports++;
                if (row.payload().findings() == 0) zeroParticipant++;
            }
        }

        BreakdownTotals breakdown(String label) {
            return new BreakdownTotals(label, organizerReports, participantReports, organizerFindings,
                    participantFindings, organizerMinutes, participantMinutes, participantTimedReports);
        }

        PeriodTotals period(String period) {
            return new PeriodTotals(period, organizerReports, participantReports, headcount, organizerFindings,
                    participantFindings);
        }
    }
}
