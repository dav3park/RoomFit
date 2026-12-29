import { describe, expect, it } from 'vitest';
import { addProduct, copyRoom, furnitureDimensionRangeMm, resizeFurniture, CATALOG_PRODUCTS } from '../furnitureEditing';
import { SAMPLE_ROOMS } from '../sampleRooms';

describe('furniture editing', () => {
  it('adds catalog metadata without modifying the original room', () => {
    const original = copyRoom(SAMPLE_ROOMS[0]);
    const snapshot = JSON.stringify(original);
    const next = addProduct(original, CATALOG_PRODUCTS[0]);
    expect(JSON.stringify(original)).toBe(snapshot);
    expect(next.furniture).toHaveLength(original.furniture.length + 1);
    expect(next.furniture.at(-1)?.variantId).toBe(CATALOG_PRODUCTS[0].variantId);
  });
  it('retains original correction limits and variant scale after autosave/reload', () => {
    const room = copyRoom(SAMPLE_ROOMS[0]);
    const product = CATALOG_PRODUCTS.find(item => item.furnitureType === 'wardrobe')!;
    const item = addProduct(room, product).furniture.at(-1)!;
    const resized = resizeFurniture(room, item, product.dimensions, 'width', .05);
    const restored = JSON.parse(JSON.stringify(resized));
    const afterReload = resizeFurniture(room, restored, restored.dimensions, 'width', 100);
    expect(afterReload.resizeBaseDimensions).toEqual(product.dimensions);
    expect(afterReload.dimensions.width).toBe(furnitureDimensionRangeMm(product.dimensions.width).max / 1000);
    expect(afterReload.demoVisualScale?.[0]).toBeCloseTo(afterReload.dimensions.width / product.dimensions.width);
    expect(resizeFurniture(room, afterReload, afterReload.dimensions, 'width', -100).dimensions.width)
      .toBe(furnitureDimensionRangeMm(product.dimensions.width).min / 1000);
  });
  it('never creates zero or nonfinite dimensions, and uses whole millimeters', () => {
    const room = copyRoom(SAMPLE_ROOMS[0]);
    const item = room.furniture[0];
    expect(resizeFurniture(room, item, item.dimensions, 'width', NaN)).toBe(item);
    expect(resizeFurniture(room, item, item.dimensions, 'depth', Infinity)).toBe(item);
    expect(resizeFurniture(room, item, item.dimensions, 'width', -item.dimensions.width).dimensions.width).toBeGreaterThan(0);
    expect(furnitureDimensionRangeMm(.001)).toEqual({min: 1, max: 1});
    expect(furnitureDimensionRangeMm(.125)).toEqual({min: 107, max: 143});
  });
});
