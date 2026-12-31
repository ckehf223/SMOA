package com.smoa.analysis;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;

import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.smoa.program.ProgramAction;
import com.smoa.security.CurrentAccount;

@RestController
@RequestMapping("/api/programs")
public class AnalysisController {
    private final AnalysisService service;

    AnalysisController(AnalysisService service) {
        this.service = service;
    }

    @GetMapping("/daily/analysis")
    public DailyWorkAnalysis.Summary daily(@RequestParam(required=false) String from,@RequestParam(required=false) String to,
            @RequestParam(required=false) String regionCode,@RequestParam(required=false) String districtCode) {
        return service.daily(CurrentAccount.require(),from,to,regionCode,districtCode,500);
    }

    @GetMapping("/daily/export/analysis.xlsx")
    public ResponseEntity<byte[]> dailyExport(@RequestParam(required=false) String from,@RequestParam(required=false) String to,
            @RequestParam(required=false) String regionCode,@RequestParam(required=false) String districtCode,
            @RequestParam(required=false) String dimension) throws IOException {
        if(dimension!=null&&!DailyWorkAnalysis.DIMENSIONS.contains(dimension))
            throw com.smoa.common.ApiException.badRequest("INVALID_DIMENSION","집계 기준을 확인하세요.");
        var grant=CurrentAccount.require();
        AnalysisService.require(grant,"daily",ProgramAction.EXPORT);
        var data=service.daily(grant,from,to,regionCode,districtCode,dimension==null?Integer.MAX_VALUE:0);
        try(var book=new XSSFWorkbook()) {
            for(String label:DailyWorkAnalysis.DIMENSIONS) {
                if(dimension!=null&&!label.equals(dimension))continue;
                var sheet=book.createSheet(label);
                row(sheet,"구분","활동자 수","활동일수","기록 수","활동시간(분)","최초 창출","시간 미기록");
                for(var group:data.groups().get(label))row(sheet,group.label(),group.workers(),group.days(),
                        group.activities(),group.minutes(),group.findings(),group.missingTime());
            }
            if(dimension==null) {
                var sheet=book.createSheet("활동 구간");
                row(sheet,"활동일","지역 / 구역","반","활동자","시작","종료","순활동(분)");
                for(var segment:data.segments())row(sheet,segment.day(),segment.district(),segment.className(),segment.worker(),segment.start(),
                        segment.end(),segment.minutes());
            }
            return workbook(book,"SMOA-activity-analysis.xlsx");
        }
    }

    @GetMapping("/findingStats/options")
    public List<AnalysisService.DistrictOption> findingOptions(@RequestParam(required = false) java.time.LocalDate asOf) {
        return service.districts(CurrentAccount.require(), AnalysisService.FINDINGS, asOf);
    }

    @GetMapping("/findingStats/data/summary")
    public FindingAnalysis.Summary finding(@RequestParam(required = false) String from,
            @RequestParam(required = false) String to, @RequestParam(required = false) String regionCode,
            @RequestParam(required = false) String districtCode, @RequestParam(required = false) String job) {
        return service.finding(CurrentAccount.require(), from, to, regionCode, districtCode, job);
    }

    @GetMapping("/findingStats/export/summary.xlsx")
    public ResponseEntity<byte[]> findingExport(@RequestParam(required = false) String from,
            @RequestParam(required = false) String to, @RequestParam(required = false) String regionCode,
            @RequestParam(required = false) String districtCode, @RequestParam(required = false) String job) throws IOException {
        var grant = CurrentAccount.require();
        AnalysisService.require(grant, AnalysisService.FINDINGS, ProgramAction.EXPORT);
        var result = service.finding(grant, from, to, regionCode, districtCode, job);
        try (var book = new XSSFWorkbook()) {
            var summary = book.createSheet("요약");
            row(summary, "기간 내 노방 찾기", result.total());
            row(summary, "주관 구간 연결", result.linked());
            row(summary, "직업 조건 내 연결", result.selectedLinked());
            row(summary, "시각 미입력", result.gaps().missingTime());
            row(summary, "구역 미입력", result.gaps().missingDistrict());
            row(summary, "주관 구간 없음", result.gaps().noSession());
            row(summary, "둘 이상의 주관자", result.gaps().ambiguous());
            var dates = book.createSheet("일자별");
            row(dates, "날짜", "찾기", "시각 미입력");
            result.days().forEach(day -> row(dates, day.date(), day.total(), day.missingTime()));
            var hours = book.createSheet("시간대별");
            row(hours, "시간대", "찾기", "직업 조건 내 주관 연결", "고유 활동자", "연인원", "순인분", "활동 시간 내 찾기");
            result.hours().forEach(hour -> row(hours, hour.hour(), hour.total(), hour.linked(), hour.workers(), hour.workerDays(), hour.minutes(), hour.covered()));
            var leaders = book.createSheet("주관자별");
            row(leaders, "주관자", "직업구분", "주관구간", "순주관시간(분)", "시간대 찾기", "시간당 찾기", "회차 미확정");
            var sessions = book.createSheet("주관 구간");
            row(sessions, "주관자", "구역", "시작", "종료", "분", "연결 찾기");
            result.leaders().forEach(leader -> {
                row(leaders, leader.name(), result.jobLabels().get(leader.jobCode()), leader.sessions().size(), leader.minutes(), leader.linked(),
                        leader.efficiency(), leader.uncertainSessions());
                leader.sessions().forEach(session -> row(sessions, leader.name(), session.district(), session.start(),
                        session.end(), session.minutes(), session.linked()));
            });
            var venues = book.createSheet("주관자·장소 회차 점수");
            row(venues, "순위", "주관자", "직업구분", "장소", "회차", "연결 찾기(점)", "회차당 찾기");
            result.venueScores().rows().forEach(s -> row(venues, s.rank(), s.name(), result.jobLabels().getOrDefault(s.jobCode(), s.jobCode()), s.place(), s.sessions(), s.findings(), s.perSession()));
            row(summary, "회차 후보 중복", result.venueScores().ambiguous());
            row(summary, "회차 연결 근거 부족", result.venueScores().unmatched());
            row(summary, "주관자·장소 확인 필요 회차", result.venueScores().unclearSessions());
            return workbook(book, "findingStats.xlsx");
        }
    }

    @GetMapping("/diagnostics/options")
    public List<AnalysisService.DistrictOption> diagnosticOptions(@RequestParam(required = false) String anchor,
            @RequestParam(required = false) String kind) {
        return service.diagnosticDistricts(CurrentAccount.require(), anchor, kind);
    }

    @GetMapping("/diagnostics/data/summary")
    public DiagnosticsAnalysis.Summary diagnostics(@RequestParam(required = false) String anchor,
            @RequestParam(required = false) String kind, @RequestParam(required = false) String regionCode,
            @RequestParam(required = false) String districtCode, @RequestParam(required = false) Integer weekday) {
        return service.diagnostics(CurrentAccount.require(), anchor, kind, regionCode, districtCode, weekday);
    }

    @GetMapping("/diagnostics/export/summary.xlsx")
    public ResponseEntity<byte[]> diagnosticsExport(@RequestParam(required = false) String anchor,
            @RequestParam(required = false) String kind, @RequestParam(required = false) String regionCode,
            @RequestParam(required = false) String districtCode, @RequestParam(required = false) Integer weekday,
            @RequestParam(required = false) String place, @RequestParam(required = false) String hour,
            @RequestParam(required = false) String venueRegionCode, @RequestParam(required = false) String venueDistrictCode) throws IOException {
        var grant = CurrentAccount.require();
        AnalysisService.require(grant, AnalysisService.DIAGNOSTICS, ProgramAction.EXPORT);
        var result = service.diagnostics(grant, anchor, kind, regionCode, districtCode, weekday);
        var activity = regionCode == null && venueRegionCode != null
                ? service.venue(grant, anchor, kind, venueRegionCode, venueDistrictCode, weekday) : result.activity();
        try (var book = new XSSFWorkbook()) {
            var periods = book.createSheet("기간 비교");
            row(periods, "시작", "종료", "노방 찾기", "노방 활동", "찾기 시각 누락", "찾기 장소 누락", "활동 시각 누락", "활동 장소 누락", "활동자 누락");
            var cohorts = book.createSheet("단계");
            row(cohorts, "시작", "종료", "단계", "기준 일수", "전체", "기간 내 도달", "관찰 완료", "관찰 중", "도달 비율");
            for (var summary : result.periods()) {
                var period = summary.period();
                var quality = summary.quality();
                row(periods, period.from(), period.to(), summary.roadFindings(), summary.roadActivities(), quality.findingsWithoutTime(),
                        quality.findingsWithoutPlace(), quality.activitiesWithoutTime(), quality.activitiesWithoutPlace(), quality.activitiesWithoutWorker());
                summary.cohorts().forEach(cohort -> row(cohorts, period.from(), period.to(), cohort.label(), cohort.days(),
                        cohort.started(), cohort.reached(), cohort.completed(), cohort.observing(), cohort.rate()));
            }
            var places = book.createSheet("장소·시간대");
            row(places, "장소", "시간대", "활동 회차", "고유 활동자", "순인분", "전체 찾기", "연결", "미연결",
                    "건/인시간", "7일 관찰 완료 인분", "7일 내 만픽", "10인시간당 7일 내 만픽");
            activity.cells().stream().filter(c -> venueMatches(place, hour, c.place(), c.hour())).forEach(cell -> {
                var v = cell.metrics();
                row(places, cell.place(), cell.hour(), v.sessions(), v.workers(), v.minutes(), v.findings(), v.matched(), v.unmatched(),
                        v.perHour(), v.matureMinutes(), v.reached7(), v.perTenHours7());
            });
            var details = book.createSheet("장소·시간대 회차 상세");
            row(details, "날짜", "구역", "반", "장소", "시간대", "회차 시간", "활동 회차", "고유 활동자",
                    "순인분", "전체 찾기", "연결", "미연결", "건/인시간");
            activity.details().stream().filter(d -> venueMatches(place, hour, d.place(), d.hour())).forEach(detail -> {
                var v = detail.metrics();
                row(details, detail.date(), detail.district(), detail.className(), detail.place(), detail.hour(), detail.session(),
                        v.sessions(), v.workers(), v.minutes(), v.findings(), v.matched(), v.unmatched(), v.perHour());
            });
            var teams = book.createSheet("구역·반별 단계 도달");
            row(teams, "구역", "반", "단계", "기준 일수", "출발", "관찰 완료", "도달", "관찰 중", "도달률");
            result.groupCohorts().forEach(g -> {
                var c = g.cohort();
                row(teams, g.district(), g.className(), c.label(), c.days(), c.started(), c.completed(), c.reached(), c.observing(), c.rate());
            });
            var staffing = book.createSheet("반별 인력");
            row(staffing, "반", "명부", "전일자", "반일자", "직장인", "미입력", "참여자", "참여 전일자", "참여 반일자",
                    "참여 직장인", "참여 미입력", "순인분", "연결 찾기", "찾B", "관찰 완료", "7일 내 만픽", "관찰 중");
            result.staffing().classes().forEach(c -> {
                var values = new java.util.ArrayList<Object>(List.of(c.label(), c.roster()));
                DiagnosticStaffing.ROLES.forEach(role -> values.add(c.roles().getOrDefault(role, 0L)));
                values.add(c.participants());
                DiagnosticStaffing.ROLES.forEach(role -> values.add(c.participantRoles().getOrDefault(role, 0L)));
                values.addAll(List.of(c.minutes(), c.matched(), c.findings(), c.completed(), c.reached(), c.observing()));
                row(staffing, values.toArray());
            });
            var relation = book.createSheet("명부 구성과 실적");
            row(relation, "직업", "표본 구역·반", "표본 구역", "순위상관", "산출 기준");
            result.staffing().associations().forEach(a -> row(relation, a.role(), a.samples(), a.districts(), a.rho(), a.reason()));
            var people = book.createSheet("대상자 구성");
            row(people, "항목", "구분", "인원", "구성비");
            var demo = result.demographics();
            for (var dim : List.of(java.util.Map.entry("나이", demo.age()), java.util.Map.entry("성별", demo.gender()),
                    java.util.Map.entry("거주 권역", demo.residence())))
                dim.getValue().rows().forEach(b -> row(people, dim.getKey(), b.label(), b.count(), b.share()));
            return workbook(book, "diagnostics.xlsx");
        }
    }

    private static boolean venueMatches(String place, String hour, String cellPlace, Integer cellHour) {
        return (place == null || place.equals(cellPlace))
                && (hour == null || hour.equals(cellHour == null ? "unknown" : cellHour.toString()));
    }

    @GetMapping("/diagnostics/data/venue")
    public VenueActivityAnalysis.Result venue(@RequestParam(required = false) String anchor,
            @RequestParam(required = false) String kind, @RequestParam(required = false) String regionCode,
            @RequestParam(required = false) String districtCode, @RequestParam(required = false) Integer weekday) {
        return service.venue(CurrentAccount.require(), anchor, kind, regionCode, districtCode, weekday);
    }

    private static void row(Sheet sheet, Object... values) {
        var row = sheet.createRow(sheet.getPhysicalNumberOfRows());
        for (int i = 0; i < values.length; i++) {
            Object v = values[i];
            if (v == null) continue;
            if (v instanceof Number number) row.createCell(i).setCellValue(number.doubleValue());
            else row.createCell(i).setCellValue(v.toString());
        }
    }

    private static ResponseEntity<byte[]> workbook(XSSFWorkbook book, String name) throws IOException {
        var bytes = new ByteArrayOutputStream();
        book.write(bytes);
        return ResponseEntity.ok().header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name).build().toString())
                .contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                .body(bytes.toByteArray());
    }
}
