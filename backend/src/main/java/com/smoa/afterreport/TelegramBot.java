package com.smoa.afterreport;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.regex.Pattern;

import org.springframework.stereotype.Component;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.smoa.common.ApiException;

@Component
class TelegramBot {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final Pattern TOKEN = Pattern.compile("[1-9][0-9]{4,15}:[a-zA-Z0-9_-]{30,100}");
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER).build();

    record Identity(String id, String username, String name, boolean groups) {}

    Identity identify(String token) {
        if (!TOKEN.matcher(token).matches()) throw invalidToken();
        JsonNode me = call(token, "getMe", JSON.createObjectNode());
        String username = me.path("username").asText();
        if (!me.path("is_bot").asBoolean() || !username.matches("[a-zA-Z0-9_]{3,64}")
                || !me.path("id").asText().equals(token.substring(0, token.indexOf(':')))) throw invalidToken();
        if (me.path("can_read_all_group_messages").asBoolean()) {
            throw issue("BotFather에서 Group Privacy를 켠 전용 봇을 사용해 주세요.");
        }
        return new Identity(me.path("id").asText(), username, me.path("first_name").asText(),
                me.path("can_join_groups").asBoolean());
    }

    void checkPolling(String token) {
        if (!call(token, "getWebhookInfo", JSON.createObjectNode()).path("url").asText().isEmpty()) {
            throw issue("다른 서비스와 연결된 봇입니다. SMOA 전용 봇을 등록해 주세요.");
        }
    }

    JsonNode updates(String token, long offset) {
        ObjectNode request = JSON.createObjectNode().put("timeout", 0).put("limit", 100);
        request.putArray("allowed_updates").add("message");
        if (offset > 0) request.put("offset", offset);
        return call(token, "getUpdates", request);
    }

    void checkGroup(String token, String group, String botId) {
        JsonNode member = call(token, "getChatMember", JSON.createObjectNode()
                .put("chat_id", Long.parseLong(group)).put("user_id", Long.parseLong(botId)));
        String role = member.path("status").asText();
        if ("administrator".equals(role)) throw issue("봇의 관리자 권한을 해제하고 일반 멤버로 사용해 주세요.");
        if (!"member".equals(role) && !("restricted".equals(role) && member.path("is_member").asBoolean()
                && member.path("can_send_messages").asBoolean())) {
            throw issue("그룹에서 봇의 참여 상태와 메시지 전송 권한을 확인해 주세요.");
        }
    }

    void send(String token, String chatId, String text) {
        ObjectNode request = JSON.createObjectNode().put("chat_id", Long.parseLong(chatId)).put("text", text);
        request.putObject("link_preview_options").put("is_disabled", true);
        var entities = request.putArray("entities");
        // Telegram and Java both count these offsets in UTF-16 code units.
        for (String question : AfterReportService.PARTICIPANT_CHECKS) {
            int start = text.indexOf("\n- " + question);
            if (start >= 0) entities.addObject().put("type", "bold").put("offset", start + 3).put("length", question.length());
        }
        call(token, "sendMessage", request);
    }

    JsonNode call(String token, String method, ObjectNode data) {
        if (!TOKEN.matcher(token).matches()) throw invalidToken();
        JsonNode response;
        try {
            var request = HttpRequest.newBuilder(URI.create("https://api.telegram.org/bot" + token + "/" + method))
                    .timeout(Duration.ofSeconds(12)).header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofByteArray(JSON.writeValueAsBytes(data))).build();
            response = JSON.readTree(client.send(request, HttpResponse.BodyHandlers.ofByteArray()).body());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw issue("텔레그램 요청이 중단됐습니다.");
        } catch (Exception ignored) {
            // Telegram URLs include the token. Never propagate request details, response bodies or causes.
            throw issue("텔레그램에 연결하지 못했습니다. 잠시 후 상태를 새로고침해 주세요.");
        }
        if (response != null && response.path("ok").asBoolean() && response.hasNonNull("result")) {
            return response.path("result");
        }
        throw switch (response == null ? 0 : response.path("error_code").asInt()) {
            case 401, 404 -> invalidToken();
            case 409 -> issue("다른 서비스가 이 봇을 사용하고 있습니다. 전용 봇을 확인해 주세요.");
            case 429 -> issue("텔레그램 요청이 많습니다. 잠시 후 다시 시도해 주세요.");
            case 400, 403 -> issue("대화방에서 봇의 참여 상태와 전송 권한을 확인해 주세요.");
            default -> issue("텔레그램 응답을 확인하지 못했습니다.");
        };
    }

    private static ApiException invalidToken() {
        return issue("BotFather에서 발급받은 전용 봇 토큰을 확인해 주세요.");
    }

    static ApiException issue(String message) {
        return ApiException.conflict("TELEGRAM_BOT", message);
    }
}
