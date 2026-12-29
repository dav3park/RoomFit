import type { UnplacedFurniture } from "../api/layouts";

const RECOMMENDATION_RESULT_KEY = "roomfit:recommendationResult";
const RESULT_VERSION = 1;

type ResultStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface RecommendationResultOwner {
  sessionId: string;
  roomLayoutId: string;
  backendRoomId: number;
}

export interface RecommendationResultNotice {
  status: "PARTIAL_SUCCESS" | "FAILED";
  requestedFurnitureCount?: number;
  placedFurnitureCount?: number;
  unplacedFurniture: UnplacedFurniture[];
  warningCode?: string;
  message: string;
}

interface PersistedRecommendationResult extends RecommendationResultNotice, RecommendationResultOwner {
  version: 1;
}

export class RecommendationFeasibilityError extends Error {
  readonly notice: RecommendationResultNotice;

  constructor(notice: RecommendationResultNotice) {
    super(notice.message);
    this.name = "RecommendationFeasibilityError";
    this.notice = notice;
  }
}

export function readRecommendationResult(
  owner: RecommendationResultOwner | null,
  storage: ResultStorage = sessionStorage,
): RecommendationResultNotice | null {
  if (!owner) return null;

  try {
    const raw = storage.getItem(RECOMMENDATION_RESULT_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isPersistedRecommendationResult(parsed)) return null;
    if (parsed.sessionId !== owner.sessionId
      || parsed.roomLayoutId !== owner.roomLayoutId
      || parsed.backendRoomId !== owner.backendRoomId) {
      return null;
    }
    return {
      status: parsed.status,
      requestedFurnitureCount: parsed.requestedFurnitureCount,
      placedFurnitureCount: parsed.placedFurnitureCount,
      unplacedFurniture: parsed.unplacedFurniture,
      warningCode: parsed.warningCode,
      message: parsed.message,
    };
  } catch {
    return null;
  }
}

function isPersistedRecommendationResult(value: unknown): value is PersistedRecommendationResult {
  if (!isRecord(value)
    || value.version !== RESULT_VERSION
    || typeof value.sessionId !== "string"
    || !value.sessionId
    || typeof value.roomLayoutId !== "string"
    || !value.roomLayoutId
    || !isPositiveInteger(value.backendRoomId)
    || !(value.status === "PARTIAL_SUCCESS" || value.status === "FAILED")
    || typeof value.message !== "string"
    || !Array.isArray(value.unplacedFurniture)) {
    return false;
  }

  return (value.requestedFurnitureCount === undefined || isNonNegativeInteger(value.requestedFurnitureCount))
    && (value.placedFurnitureCount === undefined || isNonNegativeInteger(value.placedFurnitureCount))
    && (value.warningCode === undefined || typeof value.warningCode === "string")
    && value.unplacedFurniture.every(isUnplacedFurniture);
}

function isUnplacedFurniture(value: unknown): value is UnplacedFurniture {
  return isRecord(value)
    && isNonNegativeInteger(value.requestIndex)
    && typeof value.furnitureType === "string"
    && Boolean(value.furnitureType)
    && typeof value.reasonCode === "string"
    && Boolean(value.reasonCode)
    && typeof value.message === "string"
    && (value.productId === undefined || value.productId === null || typeof value.productId === "string")
    && (value.variantId === undefined || value.variantId === null || typeof value.variantId === "string");
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
