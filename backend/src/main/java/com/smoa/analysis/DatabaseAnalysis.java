package com.smoa.analysis;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import com.smoa.analysis.AnalysisData.Activity;
import com.smoa.analysis.AnalysisData.Filter;
import com.smoa.analysis.AnalysisData.GoalAttainment;
import com.smoa.analysis.AnalysisData.Member;
import com.smoa.analysis.AnalysisData.Rows;
import com.smoa.module.mapper.AnalyticsMapper;
import com.smoa.permission.DataScope;
import com.smoa.permission.ScopeType;

@Component
@Profile({"local", "prod"})
@Transactional(readOnly = true)
public class DatabaseAnalysis {
    private final AnalysisMapper mapper;
    private final AnalyticsMapper analytics;

    public DatabaseAnalysis(AnalysisMapper mapper, AnalyticsMapper analytics) {
        this.mapper = mapper;
        this.analytics = analytics;
    }

    public Rows read(DataScope scope, Filter filter, LocalDate firstFindingDay, boolean allActivityTypes) {
        if (scope.isEmptyAssignment()) return new Rows(List.of(), List.of());
        var schema = analytics.dashboardSchema();
        var districts = scope.districts().stream().sorted().toList();
        boolean unassigned = scope.type() == ScopeType.ALL;
        LocalDate firstActivityDay = filter.from() == null ? null : filter.from().minusDays(1);
        return new Rows(mapper.selectFindings(schema, filter.startingOn(firstFindingDay), districts, unassigned),
                mapper.selectActivities(schema, filter.startingOn(firstActivityDay), districts, unassigned, allActivityTypes));
    }

    public List<Member> districtMembers(DataScope scope, Filter filter, LocalDate day) {
        if (scope.isEmptyAssignment()) return List.of();
        return mapper.selectDistrictMembers(day, filter, scope.districts().stream().sorted().toList(), scope.type() == ScopeType.ALL);
    }

    public List<Activity> activities(Map<String, Object> schema, DataScope scope, Filter filter) {
        if (scope.isEmptyAssignment()) return List.of();
        return mapper.selectActivities(schema, filter.startingOn(filter.from().minusDays(1)),
                scope.districts().stream().sorted().toList(), scope.type() == ScopeType.ALL, true);
    }

    public List<GoalAttainment> goalAttainments(DataScope scope, LocalDate from, LocalDate to) {
        if (scope.isEmptyAssignment()) return List.of();
        return mapper.selectGoalAttainments(analytics.dashboardSchema(), new Filter(from, to, null, null, false),
                scope.districts().stream().sorted().toList(), scope.type() == ScopeType.ALL);
    }
}
