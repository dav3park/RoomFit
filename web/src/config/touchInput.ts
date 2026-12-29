/** What a fingertip can hit reliably, in CSS pixels. */
export const TOUCH_TARGET_PX = 44;
/** Fingers wobble more than a mouse, so a tap must not turn into a drag. */
export const DRAG_THRESHOLD_PX = { mouse: 4, touch: 10 } as const;

/** True on phones and tablets. A laptop with a touch screen still counts as a mouse device. */
export function usesTouch(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
}

export interface PressedPointer {
  pointerType: string;
  isPrimary: boolean;
  button: number;
}

/**
 * Whether pressing on a piece of furniture starts moving it.
 *
 * On a phone the furniture fills most of the view, so a finger only moves the piece that was tapped first; everywhere
 * else it turns the view. A mouse can aim, so it moves any piece directly. The second finger of a pinch never moves one.
 */
export function startsFurnitureDrag(pointer: PressedPointer, isSelected: boolean): boolean {
  if (pointer.pointerType === "touch") return pointer.isPrimary && isSelected;
  return pointer.button === 0;
}

/** The size, in metres, that makes a small piece easy to grab without covering more of the room than needed. */
export function grabAreaSize(dimensions: { width: number; height: number; depth: number }, pixelsPerMetre: number): [number, number, number] {
  const smallest = pixelsPerMetre > 0 ? TOUCH_TARGET_PX / pixelsPerMetre : 0;
  return [dimensions.width, dimensions.height, dimensions.depth].map((side) => Math.max(side, smallest)) as [number, number, number];
}
