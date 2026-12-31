package com.smoa.dailyevangelism;

import com.smoa.permission.DistrictKey;

public final class DailyScopeKey {
    private DailyScopeKey() {}
    public static String districtDigest(DistrictKey scope) {
        String identity = scope.regionCode().length() + ":" + scope.regionCode() + scope.districtCode();
        return org.apache.commons.codec.digest.DigestUtils.sha256Hex(identity);
    }
}
