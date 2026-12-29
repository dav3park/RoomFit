import type { LayoutResponse } from "../api/layouts";
import type { RoomLayout } from "../types";

const ACTIVE_LAYOUT_SESSION_KEY = "roomfit:activeLayoutEditingSession";
const SESSION_VERSION = 2;

type SessionStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type LayoutEditingMode = "INITIAL_SETUP" | "REEDIT_DRAFT";

export interface ActiveLayoutEditingSession {
  version: 2;
  roomLayoutId: string;
  backendRoomId: number;
  activeLayoutId: number;
  sourceLayoutId: number | null;
  editingMode: LayoutEditingMode;
  confirmed: boolean;
  recommendationFingerprint?: string;
  updatedAt: string;
}

export interface LayoutNavigationState {
  roomId: number;
  roomLayoutId: string;
  sourceLayoutId: number | null;
  activeLayoutId: number | null;
  editingMode: LayoutEditingMode;
  layoutResponse?: LayoutResponse;
  roomLayout?: RoomLayout;
}

export function readActiveLayoutEditingSession(
  storage: SessionStorage = localStorage,
): ActiveLayoutEditingSession | null {
  const raw = storage.getItem(ACTIVE_LAYOUT_SESSION_KEY);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<ActiveLayoutEditingSession>;
    if (
      parsed.version !== SESSION_VERSION
      || typeof parsed.roomLayoutId !== "string"
      || !parsed.roomLayoutId
      || !isPositiveInteger(parsed.backendRoomId)
      || !isPositiveInteger(parsed.activeLayoutId)
      || !(parsed.sourceLayoutId === null || isPositiveInteger(parsed.sourceLayoutId))
      || !isLayoutEditingMode(parsed.editingMode)
      || typeof parsed.confirmed !== "boolean"
      || (parsed.recommendationFingerprint !== undefined
        && (typeof parsed.recommendationFingerprint !== "string" || !parsed.recommendationFingerprint))
      || typeof parsed.updatedAt !== "string"
      || Number.isNaN(Date.parse(parsed.updatedAt))
    ) {
      return null;
    }
    return parsed as ActiveLayoutEditingSession;
  } catch {
    return null;
  }
}

export function saveActiveLayoutEditingSession(
  session: Omit<ActiveLayoutEditingSession, "version" | "updatedAt">,
  storage: SessionStorage = localStorage,
): ActiveLayoutEditingSession {
  const next: ActiveLayoutEditingSession = {
    ...session,
    version: SESSION_VERSION,
    updatedAt: new Date().toISOString(),
  };
  storage.setItem(ACTIVE_LAYOUT_SESSION_KEY, JSON.stringify(next));
  return next;
}

export function saveLayoutResponseSession(
  roomLayoutId: string,
  response: LayoutResponse,
  storage: SessionStorage = localStorage,
  requestedMode?: LayoutEditingMode,
  recommendationFingerprint?: string,
): ActiveLayoutEditingSession {
  const existing = readActiveLayoutEditingSession(storage);
  const matchingExisting = existing?.roomLayoutId === roomLayoutId
    && existing.backendRoomId === response.roomId
    ? existing
    : null;
  const editingMode = requestedMode
    ?? matchingExisting?.editingMode
    ?? (response.sourceLayoutId === null ? "INITIAL_SETUP" : "REEDIT_DRAFT");
  const sourceLayoutId = editingMode === "REEDIT_DRAFT"
    ? matchingExisting?.sourceLayoutId ?? response.sourceLayoutId
    : null;
  const savedRecommendationFingerprint = editingMode === "INITIAL_SETUP"
    ? recommendationFingerprint ?? matchingExisting?.recommendationFingerprint
    : undefined;

  return saveActiveLayoutEditingSession({
    roomLayoutId,
    backendRoomId: response.roomId,
    activeLayoutId: response.layoutId,
    sourceLayoutId,
    editingMode,
    confirmed: response.confirmed,
    ...(savedRecommendationFingerprint
      ? { recommendationFingerprint: savedRecommendationFingerprint }
      : {}),
  }, storage);
}

export function clearActiveLayoutEditingSession(storage: SessionStorage = localStorage): void {
  storage.removeItem(ACTIVE_LAYOUT_SESSION_KEY);
}

export function isSessionForRoom(
  session: ActiveLayoutEditingSession | null,
  roomLayoutId: string,
  backendRoomId: number,
): session is ActiveLayoutEditingSession {
  return Boolean(
    session
    && session.roomLayoutId === roomLayoutId
    && session.backendRoomId === backendRoomId,
  );
}

export function createLayoutNavigationState(
  session: ActiveLayoutEditingSession,
  response?: LayoutResponse,
  roomLayout?: RoomLayout,
): LayoutNavigationState {
  return {
    roomId: session.backendRoomId,
    roomLayoutId: session.roomLayoutId,
    sourceLayoutId: session.sourceLayoutId,
    activeLayoutId: session.activeLayoutId,
    editingMode: session.editingMode,
    ...(response ? { layoutResponse: response } : {}),
    ...(roomLayout ? { roomLayout } : {}),
  };
}

export function createInitialSetupNavigationState(
  roomLayoutId: string,
  backendRoomId: number,
  roomLayout?: RoomLayout,
): LayoutNavigationState {
  return {
    roomId: backendRoomId,
    roomLayoutId,
    sourceLayoutId: null,
    activeLayoutId: null,
    editingMode: "INITIAL_SETUP",
    ...(roomLayout ? { roomLayout } : {}),
  };
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isLayoutEditingMode(value: unknown): value is LayoutEditingMode {
  return value === "INITIAL_SETUP" || value === "REEDIT_DRAFT";
}
