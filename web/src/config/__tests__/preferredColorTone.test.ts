import { describe, expect, it } from "vitest";
import {
  isPreferredColorToneId,
  normalizePreferredColorToneId,
  PREFERRED_COLOR_TONE_OPTIONS,
} from "../preferredColorTone";

describe("preferredColorTone", () => {
  it("recognizes all eight persisted UI IDs", () => {
    const ids = PREFERRED_COLOR_TONE_OPTIONS.map(({ id }) => id);

    expect(ids).toEqual([
      "ivory",
      "beige",
      "gray",
      "brown",
      "green",
      "blue",
      "pink",
      "black",
    ]);
    expect(ids.every(isPreferredColorToneId)).toBe(true);
  });

  it("normalizes nullish, blank and unknown values to no selection", () => {
    for (const value of [null, undefined, "", "unknown", 1]) {
      expect(normalizePreferredColorToneId(value)).toBeNull();
    }
  });

  it("does not infer an ID from a label", () => {
    expect(isPreferredColorToneId("화이트 / 아이보리")).toBe(false);
    expect(isPreferredColorToneId("white-ivory")).toBe(false);
  });
});
