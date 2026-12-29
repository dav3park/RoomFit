import { isAxiosError } from "axios";

import { apiClient } from "./client";
import {
  normalizeBackendFurnitureApiItems,
  type BackendFurnitureApiItem,
} from "./rooms";
import type { Furniture, RoomLayout } from "../types";

interface ApiResponse<T> {
  success: boolean;
  data: T;
  error?: {
    code: string;
    message: string;
  } | null;
}

export interface ScoreSummary {
  collisionScore: number;
  boundaryScore: number;
  doorWindowScore: number;
  pathScore: number;
  goalScore: number;
  styleScore: number;
  totalScore: number;
}

export type LayoutValidationIssueType =
  | "INSTALLATION_INVALID"
  | "BODY_COLLISION"
  | "OUT_OF_BOUNDS"
  | "DOOR_CLEARANCE"
  | "WINDOW_CLEARANCE"
  | "PATH_BLOCKED"
  | "ZONE_INTRUSION";

export interface LayoutValidationIssue {
  furnitureId: string;
  otherFurnitureId: string | null;
  type: LayoutValidationIssueType;
  severity: "ERROR" | "WARNING";
  message: string;
}

export interface LayoutValidationResult {
  collisionFree: boolean;
  boundaryValid: boolean;
  doorClearance: boolean;
  windowClearance: boolean;
  pathSecured: boolean;
  warnings: string[];
  // Optional: absent on older/mocked responses. ERROR-severity entries are
  // what block confirming (see layoutEditingWorkflow.ts's
  // assertLayoutIsConfirmable); WARNING (ZONE_INTRUSION) never blocks.
  issues?: LayoutValidationIssue[];
}

export interface InterpretedIntent {
  source?: "LLM" | "RULE_BASED" | string;
  rawIntent?: string;
  targetFurniture?: string;
  deskMinWidth?: number;
  constraints?: Record<string, unknown>;
  fallbackUsed?: boolean;
}

export interface LayoutResponse {
  layoutId: number;
  roomId: number;
  sourceLayoutId: number | null;
  confirmed: boolean;
  confirmedAt: string | null;
  status: string;
  recommendedFurniture: BackendFurnitureApiItem[];
  scoreSummary: ScoreSummary;
  validationResult: LayoutValidationResult;
  interpretedIntent?: InterpretedIntent;
  recommendationStatus?: RecommendationStatus;
  requestedFurnitureCount?: number;
  placedFurnitureCount?: number;
  unplacedFurniture?: UnplacedFurniture[];
  warningCode?: string;
  message?: string;
}

export type RecommendationStatus = "SUCCESS" | "PARTIAL_SUCCESS" | "FAILED";

export interface UnplacedFurniture {
  requestIndex: number;
  furnitureType: string;
  productId?: string | null;
  variantId?: string | null;
  reasonCode: string;
  message: string;
}

export interface ConfirmResponse {
  layoutId: number;
  confirmed: boolean;
  confirmedAt: string;
}

export async function getLayout(layoutId: number): Promise<LayoutResponse> {
  const response = await apiClient.get<ApiResponse<LayoutResponse>>(`/api/layouts/${layoutId}`);
  return normalizeLayoutResponse(response.data.data);
}

export async function getLatestConfirmedLayout(roomId: number): Promise<LayoutResponse | null> {
  try {
    const response = await apiClient.get<ApiResponse<LayoutResponse>>(
      `/api/layouts/rooms/${roomId}/confirmed/latest`,
    );
    return normalizeLayoutResponse(response.data.data);
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 404) {
      return null;
    }
    throw error;
  }
}

export async function updateLayout(layoutId: number, room: RoomLayout): Promise<LayoutResponse> {
  const response = await apiClient.put<ApiResponse<LayoutResponse>>(`/api/layouts/${layoutId}`, {
    furniture: room.furniture.map((item) => toFurniturePositionRequest(room, item)),
  });
  return normalizeLayoutResponse(response.data.data);
}

export async function confirmLayout(layoutId: number): Promise<ConfirmResponse> {
  const response = await apiClient.post<ApiResponse<ConfirmResponse>>(`/api/layouts/${layoutId}/confirm`);
  return response.data.data;
}

export function toFurniturePositionRequest(room: RoomLayout, item: Furniture) {
  return {
    id: item.id,
    position: {
      x: item.position.x + room.width / 2,
      z: item.position.z + room.depth / 2,
    },
    rotation: normalizeDegrees((-item.rotationY * 180) / Math.PI),
    status: toFurnitureStatusApiValue(item.status),
  };
}

function toFurnitureStatusApiValue(status: Furniture["status"]): string {
  const values: Record<Furniture["status"], string> = {
    existing: "EXISTING",
    recommended: "RECOMMENDED",
    user_modified: "USER_MODIFIED",
    deleted: "DELETED",
  };
  return values[status];
}

function normalizeDegrees(value: number): number {
  return ((value % 360) + 360) % 360;
}

function normalizeLayoutResponse(response: LayoutResponse): LayoutResponse {
  return {
    ...response,
    recommendedFurniture: normalizeBackendFurnitureApiItems(response.recommendedFurniture),
  };
}
