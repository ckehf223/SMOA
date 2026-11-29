package com.smoa.config;

import java.util.regex.Pattern;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/**
 * Internal compatibility key for existing SYSCFG records and legacy persistence and encryption AAD.
 * Configured once for the database connection and never read from a user request.
 */
@Component
@Profile({"local", "prod"})
public class LibraryContext {

    private static final Pattern FORMAT = Pattern.compile("[\\p{L}\\p{N}_.:@-]{1,60}");

    private final String id;

    public LibraryContext(SmoaProperties properties) {
        String value = properties.storage().libraryId() == null ? "" : properties.storage().libraryId().strip();
        if (!value.isEmpty() && !FORMAT.matcher(value).matches()) {
            throw new IllegalStateException("SMOA_LIBRARY_ID 형식이 올바르지 않습니다(문자·숫자·._:@- 1~60자).");
        }
        this.id = value.isEmpty() ? "SYSTEM" : value;
    }

    public String id() {
        return id;
    }
}
