import { createRectangularWalls, createWallOpening } from "../api/rooms";
import { CUSTOM_ROOM_BACKEND_FINGERPRINT_KEY } from "../api/customRoomBackend";
import type { RoomLayout, Vector2D } from "../types";

export const CUSTOM_ROOM_LAYOUT_ID = "custom-room-draft";

export interface CustomRoomCard {
  title: string;
  size: string;
  tone: string;
  category: string;
  layoutId: string;
  layout: RoomLayout;
}

/** As seen on the plan: north is the top wall, west the left one. */
export type RoomSide = "north" | "east" | "south" | "west";

export interface CustomOpeningForm {
  id: string;
  type: "door" | "window";
  wall: RoomSide;
  /** Metres from the wall's left (or top) corner to the nearer edge. Blank means the middle of the wall. */
  start: string;
  width: string;
  /** A window that reaches the floor, such as a balcony door. */
  fullHeight?: boolean;
}

export interface CustomRoomFormValues {
  name: string;
  width: string;
  depth: string;
  openings?: CustomOpeningForm[];
}

export interface CustomRoomFormErrors {
  name?: string;
  width?: string;
  depth?: string;
  /** By opening id. */
  openings?: Record<string, string>;
}

export type CustomRoomResult =
  | { success: true; room: CustomRoomCard }
  | { success: false; errors: CustomRoomFormErrors };

interface RoomSelection {
  roomId?: number;
  title: string;
  size: string;
  category: string;
  layoutId: string;
  layout: RoomLayout;
}

type RoomSelectionStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function createCustomRoom(values: CustomRoomFormValues): CustomRoomResult {
  const name = values.name.trim();
  const width = parseDimension(values.width, "가로 길이");
  const depth = parseDimension(values.depth, "세로 길이");
  const errors: CustomRoomFormErrors = {};

  if (!name) {
    errors.name = "방 이름을 입력해 주세요.";
  }
  if (typeof width === "string") {
    errors.width = width;
  }
  if (typeof depth === "string") {
    errors.depth = depth;
  }

  if (Object.keys(errors).length > 0 || typeof width !== "number" || typeof depth !== "number") {
    return { success: false, errors };
  }

  const openings = values.openings ?? [];
  const placed = placeOpenings(openings, { width, depth });
  if (Object.keys(placed.errors).length > 0) {
    return { success: false, errors: { openings: placed.errors } };
  }

  const walls = createRectangularWalls(width, depth);
  const wallOpenings = (type: CustomOpeningForm["type"]) => openings
    .filter((opening) => opening.type === type)
    .map((opening, index) => createWallOpening(toStoredOpening(opening, placed.spans[opening.id]), { width, depth, walls }, index));
  const maxDimension = Math.max(width, depth);
  const layout: RoomLayout = {
    id: CUSTOM_ROOM_LAYOUT_ID,
    name,
    description: `${width}m x ${depth}m 직접 만든 방`,
    width,
    depth,
    height: 2.4,
    unit: "meter",
    source: "CUSTOM",
    floor: {
      size: { width, depth },
      material: { color: "#c2996a", roughness: 0.68 },
    },
    camera: {
      type: "orthographic",
      position: {
        x: maxDimension * 1.35,
        y: maxDimension * 1.08,
        z: maxDimension * 1.35,
      },
      target: { x: 0, y: 0.55, z: 0 },
      zoom: Math.max(68, 108 - maxDimension * 6),
    },
    lighting: {
      ambient: 0.78,
      sun: {
        intensity: 1.85,
        position: [3.8, 7.5, 4.6],
      },
      environment: "bright-neutral-studio",
    },
    walls,
    doors: wallOpenings("door"),
    windows: wallOpenings("window"),
    furniture: [],
  };

  return {
    success: true,
    room: {
      title: name,
      size: formatArea(width * depth),
      tone: "white",
      category: "직접 생성",
      layoutId: CUSTOM_ROOM_LAYOUT_ID,
      layout,
    },
  };
}

export interface OpeningSpan {
  start: number;
  width: number;
  wallLength: number;
}

const DRAG_STEP_METERS = 0.05;
/** Narrower doors leave no passage (MIN_PASSAGE_WIDTH), so every layout would be rejected. */
const MIN_OPENING_WIDTH = { door: 0.6, window: 0.2 } as const;

export function openingNames(openings: CustomOpeningForm[]): Record<string, string> {
  const count = { door: 0, window: 0 };
  return Object.fromEntries(openings.map(({ id, type }) => [id, `${type === "door" ? "문" : "창문"} ${++count[type]}`]));
}

/** Where each opening sits on its wall, and what is wrong with it. One that sticks out of the wall gets both. */
export function placeOpenings(
  openings: CustomOpeningForm[],
  room: { width: number; depth: number },
): { spans: Record<string, OpeningSpan>; errors: Record<string, string> } {
  const names = openingNames(openings);
  const spans: Record<string, OpeningSpan> = {};
  const errors: Record<string, string> = {};
  for (const opening of openings) {
    const { span, error } = readSpan(opening, wallLength(opening.wall, room));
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

function readSpan(opening: CustomOpeningForm, length: number): { span?: OpeningSpan; error?: string } {
  const name = opening.type === "door" ? "문" : "창문";
  const width = opening.width.trim() ? Number(opening.width) : NaN;
  const minimum = MIN_OPENING_WIDTH[opening.type];
  if (!Number.isFinite(width)) return { error: `${name} 폭을 숫자로 입력해 주세요.` };
  if (width < minimum) return { error: `${name} 폭은 ${minimum}m 이상이어야 합니다.` };
  if (width > length + 1e-9) return { error: `${name} 폭이 벽 길이(${formatMeters(length)}m)보다 큽니다. m 단위로 입력해 주세요.` };
  const furthest = length - width;
  const at = (start: number): OpeningSpan => ({ start, width, wallLength: length });
  if (!opening.start.trim()) return { span: at(furthest / 2) };
  const start = Number(opening.start);
  if (!Number.isFinite(start) || start < 0) return { span: at(0), error: "모서리에서 거리를 0 이상의 숫자로 입력해 주세요." };
  if (start > furthest + 1e-9) return { span: at(furthest), error: `이 벽에서는 거리를 ${formatMeters(furthest)}m 이하로 입력해 주세요.` };
  return { span: at(start) };
}

function toStoredOpening(opening: CustomOpeningForm, { start, width, wallLength: length }: OpeningSpan) {
  const middle = start + width / 2;
  const door = opening.type === "door";
  return {
    id: opening.id,
    type: opening.type,
    wall: opening.wall,
    // Walls run clockwise (createRectangularWalls): the bottom one from right to left, the left one upwards.
    offset: opening.wall === "south" || opening.wall === "west" ? length - middle : middle,
    width,
    height: door || opening.fullHeight ? 2.1 : 1.2,
    sillHeight: door ? null : opening.fullHeight ? 0 : 0.9,
  };
}

/** The wall nearest to a dragged point (origin at the room centre) and the distance to enter for it. */
export function dragOpening(
  point: Vector2D,
  room: { width: number; depth: number },
  openingWidth: number,
): Pick<CustomOpeningForm, "wall" | "start"> | null {
  // How far the point is past the ends of the walls; zero while it is between them.
  const pastX = Math.max(Math.abs(point.x) - room.width / 2, 0);
  const pastZ = Math.max(Math.abs(point.z) - room.depth / 2, 0);
  const distances: [RoomSide, number][] = [
    ["north", Math.hypot(point.z + room.depth / 2, pastX)],
    ["south", Math.hypot(point.z - room.depth / 2, pastX)],
    ["west", Math.hypot(point.x + room.width / 2, pastZ)],
    ["east", Math.hypot(point.x - room.width / 2, pastZ)],
  ];
  const [nearest] = distances.filter(([wall]) => openingWidth <= wallLength(wall, room)).sort((a, b) => a[1] - b[1]);
  if (!nearest) return null;
  const [wall] = nearest;
  const furthest = wallLength(wall, room) - openingWidth;
  const along = isHorizontal(wall) ? point.x + room.width / 2 : point.z + room.depth / 2;
  const start = Math.round((along - openingWidth / 2) / DRAG_STEP_METERS) * DRAG_STEP_METERS;
  return { wall, start: formatMeters(Math.min(Math.max(start, 0), furthest)) };
}

export const isHorizontal = (wall: RoomSide) => wall === "north" || wall === "south";
const wallLength = (wall: RoomSide, room: { width: number; depth: number }) => isHorizontal(wall) ? room.width : room.depth;
/** Rounds down to the millimetre, so the value shown always fits when typed in. */
const formatMeters = (value: number) => String(Math.floor(value * 1000 + 1e-6) / 1000);

export function persistRoomSelection(
  room: RoomSelection,
  storage: RoomSelectionStorage = localStorage,
): void {
  storage.setItem("roomfit:selectedRoomId", room.layoutId);
  storage.setItem("roomfit:selectedRoomTitle", room.title);
  storage.setItem("roomfit:selectedRoomType", room.category);
  storage.setItem("roomfit:selectedRoomSize", room.size);
  storage.setItem("roomfit:selectedRoomLayout", JSON.stringify(room.layout));

  if (room.roomId === undefined) {
    storage.removeItem("roomfit:backendRoomId");
    storage.removeItem(CUSTOM_ROOM_BACKEND_FINGERPRINT_KEY);
  } else {
    storage.setItem("roomfit:backendRoomId", String(room.roomId));
    storage.removeItem(CUSTOM_ROOM_BACKEND_FINGERPRINT_KEY);
  }
}

export function readSelectedCustomRoom(
  storage: Pick<RoomSelectionStorage, "getItem"> = localStorage,
): CustomRoomCard | null {
  if (storage.getItem("roomfit:selectedRoomId") !== CUSTOM_ROOM_LAYOUT_ID) {
    return null;
  }

  const rawLayout = storage.getItem("roomfit:selectedRoomLayout");
  if (!rawLayout) {
    return null;
  }

  try {
    const layout: unknown = JSON.parse(rawLayout);
    if (!isCustomRoomLayout(layout)) {
      return null;
    }

    return {
      title: layout.name,
      size: formatArea(layout.width * layout.depth),
      tone: "white",
      category: "직접 생성",
      layoutId: CUSTOM_ROOM_LAYOUT_ID,
      layout,
    };
  } catch {
    return null;
  }
}

function parseDimension(value: string, label: string): number | string {
  const trimmed = value.trim();
  if (!trimmed) {
    return `${label}를 입력해 주세요.`;
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return `${label}는 유효한 숫자여야 합니다.`;
  }
  if (parsed <= 0) {
    return `${label}는 0보다 커야 합니다.`;
  }

  return parsed;
}

function formatArea(area: number): string {
  return `${Number(area.toFixed(2))}m²`;
}

function isCustomRoomLayout(value: unknown): value is RoomLayout {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const layout = value as Partial<RoomLayout>;
  return (
    layout.id === CUSTOM_ROOM_LAYOUT_ID &&
    typeof layout.name === "string" &&
    layout.name.trim().length > 0 &&
    typeof layout.width === "number" &&
    Number.isFinite(layout.width) &&
    layout.width > 0 &&
    typeof layout.depth === "number" &&
    Number.isFinite(layout.depth) &&
    layout.depth > 0 &&
    Array.isArray(layout.walls) &&
    Array.isArray(layout.doors) &&
    Array.isArray(layout.windows) &&
    Array.isArray(layout.furniture)
  );
}
