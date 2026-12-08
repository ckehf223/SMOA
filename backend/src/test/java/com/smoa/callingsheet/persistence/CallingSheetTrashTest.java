package com.smoa.callingsheet.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import java.util.List;
import org.junit.jupiter.api.Test;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.smoa.audit.AuditStamp;
import com.smoa.common.ApiException;

class CallingSheetTrashTest {
    private final ObjectMapper json=new ObjectMapper();
    @Test void deleteRestorePreservesEveryOriginalFieldAndSealedValueAndAppendsHistory() throws Exception {
        String original="{\"v\":1,\"extra\":{\"keep\":true},\"f\":{\"notes\":\"sealed-fixture\",\"_notionImport\":{\"source\":\"sealed-source\"}}}";
        var deleted=json.readTree(CallingSheetTrash.mark(original,true,AuditStamp.system()));
        assertThat(deleted.at("/f/_dailyDeletion/status").asText()).isEqualTo("TRASHED");
        var restored=(ObjectNode)json.readTree(CallingSheetTrash.mark(deleted.toString(),false,AuditStamp.system()));
        assertThat(restored.at("/f/_dailyDeletion/status").asText()).isEqualTo("RESTORED");
        assertThat(restored.at("/f/_dailyDeletion/history").size()).isEqualTo(2);
        assertThat(restored.at("/f/_dailyDeletion/history/0/action").asText()).isEqualTo("DELETE");
        assertThat(restored.at("/f/_dailyDeletion/history/1/action").asText()).isEqualTo("RESTORE");
        ((ObjectNode)restored.get("f")).remove("_dailyDeletion");
        assertThat(restored).isEqualTo(json.readTree(original));
    }
    @Test void emptySourceCanBeTrashedWithoutCreatingBusinessRows() throws Exception {
        var marker=json.readTree(CallingSheetTrash.mark(null,true,AuditStamp.system())).at("/f/_dailyDeletion");
        assertThat(marker.path("source").asText()).isEqualTo("CALLING_SHEET");
        assertThat(marker.path("history").size()).isEqualTo(1);
    }
    @Test void malformedSourceIsRejectedInsteadOfOverwritingOriginalData() {
        for(String original:List.of("not-json","[]","{\"f\":[]}","{\"f\":{\"_dailyDeletion\":[]}}",
                "{\"f\":{\"_dailyDeletion\":{\"history\":{}}}}"))
            assertThatThrownBy(()->CallingSheetTrash.mark(original,true,AuditStamp.system()))
                    .isInstanceOf(ApiException.class).extracting("code").isEqualTo("SHEET_SOURCE_UNAVAILABLE");
    }
    @Test void permanentDailyDeletionCannotBeRestoredOrTrashedAgain() {
        for(boolean state:List.of(true,false))
            assertThatThrownBy(()->CallingSheetTrash.mark("{\"f\":{\"_dailyDeletion\":{\"status\":\"APPROVED\"}}}",state,AuditStamp.system()))
                    .isInstanceOf(ApiException.class);
    }
}
