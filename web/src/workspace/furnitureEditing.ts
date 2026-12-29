import catalog from '../data/furniture/catalog.json';
import { createUuid } from '../config/uuid';
import { findFreePlacement } from '../geometry/placement';
import { resizeFurnitureInsideRoom } from '../components/room/furnitureBoundary';
import type { Furniture, RoomLayout, Size3D } from '../types';

export type FurnitureProduct = (typeof catalog.products)[number];
export const CATALOG_PRODUCTS = catalog.products;

export function copyRoom(room: RoomLayout): RoomLayout {
  return structuredClone(room);
}

export function addProduct(room: RoomLayout, product: FurnitureProduct): RoomLayout {
  const category: Furniture['category'] = product.furnitureType === 'bed' || product.furnitureType === 'sofa_bed' ? 'bed'
    : ['desk', 'multi_table', 'side_table'].includes(product.furnitureType) ? 'desk'
    : ['desk_chair', 'sofa'].includes(product.furnitureType) ? 'chair'
    : product.furnitureType === 'rug' ? 'rug' : product.furnitureType === 'mood_lamp' ? 'lighting' : 'cabinet';
  const item: Furniture = {
    // Saved layouts hold ids like this one.
    id: `demo-${product.productId}-${createUuid()}`, name: product.label, category,
    sourceType: product.furnitureType, productId: product.productId, variantId: product.variantId,
    styleTags: product.styleTags, dimensions: { ...product.dimensions },
    position: findFreePlacement(room, product.dimensions, product.variantId, room.furniture),
    rotationY: 0, color: '#c7b299', material: 'wood', status: 'user_modified', removable: true,
  };
  return { ...room, furniture: [...room.furniture, item] };
}

export function furnitureDimensionRangeMm(base: number) {
  const min = Math.max(1, Math.ceil(base * 850 - 1e-7));
  return { min, max: Math.max(min, Math.floor(base * 1150 + 1e-7)) };
}

// Local-only resizing; keep rendered variants and validation footprints in the same scale.
export function resizeFurniture(room: RoomLayout, item: Furniture, base: Size3D, axis: 'width'|'depth', delta: number): Furniture {
  if (!Number.isFinite(delta)) return item;
  const original = item.resizeBaseDimensions ?? base;
  const { min, max } = furnitureDimensionRangeMm(original[axis]);
  const dimensions={...item.dimensions,[axis]:Math.min(max,Math.max(min,Math.round((item.dimensions[axis]+delta)*1000)))/1000};
  const scaled={...item,dimensions,resizeBaseDimensions:{...original},demoVisualScale:item.variantId ? [dimensions.width/original.width,1,dimensions.depth/original.depth] as [number,number,number] : undefined};
  return resizeFurnitureInsideRoom(room,scaled,dimensions);
}
