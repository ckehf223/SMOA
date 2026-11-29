package com.smoa.analysis;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.text.Collator;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

import com.smoa.analysis.AnalysisData.Finding;

final class DiagnosticDemographics {
    static final String MISSING = "미입력", UNCERTAIN = "확인 필요";
    record Bucket(String label, long count, double share) {}
    record Distribution(long recorded, long missing, long uncertain, List<Bucket> rows) {}
    record Summary(int total, Distribution age, Distribution gender, Distribution residence) {}
    private record Province(String label, Set<String> municipalities) {}
    private static final Map<String, Province> PROVINCES = new HashMap<>();
    private static final Map<String, String> MUNICIPALITIES = new HashMap<>();

    static {
        try (var reader = new BufferedReader(new InputStreamReader(
                java.util.Objects.requireNonNull(DiagnosticDemographics.class.getResourceAsStream("/diagnostic-areas.tsv")),
                StandardCharsets.UTF_8))) {
            for (String line; (line = reader.readLine()) != null;) {
                String[] cols = line.split("\t", -1);
                var names = cols[2].isEmpty() ? Set.<String>of() : Set.copyOf(Arrays.asList(cols[2].split(" ")));
                var province = new Province(cols[0], names);
                PROVINCES.put(province.label(), province);
                for (String alias : cols[1].split(" ")) PROVINCES.put(alias, province);
                for (String name : names) MUNICIPALITIES.merge(name, province.label() + " " + name, (a, b) -> UNCERTAIN);
            }
        } catch (IOException e) { throw new ExceptionInInitializerError(e); }
    }

    private DiagnosticDemographics() {}

    static Summary summarize(List<Finding> findings) {
        Comparator<String> korean = Collator.getInstance(Locale.KOREAN)::compare;
        return new Summary(findings.size(),
                distribution(findings, finding -> ageBand(finding.age()), Comparator.comparingInt(
                        label -> label.endsWith("대") ? Integer.parseInt(label.substring(0, label.length() - 1)) : 0), false),
                distribution(findings, finding -> gender(finding.gender()), korean, false),
                distribution(findings, finding -> area(finding.residence()), korean, true));
    }

    private static Distribution distribution(List<Finding> findings, Function<Finding, String> classify,
            Comparator<String> labels, boolean byCount) {
        var counts = findings.stream().collect(Collectors.groupingBy(classify, Collectors.counting()));
        long missing = counts.getOrDefault(MISSING, 0L), uncertain = counts.getOrDefault(UNCERTAIN, 0L);
        var order = Comparator.<String>comparingInt(x -> MISSING.equals(x) ? 2 : UNCERTAIN.equals(x) ? 1 : 0);
        if (byCount) order = order.thenComparing(Comparator.<String>comparingLong(counts::get).reversed());
        var rows = counts.keySet().stream().sorted(order.thenComparing(labels))
                .map(x -> new Bucket(x, counts.get(x), (double) counts.get(x) / findings.size())).toList();
        return new Distribution(findings.size() - missing - uncertain, missing, uncertain, rows);
    }

    private static String ageBand(Integer age) {
        if (age == null) return MISSING;
        if (age < 0 || age > 120) return UNCERTAIN;
        return age < 10 ? "10세 미만" : age / 10 * 10 + "대";
    }

    private static String gender(String value) {
        if (value == null || value.isBlank() || value.equals(MISSING)) return MISSING;
        return switch (value.strip()) {
            case "MM", "남", "남성" -> "남";
            case "FM", "여", "여성" -> "여";
            case "기타" -> "기타";
            default -> UNCERTAIN;
        };
    }

    // Only verified administrative names may leave the address parser.
    static String area(String value) {
        if (value == null || value.isBlank() || MISSING.equals(value.strip())) return MISSING;
        String[] parts = value.strip().split("[\\s,]+", 3);
        String first = parts[0], second = parts.length > 1 ? parts[1] : "";
        if ("광주".equals(first) || "광주시".equals(first))
            return PROVINCES.get("광주").municipalities().contains(second) ? "광주 " + second : UNCERTAIN;
        var province = PROVINCES.get(first);
        if (province == null) return MUNICIPALITIES.getOrDefault(first, UNCERTAIN);
        return province.municipalities().contains(second) ? province.label() + " " + second : province.label();
    }
}
