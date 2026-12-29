import { describe, expect, it, vi } from "vitest";
import { apiClient } from "../client";
import { getRoomById, toRoomUploadRequest } from "../rooms";
import type { RoomLayout } from "../../types";

const WIDTH = 6;
const DEPTH = 5;

const opening = (wall: string, offset: number) =>
  ({ id: "door", type: "door", wall, offset, width: 0.8, height: 2.1, sillHeight: null });

async function load(raw: { walls?: unknown[]; openings: unknown[] }): Promise<RoomLayout> {
  const get = vi.spyOn(apiClient, "get").mockResolvedValue({
    data: {
      success: true,
      error: null,
      data: {
        roomId: 1, name: "방", source: "ROOMPLAN", createdAt: null, furniture: [],
        room: { width: WIDTH, depth: DEPTH, height: 2.4, unit: "meter" }, ...raw,
      },
    },
  });
  try {
    return (await getRoomById(1)).layout;
  } finally {
    get.mockRestore();
  }
}

// 서버(OpeningGeometry)와 같은 코너 원점 좌표로 바꿔 비교한다.
const doorAt = (layout: RoomLayout) =>
  ({ x: layout.doors[0].position.x + WIDTH / 2, z: layout.doors[0].position.z + DEPTH / 2 });

describe("문/창문 위치 (서버 OpeningPositionContractTest와 같은 기준)", () => {
  it.each([
    ["north", 1.5, 0],
    ["south", 1.5, DEPTH],
    ["west", 0, 1.5],
    ["east", WIDTH, 1.5],
  ])("벽 정보가 없는 방의 %s 문은 x=0 또는 z=0에서부터 잰다", async (wall, x, z) => {
    const door = doorAt(await load({ openings: [opening(wall, 1.5)] }));

    expect(door.x).toBeCloseTo(x);
    expect(door.z).toBeCloseTo(z);
  });

  it("벽 정보가 있으면 이름이 south여도 그 벽의 시작점에서부터 잰다", async () => {
    const door = doorAt(await load({
      walls: [
        { id: "north", start: { x: 0, z: 0 }, end: { x: WIDTH, z: 0 }, height: 2.4, thickness: 0.12 },
        { id: "east", start: { x: WIDTH, z: 0 }, end: { x: WIDTH, z: DEPTH }, height: 2.4, thickness: 0.12 },
        { id: "south", start: { x: WIDTH, z: DEPTH }, end: { x: 0, z: DEPTH }, height: 2.4, thickness: 0.12 },
        { id: "west", start: { x: 0, z: DEPTH }, end: { x: 0, z: 0 }, height: 2.4, thickness: 0.12 },
      ],
      openings: [opening("south", 1.2)],
    }));

    expect(door.x).toBeCloseTo(4.8);
    expect(door.z).toBeCloseTo(DEPTH);
  });

  it.each(["north", "south", "east", "west"])("%s 문은 저장했다가 다시 열어도 제자리에 있다", async (wall) => {
    const first = await load({ openings: [opening(wall, 1.5)] });
    const { walls, openings } = toRoomUploadRequest(first);
    const second = await load({ walls, openings });

    expect(doorAt(second).x).toBeCloseTo(doorAt(first).x);
    expect(doorAt(second).z).toBeCloseTo(doorAt(first).z);
  });
});
