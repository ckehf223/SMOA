package com.smoa.afterreport;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.smoa.common.ApiException;

/** Secrets pass through anonymous pipes only. Never expose library diagnostics or raw responses. */
@Component
class TelegramBridge {
    private static final ObjectMapper JSON = new ObjectMapper();
    private final String python;
    private final String dependencies;

    TelegramBridge(@Value("${smoa.telegram.python:/usr/bin/python3}") String python,
            @Value("${smoa.telegram.dependencies:/opt/smoa/telegram-1.45.0.zip}") String dependencies) {
        this.python = python;
        this.dependencies = dependencies;
    }

    Conversation start(String action, ObjectNode request) {
        try {
            String script = new ClassPathResource("telegram/bridge.py").getContentAsString(StandardCharsets.UTF_8);
            var builder = new ProcessBuilder(python, "-I", "-B", "-u", "-c", script, dependencies);
            builder.environment().clear();
            builder.environment().put("LANG", "C.UTF-8");
            builder.redirectError(ProcessBuilder.Redirect.DISCARD);
            var process = builder.start();
            int seconds = action.equals("link") ? 190 : 50;
            process.onExit().orTimeout(seconds, TimeUnit.SECONDS).exceptionally(error -> process.destroyForcibly());
            var pipe = new Conversation(process);
            pipe.write(request.deepCopy().put("action", action));
            return pipe;
        } catch (IOException error) {
            throw failure("unavailable");
        }
    }

    ObjectNode run(String action, ObjectNode request) {
        try (var pipe = start(action, request)) {
            return pipe.next();
        }
    }

    static final class Conversation implements AutoCloseable {
        private final Process process;
        private final java.io.BufferedReader reader;

        Conversation(Process process) {
            this.process = process;
            reader = process.inputReader(StandardCharsets.UTF_8);
        }

        void write(ObjectNode data) {
            try {
                var out = process.getOutputStream();
                out.write(JSON.writeValueAsBytes(data));
                out.write('\n');
                out.flush();
            } catch (IOException e) {
                close();
                throw failure("unavailable");
            }
        }

        ObjectNode next() {
            try {
                String line = reader.readLine();
                if (line != null && JSON.readTree(line) instanceof ObjectNode result) {
                    if (result.has("error")) throw failure(result.path("error").asText());
                    if (result.path("ok").asBoolean() || result.has("stage")) return result;
                }
            } catch (IOException ignored) {
                // Never propagate exceptions which may include a session or password.
            }
            throw failure("unavailable");
        }

        @Override public void close() {
            if (process.isAlive()) {
                process.onExit().orTimeout(2, TimeUnit.SECONDS).exceptionally(error -> process.destroyForcibly());
            }
            try { process.getOutputStream().close(); } catch (IOException ignored) {}
        }

        void cancel() { process.destroyForcibly(); }
    }

    static ApiException failure(String code) {
        String message = switch (code) {
            case "password" -> "2단계 인증 비밀번호가 맞지 않습니다. 다시 연결해 주세요.";
            case "api" -> "텔레그램 API ID와 API Hash를 확인해 주세요.";
            case "expired" -> "QR 코드가 만료되었습니다. 다시 연결해 주세요.";
            case "session" -> "텔레그램에서 연결이 해제되었습니다. 다시 연동해 주세요.";
            case "chat" -> "연동 계정에서 대화방을 찾지 못했습니다. 목록을 갱신해 주세요.";
            case "denied" -> "이 대화방에 메시지를 보낼 권한을 확인해 주세요.";
            case "wait" -> "텔레그램 요청이 많습니다. 잠시 후 다시 시도해 주세요.";
            case "logout" -> "텔레그램 기기 목록에서 SMOA 세션을 종료해 주세요.";
            default -> "텔레그램과 통신할 수 없습니다. 연결 상태와 서버 설정을 확인해 주세요.";
        };
        return ApiException.conflict("TELEGRAM_ERROR", message);
    }
}
