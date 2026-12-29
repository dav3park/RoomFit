package com.roomfit.room;

import java.util.List;
import java.util.Optional;

/**
 * 문/창문이 방의 어디에 있는지를 코너 원점(0..width, 0..depth) 좌표로 푼 결과.
 * 서버에서 문/창문 위치가 필요하면 {@link Opening#getOffset()}을 직접 계산하지 말고
 * 반드시 이 클래스를 쓴다 — 앱(RoomScanController)과 웹(api/rooms.ts)의 해석과
 * 같아야 화면에 보이는 문과 서버가 검사하는 문이 같은 자리에 있게 된다.
 *
 * <ul>
 *   <li>offset은 벽 시작점에서 문/창문의 <b>가운데</b>까지의 거리다.</li>
 *   <li>wall은 먼저 Room.walls[].id로 찾고, 그 벽의 start → end 방향으로 잰다.
 *       웹이 만든 사각형 방은 벽 id가 "north"처럼 레거시 이름과 같을 수 있다.</li>
 *   <li>맞는 벽이 없고 레거시 이름이면 width x depth 사각형의 변으로 본다.
 *       north는 z=0, south는 z=depth, west는 x=0, east는 x=width이고,
 *       offset은 x=0 또는 z=0에서부터 잰다.</li>
 *   <li>벽 밖으로 삐져나오는 위치는 웹처럼 벽 안쪽으로 밀어 넣는다.</li>
 * </ul>
 *
 * @param along  벽 방향 단위 벡터
 * @param inward 벽에서 방 안쪽을 향하는 단위 벡터
 */
public record OpeningGeometry(
        Position center, Position along, Position inward,
        double centerOffset, double width, double wallLength
) {

    private static final double INWARD_PROBE_METERS = 0.3;
    private static final double ROOM_EDGE_TOLERANCE_METERS = 0.15;
    private static final double AXIS_ALIGNED_MIN_COSINE = 0.999;

    public static Optional<OpeningGeometry> of(Room room, Opening opening) {
        if (opening.getWall() == null) {
            return Optional.empty();
        }
        if (room.getWalls() != null) {
            for (Wall wall : room.getWalls()) {
                if (wall != null && opening.getWall().equals(wall.getId())
                        && wall.getStart() != null && wall.getEnd() != null) {
                    return onSegment(room, opening, wall.getStart(), wall.getEnd(), null);
                }
            }
        }
        double width = room.getWidth();
        double depth = room.getDepth();
        return switch (opening.getWall()) {
            case "north" -> onSegment(room, opening, new Position(0, 0), new Position(width, 0), new Position(0, 1));
            case "south" -> onSegment(room, opening, new Position(0, depth), new Position(width, depth), new Position(0, -1));
            case "west" -> onSegment(room, opening, new Position(0, 0), new Position(0, depth), new Position(1, 0));
            case "east" -> onSegment(room, opening, new Position(width, 0), new Position(width, depth), new Position(-1, 0));
            default -> Optional.empty();
        };
    }

    private static Optional<OpeningGeometry> onSegment(Room room, Opening opening,
                                                       Position start, Position end, Position knownInward) {
        double dx = end.getX() - start.getX();
        double dz = end.getZ() - start.getZ();
        double length = Math.hypot(dx, dz);
        if (length < FurnitureBoundary.EPSILON) {
            return Optional.empty();
        }
        double alongX = dx / length;
        double alongZ = dz / length;
        double half = Math.min(opening.getWidth() / 2.0, length / 2.0);
        double centerOffset = Math.max(half, Math.min(length - half, opening.getOffset()));
        Position center = new Position(start.getX() + alongX * centerOffset, start.getZ() + alongZ * centerOffset);

        Position inward = knownInward;
        if (inward == null) {
            // 스캔한 벽은 감긴 방향이 일정하지 않아, 양쪽을 짚어 보고 방 안쪽을 고른다.
            if (isInside(room, center, -alongZ, alongX)) {
                inward = new Position(-alongZ, alongX);
            } else if (isInside(room, center, alongZ, -alongX)) {
                inward = new Position(alongZ, -alongX);
            } else {
                return Optional.empty();
            }
        }
        return Optional.of(new OpeningGeometry(center, new Position(alongX, alongZ), inward,
                centerOffset, opening.getWidth(), length));
    }

    private static boolean isInside(Room room, Position from, double directionX, double directionZ) {
        return FurnitureBoundary.containsPoint(room,
                from.getX() + directionX * INWARD_PROBE_METERS, from.getZ() + directionZ * INWARD_PROBE_METERS);
    }

    /** 벽에 등을 대고 방 안쪽을 보는 가구의 회전각. z=0 벽이 0, x=width가 90, z=depth가 180, x=0이 270. */
    public double facingRotation() {
        return (Math.toDegrees(Math.atan2(-inward.getX(), inward.getZ())) + 360.0) % 360.0;
    }

    /** 문/창문 양옆으로 margin만큼 넓히고 방 안쪽으로 depth만큼 뻗은 사각형의 네 꼭짓점. */
    public List<double[]> clearanceCorners(double depth, double margin) {
        double reach = width / 2.0 + margin;
        return List.of(
                point(-reach, 0),
                point(reach, 0),
                point(reach, depth),
                point(-reach, depth)
        );
    }

    /** 가운데에서 벽 방향으로 alongDistance, 방 안쪽으로 inwardDistance만큼 떨어진 지점. */
    public double[] point(double alongDistance, double inwardDistance) {
        return new double[]{
                center.getX() + along.getX() * alongDistance + inward.getX() * inwardDistance,
                center.getZ() + along.getZ() * alongDistance + inward.getZ() * inwardDistance
        };
    }

    /**
     * 방을 감싸는 사각형의 네 변 중 하나에 붙어 있으면 그 변의 회전각(0/90/180/270)을,
     * 비스듬한 벽이나 방 안쪽으로 꺾인 벽이면 빈 값을 돌려준다.
     */
    public Optional<Integer> outerWallRotation(Room room) {
        if (inward.getZ() > AXIS_ALIGNED_MIN_COSINE && near(center.getZ(), 0)) return Optional.of(0);
        if (-inward.getX() > AXIS_ALIGNED_MIN_COSINE && near(center.getX(), room.getWidth())) return Optional.of(90);
        if (-inward.getZ() > AXIS_ALIGNED_MIN_COSINE && near(center.getZ(), room.getDepth())) return Optional.of(180);
        if (inward.getX() > AXIS_ALIGNED_MIN_COSINE && near(center.getX(), 0)) return Optional.of(270);
        return Optional.empty();
    }

    private static boolean near(double value, double edge) {
        return Math.abs(value - edge) <= ROOM_EDGE_TOLERANCE_METERS;
    }
}
