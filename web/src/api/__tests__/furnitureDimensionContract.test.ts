import { afterEach, describe, expect, it, vi } from "vitest";

import { calculateRotatedFootprint } from "../../components/room/furnitureBoundary";
import type { RoomLayout } from "../../types";
import { apiClient } from "../client";
import { getRoomById, toRoomUploadRequest } from "../rooms";

const BED_ID = "3F2504E0-4F89-41D3-9A0C-0305E82C3301";

// 5m x 4m 방에 놓인 폭 1.2m, 길이 2.1m 침대. 크기는 항상 회전하지 않은 가구 자체의 값이다.
async function loadRoomWithBed(rotation: number): Promise<RoomLayout> {
  vi.spyOn(apiClient, "get").mockResolvedValue({
    data: {
      success: true,
      data: {
        roomId: 7,
        name: "회전 확인용 방",
        room: { width: 5, depth: 4, height: 2.4, unit: "meter" },
        walls: [],
        openings: [],
        furniture: [{
          id: BED_ID, type: "bed", label: "침대",
          width: 1.2, depth: 2.1, height: 0.5,
          position: { x: 2.5, z: 2 }, rotation, status: "EXISTING",
          productId: null, variantId: null, styleTags: [],
        }],
        source: "ROOMPLAN",
        createdAt: "2026-12-23T00:00:00",
      },
    },
  });
  return (await getRoomById(7)).layout;
}

describe("furniture dimension contract", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    [0, 1.2, 2.1],
    [90, 2.1, 1.2],
    [180, 1.2, 2.1],
    [270, 2.1, 1.2],
  ])("rotates own-size dimensions exactly once at %i degrees", async (rotation, alongX, alongZ) => {
    const [bed] = (await loadRoomWithBed(rotation)).furniture;

    expect(bed.dimensions).toMatchObject({ width: 1.2, depth: 2.1 });
    const footprint = calculateRotatedFootprint(bed.dimensions, bed.rotationY);
    expect(footprint.effectiveWidth).toBeCloseTo(alongX);
    expect(footprint.effectiveDepth).toBeCloseTo(alongZ);
  });

  // 침대 헤드보드는 로컬 -Z 쪽에 그려진다. API 각도는 시계 방향이 양수다.
  it.each([
    [0, 0, -1],
    [90, 1, 0],
    [180, 0, 1],
    [270, -1, 0],
  ])("points the headboard the right way at %i degrees", async (rotation, x, z) => {
    const [bed] = (await loadRoomWithBed(rotation)).furniture;

    // Three.js의 Y축 회전을 로컬 (0, 0, -1)에 적용한 값
    expect(-Math.sin(bed.rotationY)).toBeCloseTo(x);
    expect(-Math.cos(bed.rotationY)).toBeCloseTo(z);
  });

  it("always reads API rotation as degrees, including small angles", async () => {
    const [bed] = (await loadRoomWithBed(5)).furniture;

    expect(bed.rotationY).toBeCloseTo((-5 * Math.PI) / 180);
  });

  it.each([90, 270])("marks uploads as v2 and round-trips a %i degree item unchanged", async (rotation) => {
    const request = toRoomUploadRequest(await loadRoomWithBed(rotation));

    expect(request.schemaVersion).toBe(2);
    expect(request.furniture[0]).toMatchObject({ id: BED_ID, width: 1.2, depth: 2.1 });
    expect(request.furniture[0].rotation).toBeCloseTo(rotation);
  });
});
