import { describe, expect, it, vi } from "vitest";

import { apiClient } from "../client";
import { getLayout } from "../layouts";

describe("getLayout", () => {
  it("normalizes type aliases without losing product appearance metadata", async () => {
    const get = vi.spyOn(apiClient, "get").mockResolvedValue({
      data: {
        success: true,
        data: {
          layoutId: 12,
          recommendedFurniture: [{
            id: "bed-1",
            type: "BED",
            label: "침대",
            width: 1.4,
            depth: 2,
            height: 0.5,
            position: { x: 2.5, z: 1.5 },
            rotation: 0,
            status: "RECOMMENDED",
            productId: "bed-low-platform-01",
            variantId: "bed-low-platform",
            styleTags: ["minimal"],
          }],
        },
        error: null,
      },
    });
    try {
      const result = await getLayout(12);
      expect(get).toHaveBeenCalledWith("/api/layouts/12");
      expect(result.recommendedFurniture[0]).toMatchObject({
        type: "bed",
        productId: "bed-low-platform-01",
        variantId: "bed-low-platform",
        styleTags: ["minimal"],
      });
    } finally {
      get.mockRestore();
    }
  });
});
