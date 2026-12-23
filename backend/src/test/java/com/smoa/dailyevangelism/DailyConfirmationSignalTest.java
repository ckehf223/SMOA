package com.smoa.dailyevangelism;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetSocketAddress;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.transaction.event.TransactionalEventListenerFactory;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionSynchronizationUtils;

import com.smoa.audit.AuditStamp;
import com.smoa.config.LibraryContext;
import com.smoa.permission.DistrictKey;

class DailyConfirmationSignalTest {
    @Test
    void onlyCommittedConfirmationChangesWakeTheLocalObserver() throws Exception {
        try (var receiver = new DatagramSocket(new InetSocketAddress("127.0.0.1", 0));
             var context = new AnnotationConfigApplicationContext()) {
            context.getEnvironment().setActiveProfiles("prod");
            context.register(TransactionalEventListenerFactory.class);
            context.registerBean(DailyConfirmationSignal.class, () -> new DailyConfirmationSignal(receiver.getLocalPort()));
            context.refresh();
            var mapper = mock(DailyEvangelismMapper.class);
            var library = mock(LibraryContext.class);
            when(library.id()).thenReturn("fixture");
            when(mapper.insertConfirmation(anyMap())).thenReturn(1);
            when(mapper.deleteDraft(anyMap())).thenReturn(0, 1);
            var repo = new MyBatisDailyEvangelismRepository(mapper,library,null,null,null,null,context);
            var district = new DistrictKey("L3", "G1");
            var day = LocalDate.of(2026,12,24);
            var snapshot = new DailyEvangelismData.Snapshot(List.of(),List.of(),List.of(),List.of(),Map.of());
            Runnable confirm = () -> repo.confirm(district,day,snapshot,AuditStamp.system());
            Runnable cancel = () -> repo.cancelConfirmation(district,day,AuditStamp.system());
            var packet = new DatagramPacket(new byte[128],128);
            receiver.setSoTimeout(100);
            confirm.run(); // no transaction
            transaction(confirm,false);
            transaction(cancel,true); // nothing to cancel
            assertThatThrownBy(() -> receiver.receive(packet)).isInstanceOf(SocketTimeoutException.class);
            for (Runnable action : List.of(confirm,cancel)) {
                transaction(action,true);
                receiver.setSoTimeout(1500);
                receiver.receive(packet);
                assertThat(packet.getAddress().isLoopbackAddress()).isTrue();
                assertThat(new String(packet.getData(),0,packet.getLength(),StandardCharsets.US_ASCII)).isEqualTo("smoa.daily.v1");
            }
        }
    }

    private static void transaction(Runnable action, boolean commit) {
        TransactionSynchronizationManager.initSynchronization();
        TransactionSynchronizationManager.setActualTransactionActive(true);
        try {
            action.run();
            TransactionSynchronizationUtils.triggerAfterCompletion(commit
                    ? TransactionSynchronization.STATUS_COMMITTED : TransactionSynchronization.STATUS_ROLLED_BACK);
        } finally {
            TransactionSynchronizationManager.clear();
        }
    }
}
