import { createWallOpening } from "../api/rooms";
import type { Opening, RoomLayout, Vector2D, WallSegment } from "../types";

/** A door or window as it is typed in. Works for walls in any direction, so also for scanned rooms. */
export interface OpeningForm {
  id: string;
  type: "door" | "window";
  /** Id of the wall it is in. */
  wall: string;
  /** Metres from the wall's left (or top) corner on the plan to the nearer edge. Blank means the middle of the wall. */
  start: string;
  width: string;
  /** A window that reaches the floor, such as a balcony door. */
  fullHeight?: boolean;
}

export type PlanWall = Pick<WallSegment, "id" | "start" | "end">;

export interface OpeningSpan {
  start: number;
  width: number;
  wallLength: number;
}

const DRAG_STEP_METERS = 0.05;
/** Narrower doors leave no passage (MIN_PASSAGE_WIDTH), so every layout would be rejected. */
const MIN_OPENING_WIDTH = { door: 0.6, window: 0.2 } as const;
/** How far a wall may lean and still be called the top, bottom, left or right one. */
const LEVEL_TOLERANCE = 0.05;

/** A wall read from its left corner to its right one, or from top to bottom. */
export function wallLine({ start, end }: PlanWall) {
  const horizontal = Math.abs(end.x - start.x) >= Math.abs(end.z - start.z);
  const reversed = horizontal ? end.x < start.x : end.z < start.z;
  const [from, to] = reversed ? [end, start] : [start, end];
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  const along = { x: (to.x - from.x) / (length || 1), z: (to.z - from.z) / (length || 1) };
  return { from, length, along, horizontal, reversed };
}

/** Rectangular rooms have a top, bottom, left and right wall. Others get numbers, which the plan shows too. */
export function nameWalls(walls: PlanWall[]): { names: Record<string, string>; numbered: boolean } {
  const level = walls.filter((wall) => Math.abs(wallLine(wall).along.z) < LEVEL_TOLERANCE).sort((a, b) => a.start.z - b.start.z);
  const upright = walls.filter((wall) => Math.abs(wallLine(wall).along.x) < LEVEL_TOLERANCE).sort((a, b) => a.start.x - b.start.x);
  if (walls.length === 4 && level.length === 2 && upright.length === 2) {
    return {
      names: { [level[1].id]: "아래쪽 벽", [level[0].id]: "위쪽 벽", [upright[0].id]: "왼쪽 벽", [upright[1].id]: "오른쪽 벽" },
      numbered: false,
    };
  }
  return { names: Object.fromEntries(walls.map(({ id }, index) => [id, `벽 ${index + 1}`])), numbered: true };
}

export function openingNames(openings: OpeningForm[]): Record<string, string> {
  const count = { door: 0, window: 0 };
  return Object.fromEntries(openings.map(({ id, type }) => [id, `${type === "door" ? "문" : "창문"} ${++count[type]}`]));
}

/** `wallOrder`: where to put it, best first. The first wall that is still free is used. */
export function newOpening(type: OpeningForm["type"], others: OpeningForm[], wallOrder: string[]): OpeningForm {
  const taken = new Set(others.map(({ id }) => id));
  let number = 1;
  while (taken.has(`${type}-${number}`)) number += 1;
  return {
    id: `${type}-${number}`,
    type,
    wall: wallOrder.find((id) => !others.some(({ wall }) => wall === id)) ?? wallOrder[0],
    start: "",
    width: type === "door" ? "0.8" : "1.4",
  };
}

/**
 * Where each opening sits on its wall, and what is wrong with it. One that can still be drawn gets both.
 * `measured`: openings left as the scan found them. They are never wrong themselves, but others must keep clear of them.
 */
export function placeOpenings(
  openings: OpeningForm[],
  walls: PlanWall[],
  measured: ReadonlySet<string> = new Set(),
): { spans: Record<string, OpeningSpan>; errors: Record<string, string> } {
  const names = openingNames(openings);
  const lengths = new Map(walls.map((wall) => [wall.id, wallLine(wall).length]));
  const spans: Record<string, OpeningSpan> = {};
  const errors: Record<string, string> = {};
  const inOrder = [...openings.filter(({ id }) => measured.has(id)), ...openings.filter(({ id }) => !measured.has(id))];
  for (const opening of inOrder) {
    const wallLength = lengths.get(opening.wall);
    if (wallLength === undefined) continue;
    if (measured.has(opening.id)) {
      const width = Math.min(Number(opening.width), wallLength);
      spans[opening.id] = { start: Math.min(Math.max(Number(opening.start), 0), wallLength - width), width, wallLength };
      continue;
    }
    const { span, error } = readSpan(opening, wallLength);
    if (error) errors[opening.id] = error;
    if (!span) continue;
    const neighbour = openings.find((other) => other !== opening && other.wall === opening.wall && spans[other.id]
      && span.start < spans[other.id].start + spans[other.id].width - 1e-6
      && spans[other.id].start < span.start + span.width - 1e-6);
    spans[opening.id] = span;
    if (neighbour) errors[opening.id] ??= `${names[neighbour.id]} 위치와 겹칩니다. 위치나 폭을 바꿔 주세요.`;
  }
  return { spans, errors };
}

function readSpan(opening: OpeningForm, length: number): { span?: OpeningSpan; error?: string } {
  const name = opening.type === "door" ? "문" : "창문";
  const width = opening.width.trim() ? Number(opening.width) : NaN;
  const minimum = MIN_OPENING_WIDTH[opening.type];
  const tooNarrow = width < minimum ? `${name} 폭은 ${minimum}m 이상이어야 합니다.` : undefined;
  if (!Number.isFinite(width)) return { error: `${name} 폭을 숫자로 입력해 주세요.` };
  if (width <= 0) return { error: tooNarrow };
  if (width > length + 1e-9) return { error: `${name} 폭이 벽 길이(${formatMeters(length)}m)보다 큽니다. m 단위로 입력해 주세요.` };
  const furthest = Math.max(length - width, 0);
  const at = (start: number): OpeningSpan => ({ start, width, wallLength: length });
  if (!opening.start.trim()) return { span: at(furthest / 2), error: tooNarrow };
  const start = Number(opening.start);
  if (!Number.isFinite(start) || start < 0) return { span: at(0), error: "모서리에서 거리를 0 이상의 숫자로 입력해 주세요." };
  if (start > furthest + 1e-9) return { span: at(furthest), error: `이 벽에서는 거리를 ${formatMeters(furthest)}m 이하로 입력해 주세요.` };
  return { span: at(start), error: tooNarrow };
}

/** The wall nearest to a dragged point (origin at the room centre) and the distance to enter for it. */
export function dragOpening(point: Vector2D, walls: PlanWall[], openingWidth: number): Pick<OpeningForm, "wall" | "start"> | null {
  let nearest: { distance: number; wall: string; start: string } | null = null;
  for (const wall of walls) {
    const { from, along, length } = wallLine(wall);
    if (openingWidth > length) continue;
    const reach = (point.x - from.x) * along.x + (point.z - from.z) * along.z;
    const onWall = Math.min(Math.max(reach, 0), length);
    const distance = Math.hypot(point.x - from.x - along.x * onWall, point.z - from.z - along.z * onWall);
    if (nearest && distance >= nearest.distance) continue;
    const start = Math.round((reach - openingWidth / 2) / DRAG_STEP_METERS) * DRAG_STEP_METERS;
    nearest = { distance, wall: wall.id, start: formatMeters(Math.min(Math.max(start, 0), length - openingWidth)) };
  }
  return nearest && { wall: nearest.wall, start: nearest.start };
}

/** An opening on `wall` as the room keeps it. `index` counts openings of the same type. */
export function buildOpening(
  form: OpeningForm,
  { start, width, wallLength }: OpeningSpan,
  wall: WallSegment,
  room: { width: number; depth: number },
  index: number,
): Opening {
  const middle = start + width / 2;
  const door = form.type === "door";
  return createWallOpening({
    id: form.id,
    type: form.type,
    wall: wall.id,
    offset: wallLine(wall).reversed ? wallLength - middle : middle,
    width,
    height: door || form.fullHeight ? 2.1 : 1.2,
    sillHeight: door ? null : form.fullHeight ? 0 : 0.9,
  }, { ...room, walls: [wall] }, index);
}

/** The doors and windows a room has now, ready to be edited. */
export function readOpenings(room: Pick<RoomLayout, "walls" | "doors" | "windows">): OpeningForm[] {
  const read = (type: OpeningForm["type"]) => (opening: Opening): OpeningForm[] => {
    const wall = room.walls.find(({ id }) => id === opening.wallId) ?? nearestWall(opening.position, room.walls);
    if (!wall) return [];
    const { from, along } = wallLine(wall);
    const middle = (opening.position.x - from.x) * along.x + (opening.position.z - from.z) * along.z;
    return [{
      id: opening.id,
      type,
      wall: wall.id,
      start: formatMeters(Math.max(middle - opening.dimensions.width / 2, 0)),
      width: formatMeters(opening.dimensions.width),
      ...(type === "window" ? { fullHeight: typeof opening.sillHeight === "number" && opening.sillHeight < 0.1 } : {}),
    }];
  };
  return [...room.doors.flatMap(read("door")), ...room.windows.flatMap(read("window"))];
}

/** Ids of the openings that are still as `before` had them. */
export function unchangedOpenings(before: OpeningForm[], after: OpeningForm[]): Set<string> {
  return new Set(after.filter((form) => {
    const old = before.find(({ id }) => id === form.id);
    return old && old.type === form.type && old.wall === form.wall && old.start === form.start
      && old.width === form.width && !!old.fullHeight === !!form.fullHeight;
  }).map(({ id }) => id));
}

/** The room with these doors and windows. Whatever was not edited keeps its measured position, height and look. */
export function applyOpenings(room: RoomLayout, forms: OpeningForm[]): RoomLayout {
  const before = readOpenings(room);
  const unchanged = unchangedOpenings(before, forms);
  const { spans } = placeOpenings(forms, room.walls, unchanged);
  const build = (type: OpeningForm["type"], existing: Opening[]) => forms.filter((form) => form.type === type).flatMap((form, index) => {
    const wall = room.walls.find(({ id }) => id === form.wall);
    const span = spans[form.id];
    if (!wall || !span) return [];
    const built = buildOpening(form, span, wall, room, index);
    const old = existing.find(({ id }) => id === form.id);
    if (!old) return [built];
    if (unchanged.has(form.id)) return [{ ...old, label: built.label }];
    const sameHeight = !!before.find(({ id }) => id === form.id)?.fullHeight === !!form.fullHeight;
    return [{
      ...old,
      label: built.label,
      position: built.position,
      rotationY: built.rotationY,
      wallId: built.wallId,
      dimensions: { ...old.dimensions, width: span.width, height: sameHeight ? old.dimensions.height : built.dimensions.height },
      sillHeight: sameHeight ? old.sillHeight : built.sillHeight,
    }];
  });
  return { ...room, doors: build("door", room.doors), windows: build("window", room.windows) };
}

function nearestWall(point: Vector2D, walls: WallSegment[]): WallSegment | undefined {
  const id = dragOpening(point, walls, 0)?.wall;
  return walls.find((wall) => wall.id === id);
}

/** Rounds down to the millimetre, so the value shown always fits when typed in. */
const formatMeters = (value: number) => String(Math.floor(value * 1000 + 1e-6) / 1000);
