package com.smoa.account;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Pattern;

import com.smoa.common.ApiException;

/** 비밀번호·로그인 ID 규칙. 오류 메시지에는 규칙만 적고 입력값은 넣지 않는다. */
public final class PasswordPolicy {

    public static final Pattern USERNAME = Pattern.compile("[A-Za-z0-9._-]{3,32}");
    public static final int MIN_LENGTH = 8;
    public static final int MAX_LENGTH = 64;
    private static final int MAX_BCRYPT_BYTES = 72;
    private static final Pattern ENGLISH_LETTER = Pattern.compile("[A-Za-z]");
    private static final Pattern DIGIT = Pattern.compile("[0-9]");
    private static final Pattern SPECIAL = Pattern.compile("[\\p{P}\\p{S}]");

    private PasswordPolicy() {
    }

    public static void validateUsername(String username) {
        if (username == null || !USERNAME.matcher(username).matches()) {
            throw ApiException.badRequest("INVALID_USERNAME", "로그인 ID 는 영문·숫자·._- 3~32자여야 합니다.");
        }
    }

    public static void validatePassword(String username, String password) {
        if (password == null || password.length() > MAX_LENGTH
                || password.codePointCount(0, password.length()) < MIN_LENGTH) {
            throw weak("비밀번호는 " + MIN_LENGTH + "~" + MAX_LENGTH + "자여야 합니다.");
        }
        if (password.getBytes(StandardCharsets.UTF_8).length > MAX_BCRYPT_BYTES) {
            throw weak("비밀번호는 UTF-8 기준 " + MAX_BCRYPT_BYTES + "바이트 이하여야 합니다.");
        }
        if (username != null && password.toLowerCase(Locale.ROOT).contains(username.toLowerCase(Locale.ROOT))) {
            throw weak("비밀번호에 로그인 ID 를 포함할 수 없습니다.");
        }
        if (!ENGLISH_LETTER.matcher(password).find() || !DIGIT.matcher(password).find()
                || !SPECIAL.matcher(password).find()) {
            throw weak("비밀번호에 영문, 숫자, 특수문자를 각각 하나 이상 넣어 주세요.");
        }
    }

    private static ApiException weak(String message) {
        return ApiException.badRequest("WEAK_PASSWORD", message);
    }
}
