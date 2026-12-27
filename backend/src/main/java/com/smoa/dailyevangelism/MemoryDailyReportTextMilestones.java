package com.smoa.dailyevangelism;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Repository;

import com.smoa.permission.DistrictKey;

@Repository
@Profile("local-memory")
class MemoryDailyReportTextMilestones implements DailyReportTextMilestones {
    private final DailyEvangelismRepository records;
    MemoryDailyReportTextMilestones(DailyEvangelismRepository records) { this.records=records; }

    @Override
    public Data read(List<DistrictKey> districts, LocalDate from, LocalDate through, LocalDate day) {
        var events=new ArrayList<Event>();
        var arrivals=new ArrayList<Arrival>();
        for(var district:districts) for(var person:records.targets(district,through)) {
            var form=records.readTargetForm(district,person.id());
            for(var field:Map.of("findB","findDate","manpik","manpikDate","findA","findADate","hapB","habBDate").entrySet()) {
                var date="findB".equals(field.getKey()) ? person.findDate()
                        : DailyEvangelismRules.storedDate(Objects.toString(form.get(field.getValue()),"").replace("-",""));
                if(date==null || date.isBefore(from) || date.isAfter(through)) continue;
                events.add(new Event(district,date,field.getKey(),1));
                if(day.equals(date) && ("findA".equals(field.getKey()) || "hapB".equals(field.getKey())))
                    arrivals.add(new Arrival(district,Long.toString(person.id()),person.name(),field.getKey()));
            }
        }
        return new Data(List.copyOf(events),List.copyOf(arrivals));
    }
}
