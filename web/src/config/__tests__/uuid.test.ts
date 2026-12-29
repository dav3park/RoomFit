import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeClientId } from "../clientScope";
import { createUuid } from "../uuid";

afterEach(() => vi.unstubAllGlobals());

describe("createUuid", () => {
  it("makes a valid version 4 id when the page is not on https", () => {
    const { crypto } = globalThis;
    vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });

    const ids = Array.from({ length: 50 }, createUuid);

    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(normalizeClientId(id)).toBe(id);
    }
    expect(new Set(ids).size).toBe(ids.length);
  });
});
