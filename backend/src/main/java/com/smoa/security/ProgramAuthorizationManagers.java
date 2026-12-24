package com.smoa.security;

import java.util.Set;

import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.authorization.AuthorizationManager;
import org.springframework.security.core.Authentication;
import org.springframework.security.web.access.intercept.RequestAuthorizationContext;
import org.springframework.stereotype.Component;

import com.smoa.access.AccessGrant;
import com.smoa.program.Program;
import com.smoa.program.ProgramAction;

import jakarta.servlet.http.HttpServletRequest;

/**
 * URL 계약 기반 인가. 판정은 {@link AccountStateFilter} 가 방금 다시 계산한 {@link AccessGrant} 로만 한다.
 * <ul>
 *   <li>페이지: {@code /pages/<파일>.html} 은 접근 가능한(활성 프로그램 + 활성 패키지 + access/read) 프로그램의 pagePath 와
 *       정확히 같을 때만 허용. 미등록 경로·비활성 프로그램·권한 없음은 거부.</li>
 *   <li>API: {@code /api/programs/{programId}/**}. GET/HEAD=read, POST/PUT/PATCH/DELETE=write,
 *       {@code /api/programs/{programId}/export/**} 는 export(GET/HEAD/POST). 그 밖의 방식은 거부.</li>
 *   <li>{@code /api/admin/**}: 총관리자 시스템 패키지의 계정.</li>
 * </ul>
 */
@Component
public class ProgramAuthorizationManagers {

    static final String PROGRAM_API_PREFIX = "/api/programs/";
    private static final Set<String> READ_METHODS = Set.of("GET", "HEAD");
    private static final Set<String> WRITE_METHODS = Set.of("POST", "PUT", "PATCH", "DELETE");
    private static final Set<String> EXPORT_METHODS = Set.of("GET", "HEAD", "POST");
    private static final Set<String> READ_ONLY_POSTS = Set.of(
            PROGRAM_API_PREFIX + "daily/workbook/context", PROGRAM_API_PREFIX + "daily/workbook/inspect");
    // 공유 색상은 메뉴 조회자 모두 설정할 수 있다. 행·공통코드·공용 보기 쓰기 권한은 그대로 둔다.
    private static final Set<String> RESULT_COLOR_PATHS = Set.of(
            PROGRAM_API_PREFIX + "callingSheetNotion/notion/result-colors",
            PROGRAM_API_PREFIX + "callingAssign/notion/result-colors",
            PROGRAM_API_PREFIX + "callingDistribute/result-colors");

    private static final AuthorizationDecision DENY = new AuthorizationDecision(false);

    public record ProgramRequest(String programId, ProgramAction action) {}

    /** 인가와 범위 투영이 같은 URL·HTTP 동작 계약을 사용한다. */
    public static ProgramRequest programRequest(HttpServletRequest request) {
        String path = pathOf(request);
        if (!path.startsWith(PROGRAM_API_PREFIX)) return null;
        String[] segments = path.substring(PROGRAM_API_PREFIX.length()).split("/", -1);
        if (segments[0].isEmpty()) return null;
        String method = request.getMethod();
        boolean exportPath = segments.length > 1 && "export".equals(segments[1]);
        ProgramAction action = exportPath ? (EXPORT_METHODS.contains(method) ? ProgramAction.EXPORT : null)
                : READ_METHODS.contains(method) ? (writeHelper(request, segments) ? ProgramAction.WRITE : ProgramAction.READ)
                : "POST".equals(method) && READ_ONLY_POSTS.contains(path) ? ProgramAction.READ
                : "PUT".equals(method) && RESULT_COLOR_PATHS.contains(path) ? ProgramAction.READ
                : WRITE_METHODS.contains(method) ? ProgramAction.WRITE : null;
        return action == null ? null : new ProgramRequest(segments[0], action);
    }

    /** 편집 전용 조회도 저장과 동일한 구역 범위를 사용한다. 일반 조회 범위가 편집 범위보다 넓을 수 있다. */
    private static boolean writeHelper(HttpServletRequest request, String[] segments) {
        String program = segments[0];
        String route = String.join("/", java.util.Arrays.copyOfRange(segments, 1, segments.length));
        if (("people".equals(program) || "dailyEvangelism".equals(program)) && route.startsWith("target-editor/")) return true;
        if ("people".equals(program) && route.matches("items/[^/]+/edit-phone")) return true;
        if ("activities".equals(program) && route.startsWith("time-segments/")) return true;
        if (Set.of("callingManage", "callingSheet", "callingSheetNotion", "callingAssign").contains(program) && "targets".equals(route)) return true;
        if (Set.of("callingSheet", "callingSheetNotion", "callingAssign").contains(program) && ("true".equalsIgnoreCase(request.getParameter("trash"))
                || Set.of("true", "on", "yes", "1").contains(java.util.Objects.toString(
                        request.getParameter("includeDeleted"), "").strip().toLowerCase(java.util.Locale.ROOT)))) return true;
        if ("applicationReview".equals(program) && ("assignment-options".equals(route)
                || route.matches("items/[^/]+/resubmission"))) return true;
        if (Set.of("yeobeakApplications","applicationReview").contains(program)
                && ("entry-options".equals(route)||route.matches("items/[^/]+/management"))) return true;
        if ("dailyEvangelism".equals(program) && route.matches("data/holds/[^/]+/resubmission-options")) return true;
        return Set.of("afterAll", "afterOrganizer", "afterParticipant").contains(program)
                && route.matches("items/[^/]+/name-options");
    }

    public AuthorizationManager<RequestAuthorizationContext> pages() {
        return (supplier, context) -> {
            AccessGrant grant = grantOf(supplier.get());
            if (grant == null) {
                return DENY;
            }
            String path = pathOf(context.getRequest());
            for (Program program : grant.programs().values()) {
                if (program.pagePath().equals(path)) {
                    return new AuthorizationDecision(
                            grant.canAll(program.programId(), ProgramAction.ACCESS, ProgramAction.READ));
                }
            }
            return DENY;
        };
    }

    public AuthorizationManager<RequestAuthorizationContext> programApi() {
        return (supplier, context) -> {
            AccessGrant grant = grantOf(supplier.get());
            if (grant == null) {
                return DENY;
            }
            ProgramRequest target = programRequest(context.getRequest());
            if (target == null) {
                return DENY;
            }
            return new AuthorizationDecision(
                    grant.canAll(target.programId(), ProgramAction.ACCESS, ProgramAction.READ, target.action()));
        };
    }

    public AuthorizationManager<RequestAuthorizationContext> superAdmin() {
        return (supplier, context) -> {
            AccessGrant grant = grantOf(supplier.get());
            return new AuthorizationDecision(grant != null && grant.account().active() && grant.superAdmin());
        };
    }

    private static AccessGrant grantOf(Authentication authentication) {
        return authentication instanceof AccountAuthentication a ? a.grant() : null;
    }

    static String pathOf(HttpServletRequest request) {
        String uri = request.getRequestURI();
        String contextPath = request.getContextPath();
        return contextPath != null && !contextPath.isEmpty() && uri.startsWith(contextPath)
                ? uri.substring(contextPath.length())
                : uri;
    }
}
