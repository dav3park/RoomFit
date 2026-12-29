package com.roomfit.room;

import com.roomfit.common.CustomException;
import com.roomfit.common.ErrorCode;
import com.roomfit.placement.ValidationIssue;
import com.roomfit.placement.ValidationService;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * RoomPlan 업로드 검사. 업로드는 "지금 방에 가구가 어떻게 놓여 있는지"의 기록이라 스캔한 가구를 옮기거나
 * 돌리거나 빼지 않는다. 겹치거나 방을 벗어난 가구는 경고로만 남기고, 고칠지는 사용자가 편집에서 정한다.
 */
@Component
public class RoomPlanImportValidator {

    private final ValidationService validationService;

    public RoomPlanImportValidator(ValidationService validationService) {
        this.validationService = validationService;
    }

    public void validateAndFlag(Room room) {
        validateWallGeometry(room);
        List<RoomImportWarning> warnings = new ArrayList<>();
        addWallWarnings(room, warnings);
        addFurnitureWarnings(room, warnings);
        room.setImportMetadata(warnings.isEmpty() ? RoomImportStatus.ACCEPTED : RoomImportStatus.ACCEPTED_WITH_WARNINGS,
                warnings);
    }

    /** 문·창 앞 여유나 동선은 배치 권장 규칙이라 보지 않는다. 가구마다 종류별로 한 번만 남긴다. */
    private void addFurnitureWarnings(Room room, List<RoomImportWarning> warnings) {
        Set<String> overlapping = new HashSet<>();
        Set<String> outside = new HashSet<>();
        for (ValidationIssue issue : validationService.validate(room, room.getFurniture()).getIssues()) {
            if (issue.type() == ValidationIssue.Type.BODY_COLLISION) {
                overlapping.add(issue.furnitureId());
                overlapping.add(issue.otherFurnitureId());
            } else if (issue.type() == ValidationIssue.Type.OUT_OF_BOUNDS) {
                outside.add(issue.furnitureId());
            }
        }
        // 붙박이 설비는 사용자가 옮길 수 없으므로 알리지 않는다.
        for (Furniture item : Fixtures.withoutFixtures(room.getFurniture())) {
            if (overlapping.contains(item.getId())) {
                warnings.add(warning("FURNITURE_OVERLAP", item, "다른 가구와 겹칩니다. 스캔한 위치를 그대로 두었습니다."));
            }
            if (outside.contains(item.getId())) {
                warnings.add(warning("FURNITURE_OUT_OF_BOUNDS", item, "방 범위를 벗어났습니다. 스캔한 위치를 그대로 두었습니다."));
            }
        }
    }

    private void addWallWarnings(Room room, List<RoomImportWarning> warnings) {
        // room.width/depth is only a meaningful "canonical boundary" to compare
        // wall endpoints against when the room's own walls actually form a
        // simple 4-sided axis-aligned rectangle — for a non-rectangular
        // (e.g. L-shaped) room, wall endpoints legitimately fall well inside
        // that bounding box, and flagging that as a normalization warning
        // would be noise, not signal.
        boolean isAxisAlignedRectangleRoom = isAxisAlignedRectangleRoom(room);
        for (Wall wall : room.getWalls()) {
            if (wall.getThickness() == 0) {
                warnings.add(warning("ZERO_WALL_THICKNESS_ACCEPTED", wall.getId(), null,
                        "RoomPlan이 보고한 wall thickness=0 값을 원본 그대로 유지했습니다.", null, null, null, null, null));
            }
            if (!isAxisAlignedRectangleRoom) {
                continue;
            }
            boolean dimensionDifference = nearButDifferent(wall.getStart().getX(), room.getWidth())
                    || nearButDifferent(wall.getEnd().getX(), room.getWidth())
                    || nearButDifferent(wall.getStart().getZ(), room.getDepth())
                    || nearButDifferent(wall.getEnd().getZ(), room.getDepth());
            if (dimensionDifference) {
                warnings.add(warning("ROOM_WALL_DIMENSION_NORMALIZED", wall.getId(), null,
                        "Room width/depth를 canonical boundary로 사용하고 scan wall endpoint는 원본으로 보존했습니다.",
                        null, null, null, null, null));
            }
        }
    }

    private boolean isAxisAlignedRectangleRoom(Room room) {
        List<Wall> walls = room.getWalls();
        if (walls == null || walls.isEmpty()) {
            // Nothing to compare wall endpoints against anyway — the warning
            // loop above never fires in this case regardless of this result.
            return true;
        }
        if (walls.size() != 4) {
            return false;
        }
        double tolerance = 0.01;
        for (Wall wall : walls) {
            if (wall.getStart() == null || wall.getEnd() == null) {
                return false;
            }
            double dx = Math.abs(wall.getEnd().getX() - wall.getStart().getX());
            double dz = Math.abs(wall.getEnd().getZ() - wall.getStart().getZ());
            if (dx > tolerance && dz > tolerance) {
                return false;
            }
        }
        return true;
    }

    private void validateWallGeometry(Room room) {
        Set<String> ids = new HashSet<>();
        for (Wall wall : room.getWalls()) {
            if (!finite(wall.getStart().getX()) || !finite(wall.getStart().getZ()) || !finite(wall.getEnd().getX())
                    || !finite(wall.getEnd().getZ()) || !finite(wall.getHeight()) || !finite(wall.getThickness())
                    || wall.getHeight() < 0 || wall.getThickness() < 0 || !ids.add(wall.getId())) {
                throw new CustomException(ErrorCode.INVALID_REQUEST_BODY);
            }
        }
    }

    private boolean nearButDifferent(double value, double boundary) {
        return Math.abs(value - boundary) > FurnitureBoundary.EPSILON
                && Math.abs(value - boundary) <= 0.05;
    }

    private boolean finite(double value) { return Double.isFinite(value); }
    private RoomImportWarning warning(String code, String entityId, String furnitureType, String message,
                                      Double movement, Position original, Position normalized,
                                      Double originalRotation, Double normalizedRotation) {
        return new RoomImportWarning(code, entityId, furnitureType, message, movement, original, normalized,
                originalRotation, normalizedRotation);
    }
    /** normalized 값은 비워 둔다. 예전 업로드의 FURNITURE_REPOSITIONED 계열 경고만 옮긴 뒤 위치를 갖는다. */
    private RoomImportWarning warning(String code, Furniture item, String message) {
        return warning(code, item.getId(), item.getType(), message, null, item.getPosition(), null,
                item.getRotation(), null);
    }
}
