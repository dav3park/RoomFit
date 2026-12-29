import { describe, expect, it } from "vitest";

import { demoDoorSwing } from "../../pages/demoPlacement";
import type { Opening, RoomLayout, WallSegment } from "../../types";
import { createCustomRoom } from "../customRoom";
import { applyOpenings, dragOpening, nameWalls, newOpening, placeOpenings, readOpenings, unchangedOpenings, type OpeningForm } from "../wallOpenings";

// Like a real scan: a 4 x 3 m room without its top left corner, with walls that run anticlockwise.
const corners = [[2, 1.5], [2, -1.5], [-0.5, -1.5], [-0.5, -0.2], [-2, -0.2], [-2, 1.5]];
const walls: WallSegment[] = corners.map(([x, z], index) => {
  const [endX, endZ] = corners[(index + 1) % corners.length];
  return { id: `scan-${index}`, start: { x, z }, end: { x: endX, z: endZ }, lineIsInnerFace: true };
});
const [right, , notch, , left, bottom] = walls;
const opening = (id: string, wall: WallSegment, x: number, z: number, width: number, height: number, sillHeight: number | null): Opening => ({
  id, label: "", position: { x, z }, dimensions: { width, depth: 0.18, height }, sillHeight, wallId: wall.id,
  rotationY: -Math.atan2(wall.end.z - wall.start.z, wall.end.x - wall.start.x), frame: { color: "#123456" },
});
const scanned = {
  id: "api-room-1", name: "스캔", width: 4, depth: 3, height: 2.29, walls, furniture: [],
  doors: [opening("entrance", left, -2, 0.9004, 0.8612, 1.99, null), opening("bathroom", notch, -0.5, -0.8, 0.55, 2.12, null)],
  windows: [opening("glass", right, 2, 0.1, 1.95, 1.83, 0.43)],
} as unknown as RoomLayout;
const change = (forms: OpeningForm[], id: string, values: Partial<OpeningForm>) =>
  forms.map((form) => form.id === id ? { ...form, ...values } : form);
const find = (room: RoomLayout, id: string) => [...room.doors, ...room.windows].find((item) => item.id === id)!;

describe("doors and windows of a room that already exists", () => {
  it("reads them from the left or top corner of their wall, whichever way the wall runs", () => {
    expect(readOpenings(scanned)).toEqual([
      { id: "entrance", type: "door", wall: left.id, start: "0.669", width: "0.861" },
      { id: "bathroom", type: "door", wall: notch.id, start: "0.425", width: "0.55" },
      { id: "glass", type: "window", wall: right.id, start: "0.625", width: "1.95", fullHeight: false },
    ]);
  });

  it("finds the wall of an opening saved without one", () => {
    const old = { ...scanned, doors: [{ ...scanned.doors[1], wallId: undefined }] };
    expect(readOpenings(old)[0]).toMatchObject({ id: "bathroom", wall: notch.id });
  });

  it("leaves everything that was not edited exactly as measured", () => {
    const next = applyOpenings(scanned, change(readOpenings(scanned), "bathroom", { start: "0.1", width: "0.7" }));
    for (const id of ["entrance", "glass"]) expect({ ...find(next, id), label: "" }).toEqual(find(scanned, id));
    const moved = find(next, "bathroom");
    expect(moved.position.x).toBeCloseTo(-0.5);
    expect(moved.position.z).toBeCloseTo(-1.5 + 0.1 + 0.35);
    expect(moved).toMatchObject({ dimensions: { width: 0.7, height: 2.12 }, sillHeight: null, frame: { color: "#123456" } });
    expect(scanned.doors[1].position.z).toBe(-0.8);
  });

  it("moves an opening to another wall, facing into the room", () => {
    const next = applyOpenings(scanned, change(readOpenings(scanned), "entrance", { wall: bottom.id, start: "0.3" }));
    const door = find(next, "entrance");
    expect(door.wallId).toBe(bottom.id);
    expect(door.position.x).toBeCloseTo(-2 + 0.3 + 0.861 / 2);
    expect(door.position.z).toBeCloseTo(1.5);
    for (const point of demoDoorSwing(next, door)) expect(point.z).toBeLessThanOrEqual(1.5 + 1e-9);
  });

  it("changes the height of a window only when it starts or stops reaching the floor", () => {
    const forms = readOpenings(scanned);
    expect(find(applyOpenings(scanned, change(forms, "glass", { width: "1.5" })), "glass")).toMatchObject({ dimensions: { width: 1.5, height: 1.83 }, sillHeight: 0.43 });
    const balcony = applyOpenings(scanned, change(forms, "glass", { fullHeight: true }));
    expect(find(balcony, "glass")).toMatchObject({ dimensions: { height: 2.1 }, sillHeight: 0 });
    expect(readOpenings(balcony)[2].fullHeight).toBe(true);
  });

  it("adds and removes openings and numbers the rest again", () => {
    const forms = readOpenings(scanned).filter(({ id }) => id !== "entrance");
    const added = newOpening("door", forms, [right.id, bottom.id]);
    expect(added).toMatchObject({ id: "door-1", wall: bottom.id });
    const next = applyOpenings(scanned, [...forms, added]);
    expect(next.doors.map(({ id, label }) => [id, label])).toEqual([["bathroom", "현관"], ["door-1", "현관 2"]]);
    expect(next.windows).toHaveLength(1);
  });

  it("comes back the same when it is edited again", () => {
    const forms = change(readOpenings(scanned), "entrance", { wall: bottom.id, start: "0.35", width: "0.9" });
    expect(readOpenings(applyOpenings(scanned, forms))).toEqual(forms);
  });

  it("does not hold a scan to the rules, only what the user changes", () => {
    const before = readOpenings(scanned);
    const errorsOf = (forms: OpeningForm[]) => placeOpenings(forms, walls, unchangedOpenings(before, forms)).errors;
    expect(errorsOf(before)).toEqual({});
    expect(errorsOf(change(before, "bathroom", { start: "0.1" })).bathroom).toContain("0.6m");
    // Still drawn, or it would vanish from under the finger that drags it.
    const moved = change(before, "bathroom", { start: "0.1" });
    expect(placeOpenings(moved, walls, unchangedOpenings(before, moved)).spans.bathroom).toMatchObject({ start: 0.1, width: 0.55 });
    // The moved one is at fault, also when it comes first in the list.
    expect(Object.keys(errorsOf(change(before, "entrance", { wall: notch.id, start: "0.2" })))).toEqual(["entrance"]);
  });

  it("drags along walls that are not on the outside of the room", () => {
    expect(dragOpening({ x: -0.4, z: -0.9 }, walls, 0.8)).toEqual({ wall: notch.id, start: "0.2" });
    expect(dragOpening({ x: -1.2, z: -0.3 }, walls, 0.8)).toEqual({ wall: walls[3].id, start: "0.4" });
  });

  it("names the walls of a rectangle by side and numbers the others", () => {
    const made = createCustomRoom({ name: "방", width: "4", depth: "3" });
    if (!made.success) throw new Error("not made");
    expect(nameWalls(made.room.layout.walls)).toEqual({ numbered: false, names: { north: "위쪽 벽", east: "오른쪽 벽", south: "아래쪽 벽", west: "왼쪽 벽" } });
    expect(nameWalls(walls)).toMatchObject({ numbered: true, names: { [notch.id]: "벽 3" } });
  });
});
