package com.smoa.dailyevangelism;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.http.HttpStatus;

import com.smoa.common.ApiException;
import com.smoa.crypto.ContactCrypto.ContactCryptoException;
import com.smoa.crypto.ContactVault;

/** Opens a target contact only after its caller has checked the program and district scope. */
final class TargetContacts {
    private TargetContacts() {}

    static String aad(long id) { return "SMOA:v1:PERSON_MSTR:" + id + ":PHONE_ENC"; }

    static String open(ContactVault vault,long id,Map<String,Object> fields) {
        if (fields==null) return "";
        String encrypted=text(fields,"phoneEnc"),migrated=text(fields,"migKey");
        String legacy=text(fields,"legacyPhone"),application=text(fields,"applicationId"),intake=text(fields,"intakePhone");
        var accepted=new ArrayList<>(List.of(aad(id)));
        if (!migrated.isBlank()) accepted.add("SMOA:PERSON_MSTR:MIG:" + migrated);
        try {
            if (!encrypted.isBlank()) return vault.openForVerification(encrypted,accepted);
            if (!legacy.isBlank()) return legacy;
            if (!intake.isBlank() && !application.isBlank())
                return vault.openText(intake,"SMOA:v1:CALLING_SHEET:application:" + application + ":PHONE_ENC");
            return "";
        } catch (ContactCryptoException invalid) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE,"CONTACT_UNAVAILABLE","저장된 연락처를 열 수 없습니다.");
        }
    }

    private static String text(Map<String,Object> fields,String key) {return Objects.toString(fields.get(key),"");}
}
