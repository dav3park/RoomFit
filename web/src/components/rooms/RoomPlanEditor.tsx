import { useEffect, useRef, type PointerEvent } from "react";

import {
  dragOpening,
  nameWalls,
  openingNames,
  wallLine,
  type OpeningForm,
  type OpeningSpan,
} from "../../config/wallOpenings";
import { floorContains } from "../../geometry/furnitureInstallation";
import type { RoomLayout, Vector2D } from "../../types";

export type PlanRoom = Pick<RoomLayout, "width" | "depth" | "walls">;

interface RoomPlanEditorProps {
  room: PlanRoom;
  openings: OpeningForm[];
  spans: Record<string, OpeningSpan>;
  errors: Record<string, string>;
  onMove(id: string, position: Pick<OpeningForm, "wall" | "start">): void;
}

/** Drawing units along the longer side, so lines and letters look the same for every room size. */
const SCALE = 100;
const MARGIN = 13;
const LABEL_DISTANCE = 6.5;
/** From the wall to the middle of its number, which is wider than it is high. */
const WALL_NUMBER_DISTANCE = { x: 7.5, y: 5 };

/** The room from above. Doors and windows can be dragged along and between the walls. */
export default function RoomPlanEditor({ room, openings, spans, errors, onMove }: RoomPlanEditorProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const draggingRef = useRef<string | null>(null);
  const { width, depth, walls } = room;
  const unit = SCALE / Math.max(width, depth);
  const halfWidth = width * unit / 2;
  const halfDepth = depth * unit / 2;
  const names = openingNames(openings);
  const wallNames = nameWalls(walls);

  // Without this a finger that starts on a door scrolls the dialog instead. `touch-action` does not work on parts
  // of an SVG, and React's own touch handlers cannot cancel scrolling.
  useEffect(() => {
    const svg = svgRef.current;
    const keepFromScrolling = (event: TouchEvent) => {
      if (event.target instanceof Element && event.target.closest("[data-opening]")) event.preventDefault();
    };
    svg?.addEventListener("touchstart", keepFromScrolling, { passive: false });
    return () => svg?.removeEventListener("touchstart", keepFromScrolling);
  }, []);

  const drag = (event: PointerEvent<SVGGElement>, opening: OpeningForm) => {
    const toDrawing = svgRef.current?.getScreenCTM()?.inverse();
    const span = spans[opening.id];
    if (draggingRef.current !== opening.id || !toDrawing || !span) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(toDrawing);
    const position = dragOpening({ x: point.x / unit, z: point.y / unit }, walls, span.width);
    if (position && (position.wall !== opening.wall || position.start !== opening.start)) onMove(opening.id, position);
  };

  return (
    <svg
      ref={svgRef}
      role="img"
      aria-label={`위에서 본 방. ${openings.map(({ id }) => names[id]).join(", ") || "문과 창문 없음"}`}
      viewBox={`${-halfWidth - MARGIN} ${-halfDepth - MARGIN} ${halfWidth * 2 + MARGIN * 2} ${halfDepth * 2 + MARGIN * 2}`}
      className="h-60 w-full select-none sm:h-80"
    >
      {/* Each wall closes its own strip of the floor, so walls that do not quite meet leave no hole. */}
      <polygon points={walls.flatMap(({ start, end }) => [start, end]).map(({ x, z }) => `${x * unit},${z * unit}`).join(" ")} fill="#ffffff" />
      {walls.map(({ id, start, end }) => (
        <line key={id} x1={start.x * unit} y1={start.z * unit} x2={end.x * unit} y2={end.z * unit} stroke="#141414" strokeWidth={2} strokeLinecap="square" />
      ))}
      <text textAnchor="middle" dominantBaseline="middle" fontSize={5} fontWeight={600} fill="#777777">{toCentimeters(width)}m × {toCentimeters(depth)}m</text>
      {openings.map((opening) => {
        const span = spans[opening.id];
        const wall = walls.find(({ id }) => id === opening.wall);
        if (!span || !wall) return null;
        const { from, along: reading, reversed } = wallLine(wall);
        const middle = span.start + span.width / 2;
        const center = { x: from.x + reading.x * middle, z: from.z + reading.z * middle };
        const inward = inwardFrom(room, center, reading);
        // Hinged at the end where the wall starts, like the door in the 3D view.
        const along = reversed ? { x: -reading.x, z: -reading.z } : reading;
        const color = errors[opening.id] ? "#b42318" : "#1877ee";
        const half = span.width * unit / 2;
        const label = { x: -inward.x * LABEL_DISTANCE, y: -inward.z * LABEL_DISTANCE };
        return (
          <g
            key={opening.id}
            transform={`translate(${center.x * unit} ${center.z * unit})`}
            className="cursor-grab active:cursor-grabbing"
            data-opening={opening.id}
            onPointerDown={(event) => {
              draggingRef.current = opening.id;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => drag(event, opening)}
            onPointerUp={() => { draggingRef.current = null; }}
            onPointerCancel={() => { draggingRef.current = null; }}
          >
            {/* Drawn as if on the top wall with the room below it, then turned onto its own wall. */}
            <g transform={`matrix(${along.x} ${along.z} ${inward.x} ${inward.z} 0 0)`}>
              <rect x={-Math.max(half, 8)} y={-9} width={Math.max(half, 8) * 2} height={18} fill="transparent" />
              <line x1={-half} x2={half} stroke="#ffffff" strokeWidth={3} />
              {opening.type === "door"
                ? <path d={`M ${-half} 0 L ${-half} ${half * 2} A ${half * 2} ${half * 2} 0 0 0 ${half} 0`} fill={color} fillOpacity={0.08} stroke={color} strokeWidth={0.8} />
                : <path d={`M ${-half} -1 H ${half} V 1 H ${-half} Z M ${-half} 0 H ${half}`} fill="#ffffff" stroke={color} strokeWidth={0.8} />}
            </g>
            <text {...label} textAnchor="middle" dominantBaseline="middle" fontSize={4.6} fontWeight={700} fill={color}
              transform={`rotate(${labelAngle(along)} ${label.x} ${label.y})`}>
              {names[opening.id]}
            </text>
          </g>
        );
      })}
      {wallNames.numbered && walls.map((wall) => {
        const { from, along, length } = wallLine(wall);
        const middle = { x: from.x + along.x * length / 2, z: from.z + along.z * length / 2 };
        const inward = inwardFrom(room, middle, along);
        return (
          <text key={wall.id} x={middle.x * unit + inward.x * WALL_NUMBER_DISTANCE.x} y={middle.z * unit + inward.z * WALL_NUMBER_DISTANCE.y}
            textAnchor="middle" dominantBaseline="middle" fontSize={4} fontWeight={600} fill="#777777" stroke="#ffffff" strokeWidth={1.2} paintOrder="stroke" pointerEvents="none">
            {wallNames.names[wall.id]}
          </text>
        );
      })}
    </svg>
  );
}

const toCentimeters = (meters: number) => Math.round(meters * 100) / 100;

/** Unit vector from a point on a wall into the room. Scanned walls do not all run the same way round. */
function inwardFrom(room: PlanRoom, point: Vector2D, along: Vector2D): Vector2D {
  const side = { x: -along.z, z: along.x };
  return floorContains(room, { x: point.x + side.x * 0.2, z: point.z + side.z * 0.2 }) ? side : { x: along.z, z: -along.x };
}

/** Along the wall, but never upside down. */
function labelAngle(along: Vector2D): number {
  const angle = Math.round(Math.atan2(along.z, along.x) * 180 / Math.PI);
  return angle > 90 ? angle - 180 : angle < -90 ? angle + 180 : angle;
}
