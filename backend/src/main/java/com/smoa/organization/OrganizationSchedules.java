package com.smoa.organization;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;
import com.smoa.config.LibraryContext;
import com.smoa.organization.persistence.ReorganizationMapper;
import com.smoa.reference.DistrictCalendar;

/** Append-only calendar, sharing the same transaction as the membership periods. */
@Component
@Profile({"local","prod"})
public class OrganizationSchedules {
    public record Rename(String district, String before, String after, boolean retired) {}
    public record Movement(String id, String source, String destination, String oldClass, String newClass,
                           String oldTitle, String newTitle) {}
    public record Entry(String day, String region, List<Rename> renames, List<Movement> movements) {}

    private final ReorganizationMapper mapper;
    private final String library;
    private final DistrictCalendar external;
    private final ObjectMapper json;

    public OrganizationSchedules(ReorganizationMapper mapper, LibraryContext library, DistrictCalendar external,
                                 ObjectMapper json) {
        this.mapper=mapper;
        this.library=library.id();
        this.external=external;
        this.json=json;
    }

    List<Entry> entries() {
        return mapper.plans(library).stream().map(value -> {
            try {
                return json.readValue(value,Entry.class);
            } catch (JsonProcessingException e) {
                throw new IllegalStateException("조직개편 이력을 읽을 수 없습니다.");
            }
        }).toList();
    }

    /** Old aggregate snapshots cannot be redistributed after a personnel-only change either. */
    public boolean changedBetween(String region, LocalDate date, LocalDate through) {
        return external.changes().stream().anyMatch(c -> c.regionCode().equals(region)
                    && c.from().isAfter(date) && !c.from().isAfter(through))
                || entries().stream().anyMatch(e -> e.region().equals(region)
                    && LocalDate.parse(e.day()).isAfter(date) && !LocalDate.parse(e.day()).isAfter(through));
    }

    public DistrictCalendar calendar() {
        var changes = new ArrayList<>(external.changes());
        for (var entry : entries()) {
            for (var rename : entry.renames()) {
                changes.add(new DistrictCalendar.Change(LocalDate.parse(entry.day()), entry.region(),
                        rename.district(), rename.after(), rename.retired()));
            }
        }
        return changes.isEmpty() ? external : new DistrictCalendar(changes);
    }

    void append(Entry entry, AuditStamp stamp) {
        String key = "ORG2_" + LocalDate.parse(entry.day()).format(DateTimeFormatter.BASIC_ISO_DATE)
                + "_" + entry.region();
        try {
            var value = json.writeValueAsString(entry);
            if (mapper.insertPlan(Map.of("libId",library,"key",key,"value",value,"stamp",stamp)) != 1)
                throw ApiException.conflict("PLAN_CHANGED","조직개편 이력 저장에 실패했습니다.");
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("조직개편 이력을 저장할 수 없습니다.");
        }
    }
}
