import { describe, expect, it } from "vitest";
import { grabAreaSize, startsFurnitureDrag, TOUCH_TARGET_PX } from "../touchInput";

const finger = { pointerType: "touch", isPrimary: true, button: 0 };
const mouse = { pointerType: "mouse", isPrimary: true, button: 0 };

describe("startsFurnitureDrag", () => {
  it("moves furniture with a finger only after it was selected", () => {
    expect(startsFurnitureDrag(finger, false)).toBe(false);
    expect(startsFurnitureDrag(finger, true)).toBe(true);
  });
  it("leaves the second finger of a pinch to the view", () => {
    expect(startsFurnitureDrag({ ...finger, isPrimary: false }, true)).toBe(false);
  });
  it("lets a mouse move any piece directly, with the left button only", () => {
    expect(startsFurnitureDrag(mouse, false)).toBe(true);
    expect(startsFurnitureDrag({ ...mouse, button: 2 }, true)).toBe(false);
  });
});

describe("grabAreaSize", () => {
  it("makes a small piece as large as a fingertip and leaves a large one alone", () => {
    const [width, height, depth] = grabAreaSize({ width: 0.3, height: 1.5, depth: 2 }, 50);
    expect(width * 50).toBe(TOUCH_TARGET_PX);
    expect([height, depth]).toEqual([1.5, 2]);
  });
  it("falls back to the real size without a usable zoom", () => {
    expect(grabAreaSize({ width: 0.3, height: 0.4, depth: 0.5 }, 0)).toEqual([0.3, 0.4, 0.5]);
  });
});
