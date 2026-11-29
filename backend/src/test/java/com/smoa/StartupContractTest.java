package com.smoa;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;

import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;

import com.smoa.bootstrap.StorageProfileGuard.StorageProfileException;
import com.smoa.config.LibraryContext;

/**
 * 저장소 프로파일과 DB 연결 확인의 기동 계약을 검증한다. DB 성공 경로는 JDBC 대역,
 * 연결 실패 경로는 Gradle이 지정한 예약 도메인(db.invalid)을 사용한다.
 */
class StartupContractTest {

    private static ConfigurableApplicationContext run(String... args) {
        return run(null, args);
    }

    private static ConfigurableApplicationContext run(JdbcTemplate jdbc, String... args) {
        SpringApplication application = new SpringApplication(SmoaApplication.class);
        application.setWebApplicationType(WebApplicationType.SERVLET);
        if (jdbc != null) {
            application.addInitializers((GenericApplicationContext context) ->
                    context.registerBean(JdbcTemplate.class, () -> jdbc));
        }
        String[] all = Stream.concat(Stream.of("--spring.main.banner-mode=off", "--server.port=0"), Stream.of(args)).toArray(String[]::new);
        return application.run(all);
    }

    private static Throwable rootCause(Throwable t) {
        while (t.getCause() != null) {
            t = t.getCause();
        }
        return t;
    }

    @Test
    void 프로파일을_지정하지_않으면_기동_실패한다() {
        assertThatThrownBy(() -> run()).isInstanceOf(StorageProfileException.class)
                .hasMessageContaining("프로파일").hasMessageContaining("메모리 모드로 자동 전환하지 않습니다");
    }

    @Test
    void 저장소와_무관한_프로파일만_지정해도_실패한다() {
        assertThatThrownBy(() -> run("--spring.profiles.active=test-fixture")).isInstanceOf(StorageProfileException.class);
    }

    @Test
    void 저장소_프로파일을_둘_이상_지정하면_실패한다() {
        assertThatThrownBy(() -> run("--spring.profiles.active=local-memory,local")).isInstanceOf(StorageProfileException.class);
        assertThatThrownBy(() -> run("--spring.profiles.active=local,prod")).isInstanceOf(StorageProfileException.class);
    }

    @Test
    void local_프로파일은_호환_키_없이_DB_연결만_확인하고_기동한다() {
        assertStartsWithDefaultStorageKey("local");
    }

    @Test
    void prod_프로파일도_호환_키_없이_DB_연결만_확인하고_기동한다() {
        assertStartsWithDefaultStorageKey("prod");
    }

    private static void assertStartsWithDefaultStorageKey(String profile) {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        try (var context = run(jdbc, "--spring.profiles.active=" + profile, "--smoa.otp.required=false",
                "--smoa.storage.library-id=")) {
            assertThat(context.getBean(LibraryContext.class).id()).isEqualTo("SYSTEM");
            assertThat(context.getBeanNamesForType(com.smoa.account.memory.MemoryAccountRepository.class)).isEmpty();
            assertThat(context.getBeanNamesForType(com.smoa.account.persistence.MyBatisAccountRepository.class)).hasSize(1);
        }
        verify(jdbc).afterPropertiesSet();
        verify(jdbc).queryForObject("SELECT 1", Integer.class);
        verifyNoMoreInteractions(jdbc);
    }

    @Test
    void local_프로파일은_호환_키_형식이_잘못되면_실패한다() {
        assertThatThrownBy(() -> run("--spring.profiles.active=local", "--smoa.storage.library-id=bad id;drop"))
                .satisfies(e -> assertThat(rootCause(e).getMessage()).contains("SMOA_LIBRARY_ID", "형식"));
    }

    @Test
    void local_프로파일에서_DB_연결이_실패하면_기동이_중단된다() {
        // 해석되지 않는 예약 도메인(db.invalid)·짧은 풀 타임아웃: 실제 DB 에는 연결하지 않는다. 빈 연결·Mapper 계약 검사가 먼저 통과해야
        // 실패 원인이 빈이나 Mapper 누락이 아님을 확인한다.
        assertThatThrownBy(() -> run("--spring.profiles.active=local",
                "--spring.datasource.hikari.connection-timeout=250", "--spring.datasource.hikari.initialization-fail-timeout=-1"))
                .satisfies(e -> {
                    String chain = chainMessages(e);
                    assertThat(chain).doesNotContain("Mapper 계약이 완성되지 않아").doesNotContain("SMOA_LIBRARY_ID")
                            .doesNotContain("NoSuchBeanDefinition").doesNotContain("UnsatisfiedDependency")
                            .as(chain).containsAnyOf("SQLException", "UnknownHost", "Connection", "connect", "Communications");
                });
    }

    private static String chainMessages(Throwable t) {
        StringBuilder sb = new StringBuilder();
        for (Throwable c = t; c != null; c = c.getCause()) {
            sb.append(c.getClass().getSimpleName()).append(':').append(c.getMessage()).append('\n');
            if (c.getCause() == c) {
                break;
            }
        }
        return sb.toString();
    }

    @Test
    void local_memory_프로파일은_DataSource_없이_기동하고_메모리_저장소를_쓴다() {
        try (ConfigurableApplicationContext context = run("--spring.profiles.active=local-memory")) {
            assertThat(context.getBeanNamesForType(javax.sql.DataSource.class)).isEmpty();
            assertThat(context.getBeanNamesForType(com.smoa.account.memory.MemoryAccountRepository.class)).hasSize(1);
            assertThat(context.getBeanNamesForType(com.smoa.account.persistence.MyBatisAccountRepository.class)).isEmpty();
        }
    }
}
