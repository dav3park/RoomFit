import { describe, expect, it } from "vitest";

import { CANONICAL_FURNITURE_TYPES } from "../canonicalFurnitureType";
import { FURNITURE_SELECTION_ITEMS } from "../furnitureSelectionCatalog";

describe("furniture selection catalog", () => {
  it("covers every canonical type exactly once", () => {
    expect(FURNITURE_SELECTION_ITEMS).toHaveLength(21);
    expect(new Set(FURNITURE_SELECTION_ITEMS.map((item) => item.canonicalType))).toEqual(
      new Set(CANONICAL_FURNITURE_TYPES),
    );
  });

  it("keeps bookshelf and partition_shelf in separate UI groups", () => {
    const byType = new Map(FURNITURE_SELECTION_ITEMS.map((item) => [item.canonicalType, item]));
    expect(byType.get("bookshelf")).toMatchObject({
      category: "책장 / 오픈 선반",
      name: "책장 / 오픈 선반",
    });
    expect(byType.get("partition_shelf")).toMatchObject({
      category: "파티션",
      name: "파티션",
    });
    expect(byType.get("bookshelf")?.category)
      .not.toBe(byType.get("partition_shelf")?.category);
  });
});
