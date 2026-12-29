import type { RoomLayout } from "../types";

const studioBase: RoomLayout = {
  id: "studio-1r-sample",
  name: "화이트 1R 기본형",
  description: "처음 자취를 시작하는 학생에게 적합한 6.2m x 4.4m 원룸입니다.",
  width: 6.2,
  depth: 4.4,
  walls: [
    { id: "north", start: { x: -3.1, z: -2.2 }, end: { x: 3.1, z: -2.2 } },
    { id: "east", start: { x: 3.1, z: -2.2 }, end: { x: 3.1, z: 2.2 } },
    { id: "south", start: { x: 3.1, z: 2.2 }, end: { x: -3.1, z: 2.2 } },
    { id: "west", start: { x: -3.1, z: 2.2 }, end: { x: -3.1, z: -2.2 } },
  ],
  doors: [
    {
      id: "door-main",
      label: "현관",
      position: { x: -2.35, z: 2.18 },
      dimensions: { width: 1.0, depth: 0.22, height: 2.1 },
      rotationY: 0,
    },
  ],
  windows: [
    {
      id: "window-main",
      label: "창문",
      position: { x: 2.1, z: -2.18 },
      dimensions: { width: 1.8, depth: 0.18, height: 1.2 },
      rotationY: 0,
    },
  ],
  furniture: [
    {
      id: "existing-bed",
      name: "기존 침대",
      category: "bed",
      dimensions: { width: 2.0, depth: 1.25, height: 0.45 },
      position: { x: -1.75, z: -1.25 },
      rotationY: 0,
      color: "#f7f7f5",
      material: "fabric",
      status: "existing",
      removable: false,
    },
    {
      id: "existing-desk",
      name: "기존 책상",
      category: "desk",
      dimensions: { width: 1.25, depth: 0.62, height: 0.72 },
      position: { x: 1.85, z: 1.28 },
      rotationY: 0,
      color: "#c7b299",
      material: "wood",
      status: "existing",
      removable: true,
    },
  ],
};

export const sampleRoomLayouts: RoomLayout[] = [
  studioBase,
  {
    ...studioBase,
    id: "studio-long-window",
    name: "창가 긴 책상형",
    description: "창문 폭이 넓어 공부 공간을 창가에 두기 좋은 샘플입니다.",
    windows: [
      {
        ...studioBase.windows[0],
        position: { x: 1.2, z: -2.18 },
        dimensions: { width: 2.3, depth: 0.18, height: 1.2 },
      },
    ],
    furniture: studioBase.furniture.map((item) =>
      item.category === "desk" ? { ...item, position: { x: 2.05, z: 0.9 } } : item,
    ),
  },
  {
    ...studioBase,
    id: "studio-storage-focus",
    name: "수납 우선형",
    description: "침대 옆 수납 공간과 중앙 동선을 함께 확인하기 좋은 샘플입니다.",
    furniture: [
      ...studioBase.furniture,
      {
        id: "existing-cabinet",
        name: "기존 수납장",
        category: "cabinet",
        dimensions: { width: 0.8, depth: 0.42, height: 1.15 },
        position: { x: 2.45, z: 1.32 },
        rotationY: 0,
        color: "#f4f4f5",
        material: "white",
        status: "existing",
        removable: true,
      },
    ],
  },
];
