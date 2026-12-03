package com.smoa.reference;

import java.text.Normalizer;
import java.util.List;
import java.util.Locale;
import java.util.function.Function;

/** Exact roster names win. An omitted Latin suffix is accepted only when the caller can identify one candidate. */
public final class MemberNames {
    private MemberNames() {}
    public static String key(String value) {
        return Normalizer.normalize(value == null ? "" : value,Normalizer.Form.NFKC)
                .replaceAll("[\\s\\p{Z}]+", "").toLowerCase(Locale.ROOT);
    }
    public static <T> List<T> matching(List<T> candidates,String input,Function<T,String> name) {
        String requested=key(input);
        if(requested.isEmpty()) return List.of();
        var exact=candidates.stream().filter(row->key(name.apply(row)).equals(requested)).toList();
        if(!exact.isEmpty() || !requested.matches("[가-힣]+")) return exact;
        return candidates.stream().filter(row->key(name.apply(row)).matches("[가-힣]+[a-z]+"))
                .filter(row->key(name.apply(row)).replaceFirst("[a-z]+$", "").equals(requested)).toList();
    }
}
