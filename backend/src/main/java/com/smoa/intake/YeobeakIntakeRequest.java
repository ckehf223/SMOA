package com.smoa.intake;

import java.time.Instant;
import java.util.List;

record YeobeakIntakeRequest(String applicationId, Instant submittedAt, Consent privacyConsent, Answers answers) {
    record Consent(String version, Instant agreedAt) {
    }

    record Answers(String directing, Plans plans, String name, String gender, String phone, String birthDate,
            String residence, String location, String occupation, String field, String availability,
            String referral, String notes) {
        @Override
        public String toString() {
            return "YeobeakAnswers[redacted]";
        }
    }

    record Plans(List<String> selected, String other) {
        @Override
        public String toString() {
            return "YeobeakPlans[redacted]";
        }
    }
}
