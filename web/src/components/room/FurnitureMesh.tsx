import { useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import FurnitureRenderer from "../furniture/FurnitureRenderer";
import type { Furniture, Vector2D } from "../../types";
import type { FurnitureColorThemeId } from "../../config/furnitureBehaviorPolicy";
import type { Vector3Tuple } from "../furniture/variants/types";
import { resolveFurnitureCollisionMode } from "../../config/furnitureBehaviorPolicy";
import { resolveFurnitureLocalFootprint } from "./furnitureBoundary";
import { localClearanceRects } from "../../geometry/clearance";
import { FootprintDecal } from "./FootprintDecal";
import { DRAG_THRESHOLD_PX, grabAreaSize, startsFurnitureDrag, usesTouch } from "../../config/touchInput";
import type { LiveIssueSeverity } from "../../geometry/liveValidation";

const ERROR_DECAL_COLOR = "#ef4444";
const WARNING_DECAL_COLOR = "#f97316";

interface FurnitureMeshProps {
  directDrag?: boolean;
  selectOnClick?: boolean;
  item: Furniture;
  isSelected: boolean;
  canTransform: boolean;
  showSelectionIndicator: boolean;
  onSelect: (id: string) => void;
  onMove: (id: string, position: Vector2D) => void;
  onMoveStart?: (id: string) => void;
  onMoveEnd?: (id: string) => void;
  preferredColorTone?: FurnitureColorThemeId | null;
  layoutPosition?: Vector3Tuple;
  layoutRotationY?: number;
  visualScale?: Vector3Tuple;
  /** Red floor decal on this item's own footprint — a body collision or out-of-bounds placement. */
  bodySeverity?: LiveIssueSeverity | null;
  /** Orange floor decals on the specific clearance zone(s) (front/left/right) another item is blocking. */
  warningZoneSides?: readonly ("front" | "left" | "right")[];
}

export function FurnitureMesh({
  item,
  selectOnClick = false,
  directDrag = false,
  isSelected,
  canTransform,
  showSelectionIndicator,
  onSelect,
  onMove,
  onMoveStart,
  onMoveEnd,
  preferredColorTone,
  layoutPosition,
  layoutRotationY,
  visualScale,
  bodySeverity,
  warningZoneSides,
}: FurnitureMeshProps) {
  const get = useThree(state => state.get);
  const dragging = useRef<{pointerId:number;threshold:number;x:number;y:number;offset:Vector2D;moved:boolean;stop:()=>void} | null>(null);
  const floorPoint = (event: ThreeEvent<PointerEvent>) => event.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),1),new THREE.Vector3());
  const moveEnd = useRef(onMoveEnd);
  useEffect(() => { moveEnd.current=onMoveEnd; });
  const startDrag = (event: ThreeEvent<PointerEvent>, point: THREE.Vector3) => {
    const {pointerId,pointerType}=event, touch=pointerType==="touch";
    const target=event.target as unknown as HTMLElement;
    const controls=get().controls as unknown as {enabled:boolean;enableRotate:boolean} | null;
    // A finger only pauses turning, so that the view still knows about it when a second one starts a pinch.
    const lock=touch ? "enableRotate" : "enabled", before=controls?.[lock];
    if (controls) controls[lock]=false;
    const stop=() => {
      dragging.current=null;
      window.removeEventListener("pointerdown",secondFinger,true);
      window.removeEventListener("pointercancel",cancelled,true);
      if (controls && before!==undefined) controls[lock]=before;
      target.releasePointerCapture(pointerId);
      moveEnd.current?.(item.id);
    };
    const secondFinger=(other: PointerEvent) => { if (other.pointerType==="touch" && other.pointerId!==pointerId) stop(); };
    // Not `onPointerCancel` on the mesh: react-three-fiber never calls it.
    const cancelled=(other: PointerEvent) => { if (other.pointerId===pointerId) stop(); };
    window.addEventListener("pointerdown",secondFinger,true);
    window.addEventListener("pointercancel",cancelled,true);
    target.setPointerCapture(pointerId);
    dragging.current={pointerId,threshold:touch ? DRAG_THRESHOLD_PX.touch : DRAG_THRESHOLD_PX.mouse,x:event.clientX,y:event.clientY,
      offset:{x:item.position.x-point.x,z:item.position.z-point.z},moved:false,stop};
  };
  useEffect(() => () => dragging.current?.stop(), []);
  const groupRef = useRef<THREE.Group>(null!);
  const floorOverlayOffset = resolveFurnitureCollisionMode(item.variantId, item.category) === "FLOOR_OVERLAY"
    ? 0.006
    : 0;
  const heightOffset = (layoutPosition?.[1] ?? item.dimensions.height / 2) + floorOverlayOffset;
  const positionX = layoutPosition?.[0] ?? item.position.x;
  const positionZ = layoutPosition?.[2] ?? item.position.z;
  const rotationY = layoutRotationY ?? item.rotationY;

  useEffect(() => {
    if (!groupRef.current) {
      return;
    }

    groupRef.current.position.set(positionX, heightOffset, positionZ);
    groupRef.current.rotation.y = rotationY;
  }, [heightOffset, positionX, positionZ, rotationY]);

  const handlePointerDown = (event: ThreeEvent<PointerEvent>) => {
    // A finger moves the selected piece even where another one is drawn in front of it.
    if (directDrag && event.pointerType === "touch" && !isSelected) return;
    event.stopPropagation();
    if (directDrag && canTransform && !dragging.current && startsFurnitureDrag(event, isSelected)) {
      const point=floorPoint(event);
      if (point) startDrag(event, point);
    }
    if (!selectOnClick) onSelect(item.id);
  };

  // Rendered as children of this already-rotated group, in the item's own
  // local (unrotated) frame — see FootprintDecal's doc comment.
  const floorDecalY = -heightOffset + 0.008;
  const localFootprint = resolveFurnitureLocalFootprint(item);
  const activeWarningZones = warningZoneSides && warningZoneSides.length > 0
    ? localClearanceRects(item).filter((rect) => warningZoneSides.includes(rect.side))
    : [];

  const meshGroup = (
    <group
      ref={groupRef}
      position={[positionX, heightOffset, positionZ]}
      rotation={[0, rotationY, 0]}
      onPointerDown={handlePointerDown}
      onPointerMove={directDrag ? event => {
        const drag=dragging.current;
        if (drag?.pointerId!==event.pointerId) return;
        event.stopPropagation();
        if (!drag.moved && Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<drag.threshold) return;
        const point=floorPoint(event);
        if (!point) return;
        if (!drag.moved) { drag.moved=true; onSelect(item.id); onMoveStart?.(item.id); }
        onMove(item.id,{x:point.x+drag.offset.x,z:point.z+drag.offset.z});
      } : undefined}
      onPointerUp={directDrag ? event => {
        if (dragging.current?.pointerId!==event.pointerId) return;
        event.stopPropagation();
        dragging.current.stop();
      } : undefined}
      onClick={selectOnClick ? event => {
        // The enlarged grab area is only for dragging. A tap goes on to whatever is really there.
        if (event.object.userData.grabArea) return;
        event.stopPropagation(); onSelect(item.id);
      } : undefined}
    >
      <FurnitureRenderer item={item} preferredColorTone={preferredColorTone} visualScale={visualScale ?? item.demoVisualScale} />
      {directDrag && isSelected && canTransform && usesTouch() && (
        <mesh visible={false} userData={{ grabArea: true }}>
          <boxGeometry args={grabAreaSize(item.dimensions, get().camera.zoom)} />
        </mesh>
      )}
      {isSelected && showSelectionIndicator && (
        <mesh position={[0, item.dimensions.height / 2 + 0.045, 0]}>
          <boxGeometry args={[item.dimensions.width + 0.1, 0.035, item.dimensions.depth + 0.1]} />
          <meshStandardMaterial color="#111111" transparent opacity={0.16} />
        </mesh>
      )}
      {bodySeverity === "ERROR" && (
        <FootprintDecal
          minX={localFootprint.minX}
          maxX={localFootprint.maxX}
          minZ={localFootprint.minZ}
          maxZ={localFootprint.maxZ}
          y={floorDecalY}
          color={ERROR_DECAL_COLOR}
          opacity={0.4}
        />
      )}
      {activeWarningZones.map((zone) => (
        <FootprintDecal
          key={zone.side}
          minX={zone.minX}
          maxX={zone.maxX}
          minZ={zone.minZ}
          maxZ={zone.maxZ}
          y={floorDecalY}
          color={WARNING_DECAL_COLOR}
          opacity={0.25}
        />
      ))}
    </group>
  );

  return meshGroup;
}
