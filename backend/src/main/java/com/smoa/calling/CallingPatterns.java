package com.smoa.calling;

import java.time.LocalDate;
import java.time.Period;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/** Rates use attempts in each bucket, including repeated calls to the same target. */
record CallingPatterns(List<Bucket> ageHours, List<Bucket> weekdays, List<Bucket> ageWeekdays,
        List<Bucket> sinceFinding, int missingAge, int missingFindingDate, List<Age> byAge) {
    record Bucket(String age, Integer period, int count, int successes, Double rate) {}
    record Age(String age, int count, int successes, int failures, Double rate, Double failureRate) {}
    private record Key(String age, int period) {}
    private static final List<Integer> LIMITS = List.of(0, 1, 3, 7, 14, 30);
    private static final Comparator<Key> ORDER = Comparator.comparingInt((Key key) ->
            key.age().matches("[0-9]+") ? Integer.parseInt(key.age()) : Integer.MAX_VALUE).thenComparingInt(Key::period);
    private static final class Count {
        int count, successes;
        void add(boolean success) { count++; if (success) successes++; }
        Bucket bucket(String age, int period) {
            return new Bucket(age, period, count, successes, count == 0 ? null : 100.0 * successes / count);
        }
    }

    static CallingPatterns from(List<CallingRecord> rows) {
        Map<Key, Count> hours = new TreeMap<>(ORDER), weekdays = new TreeMap<>(ORDER), ageDays = new TreeMap<>(ORDER);
        Map<Key, Count> ages = new TreeMap<>(ORDER);
        for (int day = 1; day <= 7; day++) weekdays.put(new Key("", day), new Count());
        var delays = LIMITS.stream().map(n -> new Count()).toList();
        int unknownAge = 0, unknownDate = 0;
        for (var row : rows) {
            boolean success = "만픽".equals(row.outcome().result());
            String age = exactAge(row.subject().age(), row.date());
            if (age == null) { unknownAge++; age = "나이 미상"; }
            ages.computeIfAbsent(new Key(age,0), k -> new Count()).add(success);
            int hour = row.time() == null ? -1 : row.time().getHour();
            int day = row.date().getDayOfWeek().getValue();
            hours.computeIfAbsent(new Key(age, hour), k -> new Count()).add(success);
            weekdays.computeIfAbsent(new Key("", day), k -> new Count()).add(success);
            ageDays.computeIfAbsent(new Key(age, day), k -> new Count()).add(success);
            var found = row.subject().foundDate();
            if (found == null || found.isAfter(row.date())) { unknownDate++; continue; }
            long elapsed = ChronoUnit.DAYS.between(found, row.date());
            for (int i = 0; i < LIMITS.size(); i++) if (elapsed <= LIMITS.get(i)) delays.get(i).add(success);
        }
        var cumulative = new ArrayList<Bucket>();
        for (int i = 0; i < LIMITS.size(); i++) cumulative.add(delays.get(i).bucket(null, LIMITS.get(i)));
        var byAge=ages.entrySet().stream().map(entry->{
            var count=entry.getValue();
            return new Age(entry.getKey().age(),count.count,count.successes,count.count-count.successes,
                    100.0*count.successes/count.count,100.0*(count.count-count.successes)/count.count);
        }).toList();
        return new CallingPatterns(buckets(hours), buckets(weekdays), buckets(ageDays), cumulative, unknownAge, unknownDate,byAge);
    }

    private static List<Bucket> buckets(Map<Key, Count> counts) {
        return counts.entrySet().stream().map(e -> e.getValue().bucket(e.getKey().age(), e.getKey().period())).toList();
    }

    private static String exactAge(String raw, LocalDate callDate) {
        if (raw == null) return null;
        String text = raw.strip().replace(" ", "");
        int age;
        if (text.matches("[0-9]{8}|[0-9]{4}-[0-9]{2}-[0-9]{2}")) {
            try {
                LocalDate birth = LocalDate.parse(text.replace("-", ""), DateTimeFormatter.BASIC_ISO_DATE);
                if (birth.isAfter(callDate)) return null;
                age = Period.between(birth, callDate).getYears();
            } catch (DateTimeParseException ex) { return null; }
        } else if (text.matches("[0-9]{1,3}(세|살)?")) {
            age = Integer.parseInt(text.replaceAll("[^0-9]", ""));
        } else if (text.matches("[0-9]{4}년생")) {
            age = callDate.getYear() - Integer.parseInt(text.substring(0, 4));
        } else return null;
        if (age < 0 || age > 120) return null;
        return Integer.toString(age);
    }
}
