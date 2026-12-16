package com.smoa.callingsheet;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.smoa.access.AccessGrant;
import com.smoa.account.UnitOfWork;
import com.smoa.calling.CallingSheetAttemptsService;
import com.smoa.calling.CallingSheetAttemptsService.BundleRow;
import com.smoa.calling.CallingSheetAttemptsService.Pending;
import com.smoa.common.ApiException;
import com.smoa.program.ProgramAction;

@Service
public class CallingSheetAutosaveService {
    public record Input(String operationId, Long rowVersion, Map<String,Object> fields, List<Map<String,Object>> rounds,
            List<Pending> attempts, Map<String,String> roundRevisions) {
        public Input {
            fields = fields == null ? Map.of() : fields;
            rounds = rounds == null ? List.of() : rounds;
            attempts = attempts == null ? List.of() : attempts;
        }

        boolean touchesCalls() {
            return !rounds.isEmpty() || !attempts.isEmpty() || fields.containsKey("assignedUserId") || fields.containsKey("callResult");
        }
    }

    public record Response(Map<String,Object> item, boolean replayed) {}

    private final CallingSheetService sheets;
    private final CallingSheetRepository repository;
    private final ObjectProvider<CallingSheetAttemptsService> attempts;
    private final UnitOfWork work;

    public CallingSheetAutosaveService(CallingSheetService sheets, CallingSheetRepository repository,
            ObjectProvider<CallingSheetAttemptsService> attempts, UnitOfWork work) {
        this.sheets = sheets;
        this.repository = repository;
        this.attempts = attempts;
        this.work = work;
    }

    public Response read(AccessGrant grant, long id) {
        var calls = attempts.getIfAvailable();
        Supplier<Response> read = () -> response(grant, sheets.get(grant, id, false), calls, false);
        return calls == null ? work.execute(read) : calls.worksheetRead(read);
    }

    public Response save(AccessGrant requestGrant, long id, Input input) {
        if (!CallingSheetAccess.notion(requestGrant)
                || !requestGrant.canAll(CallingSheetService.PROGRAM_ID, ProgramAction.ACCESS, ProgramAction.READ, ProgramAction.WRITE))
            throw ApiException.forbidden("ACCESS_DENIED", "콜링시트(노션) 쓰기 권한이 필요합니다.");
        if (input == null || input.rowVersion() == null || input.rowVersion() < 1
                || input.fields().keySet().stream().anyMatch(Set.of("id", "rowVersion", "rounds", "attempts")::contains)
                || input.fields().isEmpty() && input.rounds().isEmpty() && input.attempts().isEmpty()
                || input.touchesCalls() && input.roundRevisions() == null)
            throw ApiException.badRequest("INVALID_AUTOSAVE", "변경 내용과 버전을 확인해 주세요.");

        var calls = attempts.getIfAvailable();
        boolean writesAttempts = !input.attempts().isEmpty();
        var grant = writesAttempts ? requestGrant.restrictedTo("callingManage", ProgramAction.READ)
                .restrictedTo("callingManage", ProgramAction.WRITE) : requestGrant;
        if (writesAttempts && calls == null)
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "RESULTS_UNAVAILABLE", "차수별 결과 저장을 사용할 수 없습니다.");
        if (writesAttempts && !calls.canWrite(grant))
            throw ApiException.forbidden("ACCESS_DENIED", "콜링시트와 콜링 관리의 쓰기 권한이 필요합니다.");

        var receipt = Receipt.create(grant.accountId(), id, input);
        Supplier<Response> write = () -> {
            var current = sheets.get(grant, id, false);
            if (receipt.matches(current.sourceEnc())) return response(grant, current, calls, true);
            if (input.rowVersion() != current.rowVersion()) throw CallingSheetService.versionConflict();
            if (input.touchesCalls()) {
                if (calls != null) calls.checkRevisions(grant, id, input.roundRevisions());
                else if (!input.roundRevisions().isEmpty()) throw CallingSheetService.versionConflict();
            }

            var patch = new LinkedHashMap<>(input.fields());
            patch.put("rowVersion", input.rowVersion());
            if (!input.rounds().isEmpty()) patch.put("rounds", input.rounds());
            var saved = sheets.applyAutosave(grant, id, patch, receipt::record);
            if (writesAttempts) {
                // The bundle joins this transaction and validates the caller, request id and per-attempt versions.
                calls.bundle(grant, List.of(new BundleRow(id, saved.rowVersion(), Map.of(), null, input.attempts())));
                saved = sheets.get(grant, id, false);
            }
            return response(grant, saved, calls, false);
        };
        if (input.touchesCalls() && calls != null) return calls.atomicWorksheetWrite(writesAttempts, write);

        // Ordinary edits use the single-row optimistic write. Concurrent identical requests can race
        // at the SQL version predicate, so recheck the committed receipt outside the rolled-back snapshot.
        try {
            return work.execute(() -> repository.executeBatch(write));
        } catch (ApiException conflict) {
            if (!"VERSION_CONFLICT".equals(conflict.code())) throw conflict;
            return work.execute(() -> {
                var latest = sheets.get(grant, id, false);
                if (!receipt.matches(latest.sourceEnc())) throw conflict;
                return response(grant, latest, calls, true);
            });
        }
    }

    private Response response(AccessGrant grant, SheetRow row, CallingSheetAttemptsService calls, boolean replayed) {
        var items = sheets.worksheetItems(grant, List.of(row.withNotionStatus()));
        if (calls != null) calls.enrich(grant, Map.of("items", items));
        return new Response(items.getFirst(), replayed);
    }

    /** Only opaque request ids and digests are retained. Evicted requests still fail the original version check. */
    private record Receipt(String id, String digest) {
        private static final ObjectMapper JSON = new ObjectMapper().enable(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS);
        private static final String KEY = "_notionAutosaves";
        private static final int MAX_RECEIPTS = 24;

        static Receipt create(String actor, long sheet, Input input) {
            try {
                if (input.operationId() == null || !UUID.fromString(input.operationId()).toString().equalsIgnoreCase(input.operationId()))
                    throw new IllegalArgumentException();
                byte[] bytes = JSON.writeValueAsBytes(List.of(actor, sheet, input));
                return new Receipt(input.operationId(), HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)));
            } catch (IllegalArgumentException | JsonProcessingException invalid) {
                throw ApiException.badRequest("INVALID_AUTOSAVE", "저장 요청을 확인해 주세요.");
            } catch (NoSuchAlgorithmException impossible) {
                throw new IllegalStateException(impossible);
            }
        }

        boolean matches(String source) {
            var receipts = SheetLocalEdits.root(source).path("f").path(KEY);
            for (var entry : receipts) {
                if (!id.equalsIgnoreCase(entry.path("id").asText())) continue;
                if (digest.equals(entry.path("digest").asText())) return true;
                throw ApiException.conflict("AUTOSAVE_ID_REUSED", "이미 다른 저장에 사용한 요청입니다. 다시 조회해 주세요.");
            }
            return false;
        }

        String record(String source) {
            var root = SheetLocalEdits.root(source);
            var fields = SheetLocalEdits.fields(root);
            if (fields.has(KEY) && !fields.get(KEY).isArray())
                throw ApiException.conflict("SHEET_SOURCE_UNAVAILABLE", "콜링시트 저장 내역을 확인할 수 없습니다.");
            ArrayNode entries = fields.has(KEY) ? (ArrayNode) fields.get(KEY) : fields.putArray(KEY);
            while (entries.size() >= MAX_RECEIPTS) entries.remove(0);
            entries.addObject().put("id", id).put("digest", digest);
            return root.toString();
        }
    }
}
