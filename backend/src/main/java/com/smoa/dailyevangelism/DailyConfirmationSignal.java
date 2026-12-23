package com.smoa.dailyevangelism;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;

import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

/** Wake the local read-only observer. The packet contains no report or recipient data. */
@Component
@Profile("prod")
final class DailyConfirmationSignal {
    record Changed() {}
    private static final byte[] WAKE = "smoa.daily.v1".getBytes(StandardCharsets.US_ASCII);
    private final InetSocketAddress observer;

    DailyConfirmationSignal() { this(8789); }
    DailyConfirmationSignal(int port) { observer = new InetSocketAddress("127.0.0.1", port); }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    void wake(Changed event) {
        // No network round trip or delivery dependency in the confirmation transaction.
        try (var socket = new DatagramSocket()) {
            socket.send(new DatagramPacket(WAKE, WAKE.length, observer));
        } catch (IOException | RuntimeException failure) {
            LoggerFactory.getLogger(DailyConfirmationSignal.class)
                    .warn("일보 확정 상태 변경 신호를 보내지 못했습니다. 다음 대조 시 다시 확인합니다.");
        }
    }
}
