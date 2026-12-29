import { describe, expect, it } from "vitest";
import { normalizeBackendRoomId } from "../backendRoomId";

describe("normalizeBackendRoomId", () => {
  it("rejects invalid Backend room IDs instead of falling back to room 1", () => {
    expect(normalizeBackendRoomId("42")).toBe(42);
    expect(normalizeBackendRoomId(7)).toBe(7);
    for (const invalid of [null, undefined, "", "0", "01", "-1", "1.5", "abc", 0, -1, 1.5, NaN]) {
      expect(normalizeBackendRoomId(invalid)).toBeNull();
    }
  });
});
