import { describe, expect, it, vi } from "vitest";

import { toFurniturePositionRequest, type LayoutResponse } from "../../api/layouts";
import { type BackendFurnitureApiItem } from "../../api/rooms";
import type { Furniture, RoomLayout } from "../../types";
import {
  confirmActiveLayout,
  LayoutValidationBlockedError,
  loadManagedFurnitureLayout,
  persistActiveEditorLayout,
  refreshActiveDraftNavigationState,
  type LayoutWorkflowApi,
} from "../layoutEditingWorkflow";
import {
  readActiveLayoutEditingSession,
  saveActiveLayoutEditingSession,
} from "../layoutEditingSession";
import { RecommendationFeasibilityError } from "../recommendationResult";

class MemoryStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

describe("Draft layout editing workflow", () => {

  it("loads a newly created Room without making any Layout request", async () => {
    const room = createRoom("api-room-42");
    room.furniture = [];
    const storage = selectedRoomStorage(room, 42);
    const browser = setupBrowserStorage(room.id, 42, "custom-setup");
    const backendRoom = { ...room, name: "Backend custom room", furniture: [] };
    const api = fakeApi({ room: backendRoom });

    const restored = await loadManagedFurnitureLayout(room, 42, storage, api, browser);

    expect(restored).toEqual(backendRoom);
    expect(restored?.furniture).toEqual([]);
    expect(api.getRoomLayout).toHaveBeenCalledWith(42);
    expect(api.getLayout).not.toHaveBeenCalled();
    expect(api.getLatestConfirmedLayout).not.toHaveBeenCalled();
  });

  it("loads existing Room furniture before the first Layout exists", async () => {
    const room = createRoom("api-room-43");
    room.furniture = [];
    const storage = selectedRoomStorage(room, 43);
    const browser = setupBrowserStorage(room.id, 43, "custom-furniture-setup");
    const backendRoom = createRoom(room.id, -0.25, Math.PI / 2);
    const api = fakeApi({ room: backendRoom });

    const restored = await loadManagedFurnitureLayout(room, 43, storage, api, browser);

    expect(restored?.furniture.map((item) => item.id)).toEqual(["bed-1", "desk-1"]);
    expect(api.getRoomLayout).toHaveBeenCalledWith(43);
    expect(api.getLatestConfirmedLayout).not.toHaveBeenCalled();
  });

  it("reloads a persisted initial deletion from Backend Room", async () => {
    const room = createRoom();
    const backend = createRoom();
    backend.furniture[1].status = "deleted";
    const storage = selectedRoomStorage(room);

    const restored = await loadManagedFurnitureLayout(
      room,
      1,
      storage,
      fakeApi({ room: backend }),
    );

    expect(restored?.furniture[1].status).toBe("deleted");
  });

  it("keeps the existing Layout lookup path for a re-edit setup", async () => {
    const room = createRoom("api-room-7");
    const storage = selectedRoomStorage(room, 7);
    const browser = setupBrowserStorage(room.id, 7, "reedit-setup", "REEDIT");
    markConfirmed(storage, room);
    const latest = response(70, true, null, backendFurnitureFromRoom(room), 7);
    const api = fakeApi({ latest });

    const restored = await loadManagedFurnitureLayout(room, 7, storage, api, browser);

    expect(restored).not.toBeNull();
    expect(api.getLatestConfirmedLayout).toHaveBeenCalledWith(7);
    expect(api.getRoomLayout).not.toHaveBeenCalled();
  });

  it("recovers stale confirmed evidence only after the Room remains readable", async () => {
    const room = createRoom("api-room-45");
    const storage = selectedRoomStorage(room, 45);
    const browser = setupBrowserStorage(room.id, 45, "stale-reedit", "REEDIT");
    markConfirmed(storage, room);
    const api = fakeApi({ room, latest: null });

    const restored = await loadManagedFurnitureLayout(room, 45, storage, api, browser);

    expect(restored).toEqual(room);
    expect(api.getLatestConfirmedLayout).toHaveBeenCalledWith(45);
    expect(api.getRoomLayout).toHaveBeenCalledWith(45);
    expect(readActiveLayoutEditingSession(storage)).toBeNull();
    expect(JSON.parse(storage.getItem("roomfit:confirmedLayoutsByRoomId") ?? "{}")[room.id]).toBeUndefined();
    expect(JSON.parse(browser.getItem("roomfit:roomSetupSession") ?? "null")).toMatchObject({
      roomLayoutId: room.id,
      backendRoomId: 45,
      mode: "NEW",
    });
  });

  it("does not recover a stale re-edit when the Room is not readable in the current scope", async () => {
    const room = createRoom("api-room-46");
    const storage = selectedRoomStorage(room, 46);
    const browser = setupBrowserStorage(room.id, 46, "wrong-scope-reedit", "REEDIT");
    markConfirmed(storage, room);
    const api = fakeApi({ latest: null });
    vi.mocked(api.getRoomLayout).mockRejectedValueOnce(new Error("ROOM_NOT_FOUND"));

    await expect(loadManagedFurnitureLayout(room, 46, storage, api, browser))
      .rejects.toThrow("ROOM_NOT_FOUND");

    expect(JSON.parse(storage.getItem("roomfit:confirmedLayoutsByRoomId") ?? "{}")[room.id]).toBeDefined();
    expect(JSON.parse(browser.getItem("roomfit:roomSetupSession") ?? "null").mode).toBe("REEDIT");
  });

  it("uses Backend Draft over both stale selected and confirmed mirrors after refresh", async () => {
    const storage = selectedRoomStorage(createRoom("api-room-1", 0.8, 0));
    storage.setItem("roomfit:confirmedRoomLayout", JSON.stringify(createRoom("api-room-1", 0.9, 0)));
    saveDraftSession(storage, 42, 40);
    const api = fakeApi({ active: response(42, false, 40, backendFurniture(-0.4, Math.PI / 2)) });

    const recovered = await refreshActiveDraftNavigationState(storage, api);

    expect(recovered?.roomLayout?.furniture[0].position.x).toBeCloseTo(-0.4);
    expect(Math.sin(recovered!.roomLayout!.furniture[0].rotationY)).toBeCloseTo(1);
  });

  it("does not expose Room A Draft while Room B is selected and recovers A on return", async () => {
    const roomA = createRoom("api-room-a", -0.4, Math.PI / 2);
    const storage = selectedRoomStorage(roomA, 1);
    saveDraftSession(storage, 31, 30, roomA.id, 1);
    const api = fakeApi({ active: response(31, false, 30, backendFurnitureFromRoom(roomA), 1) });

    const roomB = createRoom("api-room-b", 0.6, 0);
    selectRoom(storage, roomB, 2);
    vi.mocked(api.getLatestConfirmedLayout).mockResolvedValueOnce(null);
    const roomBState = await refreshActiveDraftNavigationState(storage, api);
    expect(roomBState).toMatchObject({ roomId: 2, roomLayoutId: "api-room-b", editingMode: "INITIAL_SETUP" });
    expect(api.getLayout).not.toHaveBeenCalled();

    selectRoom(storage, roomA, 1);
    const roomAState = await refreshActiveDraftNavigationState(storage, api);
    expect(roomAState?.activeLayoutId).toBe(31);
    expect(roomAState?.roomLayout?.furniture[0].position.x).toBeCloseTo(-0.4);
  });

  it("serializes every ID, center-origin pose, and DELETED status", () => {
    const room = createRoom("api-room-1", -0.8, Math.PI / 2);
    room.furniture[0].status = "user_modified";
    room.furniture[1].status = "deleted";

    const request = room.furniture.map((item) => toFurniturePositionRequest(room, item));

    expect(request.map((item) => item.id)).toEqual(["bed-1", "desk-1"]);
    expect(request[0]).toEqual({
      id: "bed-1",
      position: { x: 1.2, z: 1.5 },
      rotation: 270,
      status: "USER_MODIFIED",
    });
    expect(request[1].status).toBe("DELETED");
  });

  it("blocks confirming an old editor draft with a specific message when the layout has a collision", async () => {
    const room = createRoom();
    const storage = selectedRoomStorage(room);
    saveDraftSession(storage, 31, 10);
    const api = fakeApi();
    const invalid = {
      ...response(31, false, 10),
      validationResult: {
        collisionFree: false,
        boundaryValid: true,
        doorClearance: true,
        windowClearance: true,
        pathSecured: true,
        warnings: ["가구 충돌이 감지되었습니다."],
        issues: [{
          furnitureId: "bed-1",
          otherFurnitureId: "desk-1",
          type: "BODY_COLLISION" as const,
          severity: "ERROR" as const,
          message: "가구가 서로 겹칩니다.",
        }],
      },
    };

    // Moving past the editor ("다음 단계") is the one that must block, with a
    // message naming the actual problem.
    vi.mocked(api.updateLayout).mockResolvedValueOnce(invalid);
    await expect(persistActiveEditorLayout(storage, api)).rejects.toThrow(LayoutValidationBlockedError);
    vi.mocked(api.updateLayout).mockResolvedValueOnce(invalid);
    await expect(persistActiveEditorLayout(storage, api)).rejects.toThrow("가구끼리 겹쳐 있어요");

    // Confirming goes through the same persist step first, so it's blocked
    // before the backend's own confirm endpoint is ever called.
    vi.mocked(api.updateLayout).mockResolvedValueOnce(invalid);
    await expect(confirmActiveLayout(room, storage, api)).rejects.toThrow(LayoutValidationBlockedError);
    expect(api.confirmLayout).not.toHaveBeenCalled();
  });

  it("confirms only the active Draft and clears the editing session only after success", async () => {
    const room = createRoom();
    const storage = selectedRoomStorage(room);
    saveDraftSession(storage, 31, 10);
    const draft = response(31, false, 10);
    const api = fakeApi({ active: draft, saved: draft });

    await confirmActiveLayout(room, storage, api);

    expect(api.updateLayout).toHaveBeenCalledWith(31, expect.any(Object));
    expect(api.confirmLayout).toHaveBeenCalledWith(31);
    expect(readActiveLayoutEditingSession(storage)).toBeNull();

    saveDraftSession(storage, 32, 10);
    vi.mocked(api.updateLayout).mockResolvedValueOnce(response(32, false, 10));
    vi.mocked(api.confirmLayout).mockRejectedValueOnce(new Error("confirm failed"));
    await expect(confirmActiveLayout(room, storage, api)).rejects.toThrow("confirm failed");
    expect(readActiveLayoutEditingSession(storage)?.activeLayoutId).toBe(32);
  });

  it("blocks update and confirm while the current setup owns a FAILED recommendation", async () => {
    const room = createRoom();
    const storage = selectedRoomStorage(room);
    const browser = setupBrowserStorage(room.id, 1, "failed-confirm-setup");
    saveDraftSession(storage, 31, 10);
    const api = fakeApi({ active: response(31, false, 10) });
    // What the old recommendation page left behind in this tab.
    browser.setItem("roomfit:recommendationResult", JSON.stringify({
      version: 1,
      sessionId: "failed-confirm-setup",
      roomLayoutId: room.id,
      backendRoomId: 1,
      status: "FAILED",
      unplacedFurniture: [],
      message: "공간이 부족합니다.",
    }));

    await expect(confirmActiveLayout(room, storage, api, browser))
      .rejects.toBeInstanceOf(RecommendationFeasibilityError);
    expect(api.updateLayout).not.toHaveBeenCalled();
    expect(api.confirmLayout).not.toHaveBeenCalled();
    expect(readActiveLayoutEditingSession(storage)?.activeLayoutId).toBe(31);
  });
});

function selectedRoomStorage(room: RoomLayout, backendRoomId = 1): MemoryStorage {
  const storage = new MemoryStorage();
  selectRoom(storage, room, backendRoomId);
  storage.setItem("roomfit:selectedPurpose", "work");
  storage.setItem("roomfit:selectedStyle", "modern");
  storage.setItem("roomfit:selectedPalette", "gray");
  return storage;
}

function markConfirmed(storage: MemoryStorage, room: RoomLayout): void {
  storage.setItem("roomfit:confirmedLayoutsByRoomId", JSON.stringify({ [room.id]: room }));
}

function setupBrowserStorage(
  roomLayoutId: string,
  backendRoomId: number,
  sessionId: string,
  mode: "NEW" | "REEDIT" = "NEW",
): MemoryStorage {
  const storage = new MemoryStorage();
  storage.setItem("roomfit:roomSetupSession", JSON.stringify({
    version: 1,
    sessionId,
    roomLayoutId,
    backendRoomId,
    mode,
    createdAt: "2026-07-18T10:00:00.000Z",
  }));
  return storage;
}

function selectRoom(storage: MemoryStorage, room: RoomLayout, backendRoomId: number): void {
  storage.setItem("roomfit:selectedRoomId", room.id);
  storage.setItem("roomfit:backendRoomId", String(backendRoomId));
  storage.setItem("roomfit:selectedRoomLayout", JSON.stringify(room));
}

function saveDraftSession(
  storage: MemoryStorage,
  activeLayoutId: number,
  sourceLayoutId: number,
  roomLayoutId = "api-room-1",
  backendRoomId = 1,
): void {
  saveActiveLayoutEditingSession({
    roomLayoutId,
    backendRoomId,
    activeLayoutId,
    sourceLayoutId,
    editingMode: "REEDIT_DRAFT",
    confirmed: false,
  }, storage);
}

function createRoom(id = "api-room-1", x = -0.5, rotationY = 0): RoomLayout {
  return {
    id,
    name: "재편집 방",
    width: 4,
    depth: 3,
    walls: [],
    doors: [],
    windows: [],
    furniture: [
      furniture("bed-1", "bed", x, rotationY),
      furniture("desk-1", "desk", 0.7, 0),
    ],
  };
}

function furniture(id: string, category: Furniture["category"], x: number, rotationY: number): Furniture {
  return {
    id,
    name: id,
    category,
    productId: `${category}-product`,
    variantId: category === "desk" ? "desk-compact" : null,
    styleTags: ["minimal"],
    dimensions: { width: 0.5, depth: 0.5, height: 0.7 },
    position: { x, z: 0 },
    rotationY,
    color: "#fff",
    material: "wood",
    status: "user_modified",
    removable: true,
  };
}

function backendFurniture(x: number, rotationY: number): BackendFurnitureApiItem[] {
  return backendFurnitureFromRoom(createRoom("api-room-1", x, rotationY));
}

function backendFurnitureFromRoom(room: RoomLayout): BackendFurnitureApiItem[] {
  return room.furniture.map((item) => backendItem(
    item.id,
    item.category,
    item.position.x + room.width / 2,
    item.position.z + room.depth / 2,
    ((-item.rotationY * 180) / Math.PI + 360) % 360,
    item,
  ));
}

function backendItem(
  id: string,
  type: string,
  x: number,
  z: number,
  rotation: number,
  source?: Furniture,
): BackendFurnitureApiItem {
  return {
    id,
    type,
    label: source?.name ?? id,
    width: source?.dimensions.width ?? 0.25,
    depth: source?.dimensions.depth ?? 0.25,
    height: source?.dimensions.height ?? 1.4,
    position: { x, z },
    rotation,
    status: source?.status === "deleted" ? "DELETED" : "USER_MODIFIED",
    productId: source?.productId ?? null,
    variantId: source?.variantId ?? null,
    styleTags: source?.styleTags ?? [],
  };
}

function response(
  layoutId: number,
  confirmed: boolean,
  sourceLayoutId: number | null,
  items = backendFurniture(-0.5, 0),
  roomId = 1,
): LayoutResponse {
  return {
    layoutId,
    roomId,
    sourceLayoutId,
    confirmed,
    confirmedAt: confirmed ? "2026-07-18T10:00:00" : null,
    status: "SUCCESS",
    recommendedFurniture: items,
    scoreSummary: {
      collisionScore: 100,
      boundaryScore: 100,
      doorWindowScore: 100,
      pathScore: 100,
      goalScore: 100,
      styleScore: 100,
      totalScore: 100,
    },
    validationResult: {
      collisionFree: true,
      boundaryValid: true,
      doorClearance: true,
      windowClearance: true,
      pathSecured: true,
      warnings: [],
    },
  };
}

function fakeApi({
  room = createRoom(),
  latest = null,
  active = response(11, false, 10),
  saved = response(11, false, 10),
}: {
  room?: RoomLayout;
  latest?: LayoutResponse | null;
  active?: LayoutResponse;
  saved?: LayoutResponse;
} = {}): LayoutWorkflowApi {
  return {
    getRoomLayout: vi.fn().mockResolvedValue(room),
    getLayout: vi.fn().mockResolvedValue(active),
    getLatestConfirmedLayout: vi.fn().mockResolvedValue(latest),
    updateLayout: vi.fn().mockResolvedValue(saved),
    confirmLayout: vi.fn().mockResolvedValue({
      layoutId: saved.layoutId,
      confirmed: true,
      confirmedAt: "2026-07-18T11:00:00",
    }),
  };
}
