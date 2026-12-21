package com.smoa.afterreport;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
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
    static final int DEFAULT_COMMENT_LIMIT = 5;
    private static final int MESSAGE_LENGTH = 4096;
    private static final DateTimeFormatter TITLE = DateTimeFormatter.ofPattern("yy.MM.dd(E)", Locale.KOREAN);
    private static final List<String> SLOTS = List.of("1타임", "2타임", "3타임");

    record Summary(LocalDate day, int people, String text) {
        // A test send must reflect the exact preview, even if reports have since been edited.
        public String getPreviewKey() {
            try {
                return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                        .digest(text.getBytes(StandardCharsets.UTF_8)));
            } catch (NoSuchAlgorithmException e) {
                throw new IllegalStateException(e);
            }
        }

        @Override public String toString() { return "DailyActivity[" + day + "]"; }
    }
    private record Name(DistrictKey district, String name) {}
    private record Comment(String label, String text) {}

    static Summary summarize(LocalDate day, List<Row> source, int commentLimit) {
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
        var comments = new TreeMap<String, List<Comment>>();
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
                comments.computeIfAbsent(person, ignored -> new ArrayList<>()).add(new Comment("[" + name + "] ", comment));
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
        if (commentLimit == 0) return new Summary(day, people.size(), out.toString().stripTrailing());
        out.append("\n랜덤 사후");
        // Stable daily draw for preview and delivery. Draw people first, then one of their reports.
        var random = new Random(day.toEpochDay() * 1000003L);
        var candidates = new ArrayList<>(comments.values());
        Collections.shuffle(candidates, random);
        var selected = new ArrayList<Comment>();
        int remaining = MESSAGE_LENGTH - out.length();
        for (var choices : candidates.subList(0, Math.min(commentLimit, candidates.size()))) {
            Comment entry = choices.get(random.nextInt(choices.size()));
            int prefix = (selected.isEmpty() ? 1 : 2) + entry.label().length();
            // Retain each name and enough room for at least one code point and an ellipsis.
            if (remaining - prefix < (selected.size() + 1) * 3) break;
            remaining -= prefix;
            selected.add(entry);
        }
        if (selected.isEmpty()) out.append("\n없음");
        int limit = remaining;
        int left = selected.size();
        for (int length : selected.stream().mapToInt(c -> c.text().length()).sorted().toArray()) {
            limit = remaining / left;
            if (length > limit) break;
            remaining -= length;
            left--;
        }
        for (int i = 0; i < selected.size(); i++) {
            Comment entry = selected.get(i);
            out.append(i == 0 ? "\n" : "\n\n").append(entry.label()).append(clip(entry.text(), limit));
        }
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
