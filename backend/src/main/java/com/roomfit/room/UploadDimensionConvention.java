package com.roomfit.room;

import java.util.regex.Pattern;

/**
 * 업로드 JSON의 가구 width/depth 의미를 버전별로 구분한다.
 *
 * <ul>
 *   <li>v2(현재): 회전하지 않은 가구 자체의 크기. 방에서 차지하는 영역은 rotation을 적용해 계산한다.</li>
 *   <li>v1(schemaVersion 없음): 구버전 iOS 앱이 90°/270° 부근 가구의 width/depth를 이미 바꿔 보낸다.
 *       그대로 저장하면 서버와 웹이 rotation을 한 번 더 적용해 크기가 두 번 바뀐다.</li>
 * </ul>
 *
 * 구버전 웹도 schemaVersion 없이 업로드하지만 처음부터 가구 자체 크기를 보냈다. 앱 스캔 가구의 id는
 * Swift {@code UUID().uuidString} 형식(대문자)이고 웹이 만드는 id는 그렇지 않으므로 id로 둘을 구분한다.
 */
final class UploadDimensionConvention {

    static final int ROOM_ALIGNED = 1;
    static final int OWN_SIZE = 2;

    private static final Pattern IOS_SCAN_ID =
            Pattern.compile("[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}");

    private UploadDimensionConvention() {
    }

    static int versionOf(Integer schemaVersion) {
        return schemaVersion == null ? ROOM_ALIGNED : schemaVersion;
    }

    static boolean isSupported(Integer schemaVersion) {
        int version = versionOf(schemaVersion);
        return version == ROOM_ALIGNED || version == OWN_SIZE;
    }

    /** width/depth를 서로 바꿔야 가구 자체의 크기가 되는지 여부. rotation은 스냅하기 전의 원본 각도다. */
    static boolean needsSwap(Integer schemaVersion, String furnitureId, double rotation) {
        return versionOf(schemaVersion) == ROOM_ALIGNED
                && furnitureId != null && IOS_SCAN_ID.matcher(furnitureId).matches()
                && isSideways(rotation);
    }

    // 구버전 앱이 크기를 바꾸던 조건(RoomScanController.worldAlignedFootprint)과 정확히 같아야 한다.
    private static boolean isSideways(double rotation) {
        double normalized = ((rotation % 180) + 180) % 180;
        return normalized > 45 && normalized < 135;
    }
}
