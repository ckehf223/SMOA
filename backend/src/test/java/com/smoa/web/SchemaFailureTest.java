package com.smoa.web;

import static org.assertj.core.api.Assertions.assertThat;
import java.sql.SQLException;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.BadSqlGrammarException;

class SchemaFailureTest {
    @Test
    void 테이블이나_컬럼이_없으면_빈_통계가_아닌_503이고_SQL은_노출하지_않는다() {
        var handler = new GlobalExceptionHandler();
        for (int error : new int[]{1146, 1054}) {
            var response = handler.handleDataAccess(new BadSqlGrammarException("query", "private SQL",
                    new SQLException("private database details", "42S02", error)));
            assertThat(response.getStatusCode().value()).isEqualTo(503);
            assertThat(response.getBody().code()).isEqualTo("DATA_SCHEMA_NOT_READY");
            assertThat(response.getBody().message()).doesNotContain("private", "SQL", "SELECT");
        }
        var other = handler.handleDataAccess(new BadSqlGrammarException("query", "private SQL",
                new SQLException("syntax", "42000", 1064)));
        assertThat(other.getStatusCode().value()).isEqualTo(500);
        assertThat(other.getBody().code()).isEqualTo("DATA_ACCESS_FAILED");
    }
}
