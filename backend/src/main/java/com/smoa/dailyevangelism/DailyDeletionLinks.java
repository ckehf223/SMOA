package com.smoa.dailyevangelism;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import com.smoa.crypto.ContactVault;
import com.smoa.callingsheet.CallingSheetAad;
import com.smoa.common.ApiException;

/** A missing foreign link is resolved only when the complete decrypted contact also matches. */
final class DailyDeletionLinks {
    static List<Long> resolve(ContactVault vault,String library,Map<String,Object> person,List<Map<String,Object>> candidates) {
        if (person==null || candidates.isEmpty()) return List.of();
        String encrypted=text(person,"PHONE_ENC");
        if (encrypted.isBlank()) return List.of();
        try {
            var aads=new ArrayList<String>();aads.add("SMOA:v1:PERSON_MSTR:"+text(person,"PERSON_ID")+":PHONE_ENC");
            if (!text(person,"MIG_SOURCE_KEY").isBlank()) aads.add("SMOA:PERSON_MSTR:MIG:"+text(person,"MIG_SOURCE_KEY"));
            String phone=digits(vault.openForVerification(encrypted,aads));
            var ids=new ArrayList<Long>();
            for(var sheet:candidates) {
                if (text(sheet,"PERSON_ID").isBlank() && text(sheet,"APPLICATION_ID").isBlank()
                        && !text(sheet,"PHONE_ENC").isBlank()) {
                    long id=Long.parseLong(text(sheet,"SHEET_ID"));
                    String contact=digits(vault.openText(text(sheet,"PHONE_ENC"),CallingSheetAad.phone(library,id)));
                    if (phone.equals(contact)) ids.add(id);
                }
            }
            return List.copyOf(ids);
        } catch(com.smoa.crypto.ContactCrypto.ContactCryptoException ex) {
            throw new ApiException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE,"DELETE_CONTACT_UNAVAILABLE","미연결 콜링시트의 동일인 확인을 완료하지 못했습니다.");
        }
    }
    private static String text(Map<String,Object> row,String field) {return Objects.toString(row.get(field),"");}
    private static String digits(String phone) {String d=ContactVault.digitsOf(phone);return d.startsWith("82")?"0"+d.substring(2):d;}
}
