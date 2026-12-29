import { RoundedBox } from "@react-three/drei";
import Material from "../materials/Material";
import { normalizeFixtureType } from "../../config/fixtureType";
import type { FurnitureRenderProps } from "./furnitureTheme";

// RoomPlan이 잡은 고정설비(싱크대·냉장고·상부장 등). 상품이 아니라 방의 일부라서 테마 색을
// 따르지 않고 실제 설비처럼 무채색으로 그린다. 그룹 원점은 설비 중심이고 앞면은 +Z.
const BODY = "#e4e6e8";
const COUNTER = "#bfc3c7";
const DARK = "#3a3d40";
const METAL = "#a7adb3";
/** 조리대 상판 두께 */
const WORKTOP_THICKNESS = 0.025;

function safeRadius(dims: number[], desired: number): number {
  return Math.min(desired, Math.min(...dims) * 0.35);
}

export default function Fixture({ item }: FurnitureRenderProps) {
  const { width, height, depth } = item.dimensions;
  const type = normalizeFixtureType(item.sourceType) ?? "sink";
  const front = depth / 2 + 0.004;

  const shell = (color = BODY, shellHeight = height) => {
    const size: [number, number, number] = [width, shellHeight, depth];
    return (
      <RoundedBox args={size} radius={safeRadius(size, 0.02)} smoothness={3} castShadow receiveShadow>
        <Material type="white" color={color} roughness={0.55} />
      </RoundedBox>
    );
  };

  // 스캔한 높이는 조리대 윗면까지 잰 값이다. 상판을 그 위에 얹으면 거기 박힌 싱크대·가스레인지가 묻힌다.
  const worktop = Math.min(WORKTOP_THICKNESS, height / 2);
  const withWorktop = (color: string | undefined, overhang: number) => (
    <>
      <group position={[0, -worktop / 2, 0]}>{shell(color, height - worktop)}</group>
      <mesh position={[0, height / 2 - worktop / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[width + overhang, worktop, depth + overhang]} />
        <Material type="white" color={COUNTER} roughness={0.35} />
      </mesh>
    </>
  );

  // 조리대에 박힌 싱크대(mount=WALL로 떠 있음)는 아래 하부장이 몸체라 윗면만 그린다.
  if (item.mount === "WALL" && type === "sink") {
    return (
      <mesh position={[0, height / 2, 0]}>
        <boxGeometry args={[width, 0.008, depth]} />
        <Material type="metal" color={METAL} roughness={0.25} metalness={0.8} />
      </mesh>
    );
  }
  // 가스레인지는 조리대에 박혀 있기도 하고 얹혀 있기도 하다. 얹힌 만큼 몸체가 보여야 떠 보이지 않는다.
  if (item.mount === "WALL" && type === "stove") {
    return (
      <group>
        {/* 윗면보다 조금 작아야 스캔 오차로 하부장 옆이나 뒤로 비어져 나오지 않는다. */}
        <mesh castShadow>
          <boxGeometry args={[width - 0.02, height, depth - 0.02]} />
          <Material type="metal" color={METAL} roughness={0.35} metalness={0.6} />
        </mesh>
        <mesh position={[0, height / 2 + 0.004, 0]}>
          <boxGeometry args={[width, 0.008, depth]} />
          <Material type="glass" color={DARK} roughness={0.2} />
        </mesh>
      </group>
    );
  }

  switch (type) {
    case "sink":
      return (
        <group>
          {withWorktop(BODY, 0)}
          {/* 개수대 */}
          <mesh position={[0, height / 2 + 0.001, 0]}>
            <boxGeometry args={[Math.min(width * 0.45, 0.6), 0.004, depth * 0.6]} />
            <Material type="metal" color={METAL} roughness={0.25} metalness={0.8} />
          </mesh>
        </group>
      );
    case "stove":
    case "oven":
      return (
        <group>
          {shell()}
          <mesh position={[0, height / 2 + 0.005, 0]}>
            <boxGeometry args={[width * 0.92, 0.01, depth * 0.85]} />
            <Material type="glass" color={DARK} roughness={0.2} />
          </mesh>
          {type === "oven" && (
            <mesh position={[0, -height * 0.05, front]}>
              <boxGeometry args={[width * 0.8, height * 0.5, 0.006]} />
              <Material type="glass" color={DARK} roughness={0.2} />
            </mesh>
          )}
        </group>
      );
    case "refrigerator":
      return (
        <group>
          {shell("#eef0f1")}
          {/* 냉동/냉장 문 경계와 손잡이 */}
          <mesh position={[0, height * 0.18, front]}>
            <boxGeometry args={[width * 0.98, 0.008, 0.004]} />
            <Material type="metal" color={METAL} />
          </mesh>
          <mesh position={[width * 0.38, height * 0.05, front + 0.012]}>
            <boxGeometry args={[0.02, height * 0.3, 0.02]} />
            <Material type="metal" color={METAL} metalness={0.7} />
          </mesh>
        </group>
      );
    case "washer_dryer":
    case "dishwasher":
      return (
        <group>
          {shell()}
          {type === "washer_dryer" ? (
            <mesh position={[0, 0, front]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[Math.min(width, height) * 0.28, Math.min(width, height) * 0.28, 0.01, 32]} />
              <Material type="glass" color={DARK} roughness={0.15} />
            </mesh>
          ) : (
            <mesh position={[0, height * 0.4, front]}>
              <boxGeometry args={[width * 0.9, 0.04, 0.004]} />
              <Material type="metal" color={METAL} />
            </mesh>
          )}
        </group>
      );
    case "base_cabinet":
      return <group>{withWorktop("#ece8e1", 0.02)}</group>;
    case "upper_cabinet":
      return (
        <group>
          {shell("#ece8e1")}
          {width > 0.6 && (
            <mesh position={[0, 0, front]}>
              <boxGeometry args={[0.006, height * 0.92, 0.004]} />
              <Material type="white" color="#c9c3b8" />
            </mesh>
          )}
        </group>
      );
    default:
      // 변기·욕조·벽난로·계단 등은 형태 차이가 커서 공간만 차지하는 박스로 표시한다.
      return shell();
  }
}
