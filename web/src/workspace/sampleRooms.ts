import { sampleRoom } from '../mock/sampleRoom';
import { sampleRoomLayouts } from '../mock/interiorPlacementMock';
import type { RoomLayout } from '../types';

export const SAMPLE_ROOMS = [...sampleRoomLayouts, sampleRoom];

/** What the workspace demo was left with. Browsers hold drafts under this key. */
const DRAFT_KEY = 'roomfit:workspaceDemoDraft';

export function saveDemoDraft(room: RoomLayout) {
  localStorage.setItem(DRAFT_KEY, JSON.stringify(room));
}

export function readDemoDraft(): RoomLayout | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    const room = raw ? JSON.parse(raw) as RoomLayout : null;
    return room && Array.isArray(room.furniture) && Array.isArray(room.walls) && SAMPLE_ROOMS.some(sample => sample.id === room.id) ? room : null;
  } catch { return null; }
}
