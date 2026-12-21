package com.smoa.afterreport;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.TreeMap;
import com.smoa.afterreport.AfterReportData.Role;
import com.smoa.afterreport.AfterReportData.Row;
import com.smoa.permission.DistrictKey;

final class DailyActivity {
    private static final DateTimeFormatter TITLE = DateTimeFormatter.ofPattern("yy.MM.dd(E)", Locale.KOREAN);
    private static final List<String> SLOTS = List.of("1타임", "2타임", "3타임");

    record Summary(LocalDate day, int people, String text) {
        @Override public String toString() { return "DailyActivity[" + day + "]"; }
    }
    private record Name(DistrictKey district, String name) {}

    static Summary summarize(LocalDate day, List<Row> source) {
        var rows = source.stream().filter(row -> row.key().date().equals(day)).toList();
        // A legacy name can join an identified member only when the district/name match is unique.
        Map<Name, String> ids = new HashMap<>();
        for (Row row : rows) {
            if (row.memberId() != null && !row.memberId().isBlank()) {
                ids.merge(key(row), row.memberId(), (a, b) -> a.equals(b) ? a : "");
            }
        }
        var people = new HashSet<String>();
        var hosts = new TreeMap<Integer, Map<String, String>>();
        var comments = new TreeMap<String, List<String>>();
        var questions = AfterReportService.PARTICIPANT_CHECKS;
        long[] sums = new long[questions.size()], counts = new long[questions.size()];
        long minutes = 0, findings = 0;
        for (Row row : rows) {
            var p = row.payload();
            Name key = key(row);
            String name = line(p.name());
            String id = row.memberId();
            if (id == null || id.isBlank()) id = ids.getOrDefault(key, "");
            String person = !id.isBlank() ? "id/" + id : key.name().isBlank() ? "row/" + row.id() : "name/" + key;
            people.add(person);
            minutes += AfterReportAnalysis.minutes(row);
            boolean organizer = row.key().role() == Role.ORGANIZER;
            if (organizer) {
                findings += p.personalFindings() == null ? 0 : p.personalFindings();
                int slot = row.key().slot() == null ? -1 : SLOTS.indexOf(row.key().slot().strip());
                if (slot >= 0 && !name.isBlank()) {
                    hosts.computeIfAbsent(slot, ignored -> new LinkedHashMap<>()).putIfAbsent(person, name);
                }
            } else {
                findings += p.findings();
                if (p.participantScores() != null) {
                    for (int i = 0; i < Math.min(questions.size(), p.participantScores().size()); i++) {
                        Integer score = p.participantScores().get(i);
                        if (score != null && score >= 1 && score <= 3) {
                            sums[i] += score;
                            counts[i]++;
                        }
                    }
                }
            }
            String comment = line(organizer ? p.notes() : p.remarks());
            if (!name.isBlank() && AfterReportAnalysis.meaningful(comment)) {
                comments.computeIfAbsent(person, ignored -> new ArrayList<>()).add("[" + name + "] " + comment);
            }
        }
        String hostNames = String.join(", ", hosts.values().stream().flatMap(map -> map.values().stream()).toList());
        var out = new StringBuilder("[ ").append(day.format(TITLE)).append(" 활동자 종합 현황]\n\n")
                .append("참여 인원: ").append(people.size()).append("명\n")
                .append("주관자: ").append(hostNames.isEmpty() ? "없음" : clip(hostNames, 1500)).append('\n')
                .append("총 활동 시간: ").append(minutes / 60).append("시간 ").append(minutes % 60).append("분\n")
                .append("총 찾기 건수: ").append(findings).append("건\n\n체크리스트 평균 점수\n");
        for (int i = 0; i < questions.size(); i++) {
            String score = counts[i] == 0 ? "응답 없음" : BigDecimal.valueOf(sums[i])
                    .divide(BigDecimal.valueOf(counts[i]), 2, RoundingMode.HALF_UP).stripTrailingZeros().toPlainString() + "점";
            out.append("- ").append(questions.get(i)).append(' ').append(score).append('\n');
        }
        out.append("\n랜덤 사후");
        // Stable daily draw for preview and delivery. Draw people first, then one of their reports.
        var random = new Random(day.toEpochDay() * 1000003L);
        var candidates = new ArrayList<>(comments.values());
        Collections.shuffle(candidates, random);
        int n = Math.min(5, candidates.size());
        if (n == 0) out.append("\n\n없음");
        var selected = new ArrayList<String>();
        for (var choices : candidates.subList(0, n)) selected.add(choices.get(random.nextInt(choices.size())));
        // Reserve enough for short entries first. Only clip when all five together exceed one message.
        int remaining = 4096 - out.length() - n * 2;
        int limit = remaining;
        int left = n;
        for (int length : selected.stream().mapToInt(String::length).sorted().toArray()) {
            limit = remaining / left;
            if (length > limit) break;
            remaining -= length;
            left--;
        }
        for (String comment : selected) out.append("\n\n").append(clip(comment, limit));
        return new Summary(day, people.size(), out.toString());
    }

    private static Name key(Row row) {
        return new Name(row.key().district(), line(row.payload().name()).replace(" ", ""));
    }

    private static String line(String text) {
        return text == null ? "" : text.strip().replaceAll("(?U)\\s+", " ");
    }

    private static String clip(String text, int limit) {
        if (text.length() <= limit) return text;
        int end = limit - 1;
        if (Character.isHighSurrogate(text.charAt(end - 1))) end--;
        return text.substring(0, end) + "…";
    }
}
