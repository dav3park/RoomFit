import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import Navbar from "../Navbar";

const render = (path: string) => renderToStaticMarkup(
  <MemoryRouter initialEntries={[path]}><Navbar /></MemoryRouter>,
);

describe("Navbar steps", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("sessionStorage", memoryStorage());
  });

  it("starts from home without a way back", () => {
    expect(render("/")).toContain("시작하기");
    expect(render("/")).not.toContain("이전 단계");
  });

  it("goes both ways from room selection", () => {
    expect(render("/rooms")).toContain("이전 단계");
    expect(render("/rooms")).toContain("다음 단계");
  });

  it("leaves confirming to the button on the last page", () => {
    expect(render("/layout-confirm")).toContain("이전 단계");
    expect(render("/layout-confirm")).not.toContain("다음 단계");
  });
});

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}
