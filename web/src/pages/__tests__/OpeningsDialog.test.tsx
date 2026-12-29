import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import OpeningsDialog from "../../components/rooms/OpeningsDialog";
import { createCustomRoom } from "../../config/customRoom";

function render(...openings: Parameters<typeof createCustomRoom>[0]["openings"] & object) {
  const made = createCustomRoom({ name: "방", width: "4", depth: "3", openings });
  if (!made.success) throw new Error(JSON.stringify(made.errors));
  return renderToStaticMarkup(<OpeningsDialog room={made.room.layout} onClose={vi.fn()} onSave={vi.fn()} />);
}

describe("openings dialog", () => {
  it("starts with the doors and windows the room has", () => {
    const markup = render({ id: "door-1", type: "door", wall: "south", start: "0.3", width: "0.8" });
    expect(markup).toContain('aria-label="위에서 본 방. 문 1"');
    expect(markup).toContain('value="0.3"');
    expect(markup).toMatch(/<option value="south" selected="">아래쪽 벽/);
    expect(markup).not.toContain('role="alert"');
  });

  it("lets a room without any get them", () => {
    const markup = render();
    expect(markup).toContain("문과 창문 없음");
    expect(markup).toContain("문 추가");
    expect(markup).toContain("창문 추가");
    expect(markup).toContain("문이 없으면");
  });
});
