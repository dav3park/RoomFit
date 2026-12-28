package com.roomfit.room;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

class UploadDimensionConventionTest {

    private static final String SCAN_ID = "3F2504E0-4F89-41D3-9A0C-0305E82C3301";

    @ParameterizedTest
    @ValueSource(doubles = {46, 89.4, 90, 134, 226, 270, 314, -90})
    void legacyScanTurnedSideways_needsSwap(double rotation) {
        assertThat(UploadDimensionConvention.needsSwap(null, SCAN_ID, rotation)).isTrue();
        assertThat(UploadDimensionConvention.needsSwap(1, SCAN_ID, rotation)).isTrue();
    }

    @ParameterizedTest
    @ValueSource(doubles = {0, 44, 45, 135, 180, 225, 315, 359.9})
    void legacyScanFacingFrontOrBack_keepsDimensions(double rotation) {
        assertThat(UploadDimensionConvention.needsSwap(null, SCAN_ID, rotation)).isFalse();
    }

    @Test
    void currentVersion_neverSwaps() {
        assertThat(UploadDimensionConvention.needsSwap(2, SCAN_ID, 90)).isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {"bed-1", "demo-desk-compact-01-3f2504e0-4f89-41d3-9a0c-0305e82c3301",
            "3f2504e0-4f89-41d3-9a0c-0305e82c3301"})
    void unversionedWebFurniture_keepsDimensions(String id) {
        assertThat(UploadDimensionConvention.needsSwap(null, id, 90)).isFalse();
    }

    @Test
    void onlyKnownVersionsAreSupported() {
        assertThat(UploadDimensionConvention.isSupported(null)).isTrue();
        assertThat(UploadDimensionConvention.isSupported(1)).isTrue();
        assertThat(UploadDimensionConvention.isSupported(2)).isTrue();
        assertThat(UploadDimensionConvention.isSupported(0)).isFalse();
        assertThat(UploadDimensionConvention.isSupported(3)).isFalse();
    }
}
