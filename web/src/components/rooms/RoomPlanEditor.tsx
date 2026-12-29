import { useEffect, useRef, type PointerEvent } from "react";

import {
  dragOpening,
  isHorizontal,
  openingNames,
  type CustomOpeningForm,
  type OpeningSpan,
} from "../../config/customRoom";

interface RoomPlanEditorProps {
  width: number;
  depth: number;
  openings: CustomOpeningForm[];
  spans: Record<string, OpeningSpan>;
  errors: Record<string, string>;
  onMove(id: string, position: Pick<CustomOpeningForm, "wall" | "start">): void;
}

/** Drawing units along the longer side, so lines and letters look the same for every room size. */
const SCALE = 100;
const MARGIN = 13;

/** The room from above. Doors and windows can be dragged along and between the walls. */
export default function RoomPlanEditor({ width, depth, openings, spans, errors, onMove }: RoomPlanEditorProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const draggingRef = useRef<string | null>(null);
  const unit = SCALE / Math.max(width, depth);
  const halfWidth = width * unit / 2;
  const halfDepth = depth * unit / 2;
  const names = openingNames(openings);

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

  const drag = (event: PointerEvent<SVGGElement>, opening: CustomOpeningForm) => {
    const toDrawing = svgRef.current?.getScreenCTM()?.inverse();
    const span = spans[opening.id];
    if (draggingRef.current !== opening.id || !toDrawing || !span) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(toDrawing);
    const position = dragOpening({ x: point.x / unit, z: point.y / unit }, { width, depth }, span.width);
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
      <rect x={-halfWidth} y={-halfDepth} width={halfWidth * 2} height={halfDepth * 2} fill="#ffffff" stroke="#141414" strokeWidth={2} />
      <text textAnchor="middle" dominantBaseline="middle" fontSize={5} fontWeight={600} fill="#777777">{width}m × {depth}m</text>
      {openings.map((opening) => {
        const span = spans[opening.id];
        if (!span) return null;
        const horizontal = isHorizontal(opening.wall);
        const middle = (span.start + span.width / 2) * unit - (horizontal ? halfWidth : halfDepth);
        const x = horizontal ? middle : opening.wall === "west" ? -halfWidth : halfWidth;
        const y = horizontal ? opening.wall === "north" ? -halfDepth : halfDepth : middle;
        const color = errors[opening.id] ? "#b42318" : "#1877ee";
        // Drawn as if on the top wall with the room below it, then turned onto its own wall.
        const turn = { north: 0, east: 90, south: 180, west: 270 }[opening.wall];
        const half = span.width * unit / 2;
        const outside = { north: [0, -6], east: [6, 0], south: [0, 7], west: [-6, 0] }[opening.wall];
        return (
          <g
            key={opening.id}
            transform={`translate(${x} ${y})`}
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
            <g transform={`rotate(${turn})`}>
              <rect x={-Math.max(half, 8)} y={-9} width={Math.max(half, 8) * 2} height={18} fill="transparent" />
              <line x1={-half} x2={half} stroke="#ffffff" strokeWidth={3} />
              {opening.type === "door"
                ? <path d={`M ${-half} 0 L ${-half} ${half * 2} A ${half * 2} ${half * 2} 0 0 0 ${half} 0`} fill={color} fillOpacity={0.08} stroke={color} strokeWidth={0.8} />
                : <path d={`M ${-half} -1 H ${half} V 1 H ${-half} Z M ${-half} 0 H ${half}`} fill="#ffffff" stroke={color} strokeWidth={0.8} />}
            </g>
            <text x={outside[0]} y={outside[1]} textAnchor="middle" dominantBaseline="middle" fontSize={4.6} fontWeight={700} fill={color}
              transform={horizontal ? undefined : `rotate(${opening.wall === "west" ? -90 : 90} ${outside[0]} ${outside[1]})`}>
              {names[opening.id]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
