package com.smoa.intake;

/** Server-owned brand/form identity. Existing encrypted applications without this field use the legacy source. */
public record ApplicationSource(String brandCode, String brandName, String formCode, int formVersion) {
    public static final ApplicationSource YEOBAEK = new ApplicationSource("YEOBAEK", "여백", "EXPERIENCE", 1);
}
