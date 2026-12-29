import { afterEach, describe, expect, it, vi } from "vitest";

import { apiClient } from "../../api/client";
import { createRectangularWalls, getRoomById, toRoomUploadRequest } from "../../api/rooms";
import { demoDoorSwing } from "../../pages/demoPlacement";
import { createCustomRoom } from "../customRoom";
import { dragOpening, placeOpenings, type OpeningForm } from "../wallOpenings";

const door = (values: Partial<OpeningForm> = {}): OpeningForm =>
  ({ id: "door-1", type: "door", wall: "south", start: "", width: "0.8", ...values });
const window = (values: Partial<OpeningForm> = {}): OpeningForm =>
  ({ id: "window-1", type: "window", wall: "north", start: "", width: "1.4", ...values });
const create = (...openings: OpeningForm[]) => createCustomRoom({ name: "방", width: "4", depth: "3", openings });
function layoutOf(...openings: OpeningForm[]) {
  const result = create(...openings);
  if (!result.success) throw new Error(JSON.stringify(result.errors));
  return result.room.layout;
}
function errorOf(id: string, ...openings: OpeningForm[]) {
  const result = create(...openings);
  return result.success ? undefined : result.errors.openings?.[id];
}

describe("doors and windows of a hand-made room", () => {
  afterEach(() => vi.restoreAllMocks());

  // "start" is what a tape measure gives: from the left (or top) corner of the plan to the nearer edge.
  it.each<[string, number, number]>([
    ["north", -2 + 0.3 + 0.4, -1.5],
    ["south", -2 + 0.3 + 0.4, 1.5],
    ["west", -2, -1.5 + 0.3 + 0.4],
    ["east", 2, -1.5 + 0.3 + 0.4],
  ])("puts a door 0.3 m from the left or top corner of the %s wall", (wall, x, z) => {
    const layout = layoutOf(door({ wall, start: "0.3" }));
    const [placed] = layout.doors;
    expect(placed.position.x).toBeCloseTo(x);
    expect(placed.position.z).toBeCloseTo(z);
    expect(placed).toMatchObject({ wallId: wall, dimensions: { width: 0.8, height: 2.1 } });
    // The checks assume it opens into the room.
    for (const point of demoDoorSwing(layout, placed)) {
      expect(Math.abs(point.x)).toBeLessThanOrEqual(2 + 1e-9);
      expect(Math.abs(point.z)).toBeLessThanOrEqual(1.5 + 1e-9);
    }
  });

  it("centres an opening whose distance is left blank", () => {
    const layout = layoutOf(door(), window());
    expect(layout.doors[0].position).toEqual({ x: 0, z: 1.5 });
    expect(layout.windows[0].position).toEqual({ x: 0, z: -1.5 });
  });

  it("knows a window that reaches the floor", () => {
    const layout = layoutOf(window(), window({ id: "window-2", wall: "east", fullHeight: true }));
    expect(layout.windows.map(item => item.sillHeight)).toEqual([0.9, 0]);
    expect(layout.windows[1].dimensions.height).toBeGreaterThan(1.8);
  });

  it("comes back from the server exactly as it was made", async () => {
    const layout = layoutOf(
      door({ start: "0.3" }), door({ id: "door-2", wall: "west", start: "1.7", width: "0.7" }),
      window({ start: "0.2" }), window({ id: "window-2", wall: "east", start: "0.5", fullHeight: true }),
    );
    const { room, ...rest } = toRoomUploadRequest(layout);
    vi.spyOn(apiClient, "get").mockResolvedValue({ data: { data: { roomId: 3, source: "ROOMPLAN", room, ...rest } } });
    const reopened = (await getRoomById(3)).layout;
    for (const kind of ["doors", "windows"] as const) {
      expect(reopened[kind]).toHaveLength(2);
      reopened[kind].forEach((opening, index) => {
        const made = layout[kind][index];
        expect(opening.position.x).toBeCloseTo(made.position.x);
        expect(opening.position.z).toBeCloseTo(made.position.z);
        expect({ ...opening, position: null }).toEqual({ ...made, position: null });
      });
    }
  });

  it("does not invent a door or window for a room that has none", async () => {
    const { room, ...rest } = toRoomUploadRequest(layoutOf());
    vi.spyOn(apiClient, "get").mockResolvedValue({ data: { data: { roomId: 3, source: "ROOMPLAN", room, ...rest } } });
    expect((await getRoomById(3)).layout).toMatchObject({ doors: [], windows: [] });
  });

  it("explains what does not fit", () => {
    expect(errorOf("door-1", door({ width: "" }))).toContain("폭");
    expect(errorOf("door-1", door({ width: "0.5" }))).toContain("0.6m");
    expect(errorOf("door-1", door({ width: "80" }))).toContain("m 단위");
    expect(errorOf("door-1", door({ start: "-1" }))).toContain("거리");
    expect(errorOf("door-1", door({ start: "abc" }))).toContain("거리");
    expect(errorOf("door-1", door({ start: "3.3" }))).toContain("3.2m");
    expect(errorOf("window-1", door({ wall: "north", start: "0.5" }), window({ start: "1" }))).toContain("문 1");
    // Touching is fine, and so is the same distance on another wall.
    expect(errorOf("window-1", door({ wall: "north", start: "0.2" }), window({ start: "1" }))).toBeUndefined();
    expect(errorOf("window-1", door({ start: "1" }), window({ start: "1" }))).toBeUndefined();
  });

  it("still says where an opening that sticks out would go, so the plan can show it", () => {
    const { spans, errors } = placeOpenings([door({ start: "9" })], createRectangularWalls(4, 3));
    expect(spans["door-1"]).toMatchObject({ start: 3.2, width: 0.8 });
    expect(errors["door-1"]).toBeTruthy();
  });

  it("reports only the size while the size itself is wrong", () => {
    const result = createCustomRoom({ name: "방", width: "", depth: "3", openings: [door({ start: "9" })] });
    expect(result).toMatchObject({ success: false, errors: { width: expect.any(String) } });
    expect(!result.success && result.errors.openings).toBeFalsy();
  });
});

describe("dragging an opening on the plan", () => {
  const room = createRectangularWalls(4, 3);
  it("follows the nearest wall in 5 cm steps", () => {
    expect(dragOpening({ x: 0.52, z: 1.2 }, room, 0.8)).toEqual({ wall: "south", start: "2.1" });
    expect(dragOpening({ x: -1.9, z: 0 }, room, 0.8)).toEqual({ wall: "west", start: "1.1" });
    expect(dragOpening({ x: 5, z: 0.33 }, room, 0.8)).toEqual({ wall: "east", start: "1.45" });
  });
  it("stays between the corners", () => {
    expect(dragOpening({ x: -9, z: -9.5 }, room, 0.8)).toEqual({ wall: "north", start: "0" });
    expect(dragOpening({ x: 1.99, z: -1.6 }, room, 0.8)).toEqual({ wall: "north", start: "3.2" });
  });
  it("does not move onto a wall that is too short for it", () => {
    expect(dragOpening({ x: -1.99, z: 0 }, room, 3.5)?.wall).not.toBe("west");
    expect(dragOpening({ x: 0, z: 0 }, room, 9)).toBeNull();
  });
});
