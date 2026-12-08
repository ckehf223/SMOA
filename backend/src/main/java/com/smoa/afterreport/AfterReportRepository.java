package com.smoa.afterreport;

import java.util.List;
import java.util.Optional;
import java.time.LocalDate;
import java.util.function.Consumer;

import com.smoa.afterreport.AfterReportData.Draft;
import com.smoa.afterreport.AfterReportData.Filter;
import com.smoa.afterreport.AfterReportData.Row;
import com.smoa.afterreport.AfterReportData.NameSource;
import com.smoa.afterreport.AfterReportData.NameMember;
import com.smoa.afterreport.AfterReportData.NameApplied;
import com.smoa.afterreport.AfterReportData.Role;
import com.smoa.audit.AuditStamp;

interface AfterReportRepository {
    record Results(List<Row> items, long total) {}

    Results find(Filter filter);

    void visit(Filter filter, Consumer<Row> visitor);

    /** Insert one participant row or atomically replace the organizer submission at the same key. */
    Row save(Draft draft);

    Optional<NameSource> nameSource(String id, Role role);
    List<NameMember> nameMembers(LocalDate date);
    NameApplied correctName(NameSource expected, NameMember member, AuditStamp stamp);
}
