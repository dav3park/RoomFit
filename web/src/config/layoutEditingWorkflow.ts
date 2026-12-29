import {
  confirmLayout,
  getLatestConfirmedLayout,
  getLayout,
  updateLayout,
  type LayoutResponse,
  type LayoutValidationResult,
} from "../api/layouts";
import { applyBackendFurnitureToLayout, getRoomById } from "../api/rooms";
import type { RoomLayout } from "../types";
import {
  clearActiveLayoutEditingSession,
  createInitialSetupNavigationState,
  createLayoutNavigationState,
  isSessionForRoom,
  readActiveLayoutEditingSession,
  saveLayoutResponseSession,
  type LayoutNavigationState,
} from "./layoutEditingSession";
import { readRecommendationResult, RecommendationFeasibilityError } from "./recommendationResult";
import { clearConfirmedLayout, hasConfirmedLayout } from "./confirmedLayouts";
import { bindRoomToSetupSession, readRoomSetupSession } from "./roomSetupSession";
import { getActiveRequestClientId } from "./clientScope";

type WorkflowStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface LayoutWorkflowApi {
  getRoomLayout: (roomId: number) => Promise<RoomLayout>;
  getLayout: typeof getLayout;
  getLatestConfirmedLayout: typeof getLatestConfirmedLayout;
  updateLayout: typeof updateLayout;
  confirmLayout: typeof confirmLayout;
}

const defaultApi: LayoutWorkflowApi = {
  getRoomLayout: async (roomId) => (await getRoomById(roomId)).layout,
  getLayout,
  getLatestConfirmedLayout,
  updateLayout,
  confirmLayout,
};

interface EditorPersistenceOwner {
  roomLayoutId: string;
  backendRoomId: number;
  activeLayoutId: number;
  clientId: string | null;
}

export async function loadManagedFurnitureLayout(
  room: RoomLayout,
  backendRoomId: number,
  storage: WorkflowStorage = localStorage,
  api: LayoutWorkflowApi = defaultApi,
  browserSession: WorkflowStorage | null = defaultBrowserSession(),
): Promise<RoomLayout | null> {
  const session = readActiveLayoutEditingSession(storage);
  if (isSessionForRoom(session, room.id, backendRoomId) && !session.confirmed) {
    const response = await api.getLayout(session.activeLayoutId);
    assertLayoutOwner(response, backendRoomId);
    saveLayoutResponseSession(room.id, response, storage, session.editingMode);
    const restored = applyBackendFurnitureToLayout(room, response.recommendedFurniture);
    persistActiveDraftMirror(restored, storage);
    return restored;
  }

  if (!isConfirmedReedit(room.id, backendRoomId, storage, browserSession)) {
    return loadRoomDetailForInitialSetup(room, backendRoomId, storage, api, browserSession);
  }

  const response = await api.getLatestConfirmedLayout(backendRoomId);

  if (!response) {
    return loadRoomDetailForInitialSetup(room, backendRoomId, storage, api, browserSession, true);
  }
  assertLayoutOwner(response, backendRoomId);
  if (!response.confirmed) {
    saveLayoutResponseSession(room.id, response, storage, session?.editingMode);
  }
  const restored = applyBackendFurnitureToLayout(room, response.recommendedFurniture);
  if (!response.confirmed) {
    persistActiveDraftMirror(restored, storage);
  }
  return restored;
}

export async function refreshActiveDraftNavigationState(
  storage: WorkflowStorage = localStorage,
  api: LayoutWorkflowApi = defaultApi,
): Promise<LayoutNavigationState | null> {
  const room = readSelectedRoomLayout(storage);
  const backendRoomId = parseBackendRoomId(storage.getItem("roomfit:backendRoomId"));
  if (!room || backendRoomId === null) return null;

  const session = readActiveLayoutEditingSession(storage);
  if (!isSessionForRoom(session, room.id, backendRoomId) || session.confirmed) {
    return createInitialSetupNavigationState(room.id, backendRoomId, room);
  }

  const response = await api.getLayout(session.activeLayoutId);
  assertActiveDraftResponse(response, session.activeLayoutId, backendRoomId);
  const restored = applyBackendFurnitureToLayout(room, response.recommendedFurniture);
  persistActiveDraftMirror(restored, storage);
  const savedSession = saveLayoutResponseSession(room.id, response, storage, session.editingMode);
  return createLayoutNavigationState(savedSession, response, restored);
}

/** Saves a draft left by the old editor page, which this browser may still hold. */
export async function persistActiveEditorLayout(
  storage: WorkflowStorage = localStorage,
  api: LayoutWorkflowApi = defaultApi,
  browserSession: WorkflowStorage | null = defaultBrowserSession(),
): Promise<LayoutNavigationState | null> {
  const room = readSelectedRoomLayout(storage);
  if (!room) return null;
  const owner = readEditorPersistenceOwner(room, storage, browserSession);
  if (!owner) return null;

  return persistEditorLayoutNow(room, owner, storage, api, browserSession);
}

async function persistEditorLayoutNow(
  room: RoomLayout,
  owner: EditorPersistenceOwner,
  storage: WorkflowStorage,
  api: LayoutWorkflowApi,
  browserSession: WorkflowStorage | null,
): Promise<LayoutNavigationState | null> {
  if (!isEditorPersistenceOwnerCurrent(owner, storage, browserSession)) return null;
  assertRecommendationCanBeConfirmed(room, storage, browserSession);

  const saved = await api.updateLayout(owner.activeLayoutId, room);
  assertActiveDraftResponse(saved, owner.activeLayoutId, owner.backendRoomId);
  assertLayoutIsConfirmable(saved.validationResult);
  if (!isEditorPersistenceOwnerCurrent(owner, storage, browserSession)) return null;

  const savedRoom = applyBackendFurnitureToLayout(room, saved.recommendedFurniture);
  persistActiveDraftMirror(savedRoom, storage);
  const session = readActiveLayoutEditingSession(storage);
  const savedSession = saveLayoutResponseSession(room.id, saved, storage, session?.editingMode);
  return createLayoutNavigationState(savedSession, saved, savedRoom);
}

function readEditorPersistenceOwner(
  room: RoomLayout,
  storage: WorkflowStorage,
  browserSession: WorkflowStorage | null,
): EditorPersistenceOwner | null {
  const backendRoomId = parseBackendRoomId(storage.getItem("roomfit:backendRoomId"));
  const session = readActiveLayoutEditingSession(storage);
  if (backendRoomId === null
    || !isSessionForRoom(session, room.id, backendRoomId)
    || session.confirmed) {
    return null;
  }

  return {
    roomLayoutId: room.id,
    backendRoomId,
    activeLayoutId: session.activeLayoutId,
    clientId: browserSession ? getActiveRequestClientId(storage, browserSession) : null,
  };
}

function isEditorPersistenceOwnerCurrent(
  owner: EditorPersistenceOwner,
  storage: WorkflowStorage,
  browserSession: WorkflowStorage | null,
): boolean {
  const selected = readSelectedRoomLayout(storage);
  const backendRoomId = parseBackendRoomId(storage.getItem("roomfit:backendRoomId"));
  const session = readActiveLayoutEditingSession(storage);
  const clientId = browserSession ? getActiveRequestClientId(storage, browserSession) : null;
  return selected?.id === owner.roomLayoutId
    && backendRoomId === owner.backendRoomId
    && isSessionForRoom(session, owner.roomLayoutId, owner.backendRoomId)
    && !session.confirmed
    && session.activeLayoutId === owner.activeLayoutId
    && clientId === owner.clientId;
}

export async function confirmActiveLayout(
  room: RoomLayout,
  storage: WorkflowStorage = localStorage,
  api: LayoutWorkflowApi = defaultApi,
  browserSession: WorkflowStorage | null = defaultBrowserSession(),
): Promise<RoomLayout> {
  const persisted = await persistActiveEditorLayout(storage, api, browserSession);
  const layoutToConfirm = persisted?.roomLayout ?? room;
  const backendRoomId = parseBackendRoomId(storage.getItem("roomfit:backendRoomId"));
  const session = readActiveLayoutEditingSession(storage);

  if (backendRoomId !== null && isSessionForRoom(session, room.id, backendRoomId)) {
    const response = await api.confirmLayout(session.activeLayoutId);
    if (!response.confirmed) {
      throw new Error("Backend did not confirm the active Draft layout.");
    }
    clearActiveLayoutEditingSession(storage);
  }

  return layoutToConfirm;
}

// ERROR-severity issue types — these are what block moving past the editor.
// ZONE_INTRUSION is WARNING-only (see ValidationService.java) and never
// appears here.
const BLOCKING_ISSUE_LABELS: Record<string, string> = {
  BODY_COLLISION: "가구끼리 겹쳐 있어요",
  OUT_OF_BOUNDS: "방 범위를 벗어난 가구가 있어요",
  DOOR_CLEARANCE: "문 앞 공간을 가리고 있어요",
  WINDOW_CLEARANCE: "창문 앞 공간을 가리고 있어요",
  PATH_BLOCKED: "이동 동선을 막고 있어요",
};

export class LayoutValidationBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LayoutValidationBlockedError";
  }
}

/**
 * 백엔드는 하드-invalid(충돌/경계/문/창/동선 중 하나라도 실패)한 레이아웃의
 * confirm 자체를 이미 거부하지만(INVALID_FURNITURE_POSITION), 그 전에 "다음
 * 단계"에서부터 왜 못 넘어가는지 구체적으로 알려주기 위한 선제 체크.
 */
function assertLayoutIsConfirmable(validationResult: LayoutValidationResult): void {
  const reasons = describeBlockingIssues(validationResult);
  if (reasons.length > 0) {
    throw new LayoutValidationBlockedError(
      `배치에 문제가 있어 다음 단계로 이동할 수 없어요: ${reasons.join(", ")}`,
    );
  }
}

function describeBlockingIssues(validationResult: LayoutValidationResult): string[] {
  if (validationResult.issues) {
    const errorTypes = new Set(
      validationResult.issues
        .filter((issue) => issue.severity === "ERROR")
        .map((issue) => issue.type),
    );
    return [...errorTypes].map((type) => BLOCKING_ISSUE_LABELS[type] ?? type);
  }

  // Older/mocked responses may not carry `issues` — fall back to the 5
  // summary booleans every LayoutValidationResult has always had.
  const reasons: string[] = [];
  if (!validationResult.collisionFree) reasons.push(BLOCKING_ISSUE_LABELS.BODY_COLLISION);
  if (!validationResult.boundaryValid) reasons.push(BLOCKING_ISSUE_LABELS.OUT_OF_BOUNDS);
  if (!validationResult.doorClearance) reasons.push(BLOCKING_ISSUE_LABELS.DOOR_CLEARANCE);
  if (!validationResult.windowClearance) reasons.push(BLOCKING_ISSUE_LABELS.WINDOW_CLEARANCE);
  if (!validationResult.pathSecured) reasons.push(BLOCKING_ISSUE_LABELS.PATH_BLOCKED);
  return reasons;
}

function assertRecommendationCanBeConfirmed(
  room: RoomLayout,
  storage: WorkflowStorage,
  browserSession: WorkflowStorage | null,
): void {
  if (!browserSession) return;
  const backendRoomId = parseBackendRoomId(storage.getItem("roomfit:backendRoomId"));
  const setup = readRoomSetupSession(browserSession);
  if (backendRoomId === null
    || !setup
    || setup.roomLayoutId !== room.id
    || setup.backendRoomId !== backendRoomId) {
    return;
  }

  const notice = readRecommendationResult({
    sessionId: setup.sessionId,
    roomLayoutId: room.id,
    backendRoomId,
  }, browserSession);
  if (notice?.status === "FAILED") {
    throw new RecommendationFeasibilityError(notice);
  }
}

function readSelectedRoomLayout(storage: WorkflowStorage): RoomLayout | null {
  return parseRoomLayout(storage.getItem("roomfit:selectedRoomLayout"));
}

function parseRoomLayout(raw: string | null): RoomLayout | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as RoomLayout;
    return parsed && typeof parsed.id === "string" && Array.isArray(parsed.furniture) ? parsed : null;
  } catch {
    return null;
  }
}

function persistActiveDraftMirror(room: RoomLayout, storage: WorkflowStorage): void {
  storage.setItem("roomfit:selectedRoomLayout", JSON.stringify(room));
}

function assertLayoutOwner(response: LayoutResponse, roomId: number): void {
  if (response.roomId !== roomId) {
    throw new Error("The Backend Layout belongs to a different Room.");
  }
}

function assertActiveDraftResponse(response: LayoutResponse, layoutId: number, roomId: number): void {
  if (response.layoutId !== layoutId || response.roomId !== roomId || response.confirmed) {
    throw new Error("The Backend response does not match the active Draft session.");
  }
}

function parseBackendRoomId(raw: string | null): number | null {
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function isConfirmedReedit(
  roomLayoutId: string,
  backendRoomId: number,
  storage: WorkflowStorage,
  browserSession: WorkflowStorage | null,
): boolean {
  if (!browserSession) return false;
  const setup = readRoomSetupSession(browserSession);
  return setup?.mode === "REEDIT"
    && setup.roomLayoutId === roomLayoutId
    && setup.backendRoomId === backendRoomId
    && hasConfirmedLayout(roomLayoutId, storage, getActiveRequestClientId(storage, browserSession));
}

async function loadRoomDetailForInitialSetup(
  room: RoomLayout,
  backendRoomId: number,
  storage: WorkflowStorage,
  api: LayoutWorkflowApi,
  browserSession: WorkflowStorage | null,
  clearStaleConfirmation = false,
): Promise<RoomLayout> {
  const backendRoom = await api.getRoomLayout(backendRoomId);
  if (backendRoom.id !== room.id) {
    throw new Error("Backend Room response does not match the selected Room.");
  }

  if (clearStaleConfirmation) {
    clearConfirmedLayout(room.id, storage);
  }
  clearActiveLayoutEditingSession(storage);
  recoverInitialSetupSession(room.id, backendRoomId, storage, browserSession);
  storage.setItem("roomfit:selectedRoomLayout", JSON.stringify(backendRoom));
  return backendRoom;
}

function recoverInitialSetupSession(
  roomLayoutId: string,
  backendRoomId: number,
  storage: WorkflowStorage,
  browserSession: WorkflowStorage | null,
): void {
  if (!browserSession) return;
  const setup = readRoomSetupSession(browserSession);
  if (setup?.roomLayoutId === roomLayoutId && setup.backendRoomId === backendRoomId && setup.mode !== "NEW") {
    bindRoomToSetupSession(roomLayoutId, backendRoomId, "NEW", storage, browserSession);
  }
}

function defaultBrowserSession(): WorkflowStorage | null {
  return typeof sessionStorage === "undefined" ? null : sessionStorage;
}
