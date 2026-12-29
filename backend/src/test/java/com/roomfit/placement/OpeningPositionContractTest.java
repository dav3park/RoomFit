package com.roomfit.placement;

import com.roomfit.product.catalog.GeneratedFurnitureCatalog;
import com.roomfit.room.Furniture;
import com.roomfit.room.FurnitureStatus;
import com.roomfit.room.Opening;
import com.roomfit.room.Position;
import com.roomfit.room.Room;
import com.roomfit.room.RoomSource;
import com.roomfit.room.Wall;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

/**
 * 앱(RoomScanController)과 웹(api/rooms.ts)이 보내는 문/창문 위치를 서버도 같은
 * 곳으로 읽는지 확인한다. offset은 벽 시작점에서 문/창문 "가운데"까지의 거리이고,
 * wall은 먼저 walls[].id로 찾는다. 레거시 이름만 있으면 north는 z=0 쪽 벽이다.
 */
class OpeningPositionContractTest {

    private final ValidationService validationService = new ValidationService();

    @Test
    void doorOffsetIsTheCenterOfTheDoorNotItsStartEdge() {
        // 실제 스캔 값: 2.0m 벽, 문 중심 0.46m, 폭 0.81m → 문은 0.055~0.865m.
        Room room = rectangle(2.0, 4.0,
                List.of(new Wall("scan-wall", new Position(0, 0), new Position(2, 0), 2.4, 0.1),
                        new Wall("b", new Position(2, 0), new Position(2, 4), 2.4, 0.1),
                        new Wall("c", new Position(2, 4), new Position(0, 4), 2.4, 0.1),
                        new Wall("d", new Position(0, 4), new Position(0, 0), 2.4, 0.1)),
                new Opening("door", "door", "scan-wall", 0.46, 0.81, 2.1, null));

        assertThat(doorIsClear(room, 0.15, 0.4)).as("문 바로 앞").isFalse();
        assertThat(doorIsClear(room, 1.2, 0.4)).as("문 옆의 빈 벽").isTrue();
    }

    @ParameterizedTest(name = "{0} 벽의 문은 ({1}, {2}) 앞을 막는다")
    @CsvSource({
            "north, 1.5, 0.4, 1.5, 4.6",
            "south, 1.5, 4.6, 1.5, 0.4",
            "west, 0.4, 1.5, 5.6, 1.5",
            "east, 5.6, 1.5, 0.4, 1.5"
    })
    void legacyWallNamesUseTheSameSidesAsTheAppAndWeb(
            String wall, double x, double z, double oppositeX, double oppositeZ) {
        Room room = rectangle(6, 5, List.of(), new Opening("door", "door", wall, 1.5, 0.8, 2.1, null));

        assertThat(doorIsClear(room, x, z)).isFalse();
        assertThat(doorIsClear(room, oppositeX, oppositeZ)).isTrue();
    }

    @Test
    void aWallIdThatLooksLikeALegacyNameUsesThatWallsOwnCoordinates() {
        // 웹이 사각형 방을 저장할 때 보내는 형태: south 벽은 오른쪽 끝에서 시작한다.
        Room room = rectangle(6, 5, webRectangleWalls(6, 5),
                new Opening("door", "door", "south", 1.2, 0.8, 2.1, null));

        assertThat(doorIsClear(room, 4.8, 4.6)).as("실제 문 앞").isFalse();
        assertThat(doorIsClear(room, 1.2, 4.6)).as("벽의 반대쪽 끝").isTrue();
        assertThat(doorIsClear(room, 1.2, 0.4)).as("맞은편 벽").isTrue();
    }

    @Test
    void anOpeningThatWouldStickOutOfItsWallIsPushedBackInsideLikeOnTheWeb() {
        Room room = rectangle(6, 5, List.of(), new Opening("door", "door", "north", 0.1, 1.0, 2.1, null));

        assertThat(doorIsClear(room, 0.95, 0.4)).isFalse();
        assertThat(doorIsClear(room, 1.4, 0.4)).isTrue();
    }

    @Test
    void curtainIsInstalledAroundTheCenterOfTheWindow() {
        Room room = rectangle(6, 5, webRectangleWalls(6, 5),
                new Opening("window", "window", "north", 2.5, 2.0, 1.2, 0.9));

        Furniture installed = FurnitureInstallationPolicy.windowCandidate(
                room, product("curtain-fabric"), room.getOpenings().getFirst());

        assertThat(installed).isNotNull();
        assertThat(installed.getPosition().getX()).isCloseTo(2.5, within(1e-9));
        assertThat(installed.getPosition().getZ()).isBetween(0.0, 0.5);
        assertThat(installed.getRotation()).isEqualTo(0.0);
        assertThat(installed.getWidth()).isCloseTo(2.2, within(1e-9));
    }

    private boolean doorIsClear(Room room, double x, double z) {
        Furniture box = new Furniture("box", "desk", "box", 0.1, 0.1, 0.7,
                new Position(x, z), 0, FurnitureStatus.EXISTING);
        return validationService.validate(room, List.of(box)).isDoorClearance();
    }

    private Furniture product(String variantId) {
        var product = GeneratedFurnitureCatalog.get().products().stream()
                .filter(item -> variantId.equals(item.getVariantId())).findFirst().orElseThrow();
        return new Furniture("item", product.getType(), product.getName(), product.getWidth(), product.getDepth(),
                product.getHeight(), new Position(3, 3), 0, FurnitureStatus.RECOMMENDED,
                product.getProductId(), product.getStyleTags(), variantId);
    }

    /** web/src/api/rooms.ts의 createRectangularWalls와 같은 이름과 방향. */
    private List<Wall> webRectangleWalls(double width, double depth) {
        return List.of(
                new Wall("north", new Position(0, 0), new Position(width, 0), 2.4, 0.12),
                new Wall("east", new Position(width, 0), new Position(width, depth), 2.4, 0.12),
                new Wall("south", new Position(width, depth), new Position(0, depth), 2.4, 0.12),
                new Wall("west", new Position(0, depth), new Position(0, 0), 2.4, 0.12));
    }

    private Room rectangle(double width, double depth, List<Wall> walls, Opening opening) {
        return new Room(null, "contract", width, depth, 2.4, "meter", walls, List.of(opening), List.of(),
                RoomSource.ROOMPLAN, null);
    }
}
