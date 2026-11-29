package com.smoa.bootstrap;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** Confirms that the configured database is reachable during startup. */
@Component
@Profile({"local", "prod"})
@Order(Ordered.HIGHEST_PRECEDENCE)
public class DatabaseVerifier implements ApplicationRunner {
    private final JdbcTemplate jdbc;

    public DatabaseVerifier(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void run(ApplicationArguments args) {
        jdbc.queryForObject("SELECT 1", Integer.class);
    }
}
