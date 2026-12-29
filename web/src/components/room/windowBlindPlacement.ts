import { getFurnitureBehaviorPolicy } from "../../config/furnitureBehaviorPolicy";
import type { Furniture } from "../../types";

export function isWindowAnchoredFurniture(item: Furniture): boolean {
  return getFurnitureBehaviorPolicy(item.variantId)?.anchorMode === "WINDOW";
}
