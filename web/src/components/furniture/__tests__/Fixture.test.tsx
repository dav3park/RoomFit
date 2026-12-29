import { Children, isValidElement, type ReactElement } from "react";
import { describe, expect, it } from "vitest";

import type { Furniture } from "../../../types";
import Fixture from "../Fixture";

type Node = ReactElement<{ children?: ReactElement; position?: number[]; args?: number[] }>;

/** Bottom and top above the floor of every box that is drawn, in drawing order. */
function boxes(node: Node, middle: number): { bottom: number; top: number }[] {
  const y = middle + (node.props.position?.[1] ?? 0);
  const size = node.type === "boxGeometry" || typeof node.type !== "string" ? node.props.args?.[1] : undefined;
  return [
    ...(size === undefined ? [] : [{ bottom: y - size / 2, top: y + size / 2 }]),
    ...Children.toArray(node.props.children).flatMap((child) => isValidElement(child) ? boxes(child as Node, y) : []),
  ];
}
function draw(type: string, height: number, elevation?: number) {
  const item: Furniture = {
    id: type, name: type, category: "fixture", sourceType: type, dimensions: { width: 0.7, depth: 0.5, height },
    position: { x: 0, z: 0 }, rotationY: 0, color: "#ffffff", material: "white", status: "existing", removable: false,
    ...(elevation === undefined ? {} : { mount: "WALL" as const, elevation }),
  };
  return boxes(Fixture({ item }) as Node, (elevation ?? 0) + height / 2);
}
const topOf = (drawn: { top: number }[]) => Math.max(...drawn.map(({ top }) => top));

describe("kitchen fixtures from a scan", () => {
  it.each(["base_cabinet", "sink"])("keeps the worktop of a %s inside its measured height", (type) => {
    const drawn = draw(type, 0.88);
    expect(Math.min(...drawn.map(({ bottom }) => bottom))).toBeCloseTo(0);
    expect(topOf(drawn)).toBeCloseTo(0.88, 2);
  });

  // Heights from real scans: both end exactly at the top of the cabinet.
  it.each([["sink", 0.22, 0.64], ["stove", 0.05, 0.81]])("shows a %s set into the worktop", (type, height, elevation) => {
    const above = topOf(draw(type, height, elevation)) - topOf(draw("base_cabinet", 0.86));
    expect(above).toBeGreaterThan(0.002);
    expect(above).toBeLessThan(0.02);
  });

  it("draws a stove that stands on the worktop down to it", () => {
    const stove = draw("stove", 0.05, 0.88);
    expect(Math.min(...stove.map(({ bottom }) => bottom))).toBeCloseTo(0.88);
    expect(topOf(stove)).toBeGreaterThan(0.93);
  });
});
