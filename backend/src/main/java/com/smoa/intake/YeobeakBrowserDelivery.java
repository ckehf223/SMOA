package com.smoa.intake;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/** A short-lived credential for exactly one request body; the shared integration key stays on servers. */
final class YeobeakBrowserDelivery {
    static final String PREFIX="Yeobeak ";
    static final List<String> ORIGINS=List.of("https://yeo-baek.co.kr","https://www.yeo-baek.co.kr","https://yeobeak.pages.dev");

    static boolean candidate(String header,String origin) {
        return origin!=null && ORIGINS.contains(origin) && header!=null && header.matches("Yeobeak [0-9]{10}\\.[A-Za-z0-9_-]{43}");
    }

    static boolean verify(String header,String origin,byte[] body,String key,Instant now) {
        if(key.isBlank() || !candidate(header,origin))return false;
        try {
            String[] parts=header.substring(PREFIX.length()).split("\\.");
            long expires=Long.parseLong(parts[0]),seconds=now.getEpochSecond();
            if(expires<seconds || expires>seconds+180)return false;
            String digest=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(body));
            String text="SMOA-YEOBAEK-BROWSER-v1\n"+origin+"\n"+parts[0]+"\n"+digest;
            Mac mac=Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8),"HmacSHA256"));
            return MessageDigest.isEqual(mac.doFinal(text.getBytes(StandardCharsets.UTF_8)),Base64.getUrlDecoder().decode(parts[1]));
        } catch(java.security.GeneralSecurityException | IllegalArgumentException invalid) {
            return false;
        }
    }
    private YeobeakBrowserDelivery() {}
}
