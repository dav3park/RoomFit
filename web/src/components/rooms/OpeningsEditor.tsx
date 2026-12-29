import { FiPlus, FiTrash2 } from "react-icons/fi";

import {
  nameWalls,
  newOpening,
  openingNames,
  placeOpenings,
  wallLine,
  type OpeningForm,
} from "../../config/wallOpenings";
import DialogField from "./DialogField";
import RoomPlanEditor, { type PlanRoom } from "./RoomPlanEditor";

interface OpeningsEditorProps {
  /** Null while the size of the room is not known yet. */
  room: PlanRoom | null;
  openings: OpeningForm[];
  measured?: ReadonlySet<string>;
  /** Which walls a new door or window goes into, best first. */
  wallOrder(type: OpeningForm["type"]): string[];
  onChange(update: (openings: OpeningForm[]) => OpeningForm[]): void;
}

const RECTANGLE_WALLS: [string, string][] = [["south", "아래쪽 벽"], ["north", "위쪽 벽"], ["west", "왼쪽 벽"], ["east", "오른쪽 벽"]];

/** The plan of the room and the list of its doors and windows. */
export default function OpeningsEditor({ room, openings, measured, wallOrder, onChange }: OpeningsEditorProps) {
  // Checked while editing: a door that does not fit cannot be shown on the plan, so say why right away.
  const placed = room ? placeOpenings(openings, room.walls, measured) : { spans: {}, errors: {} };
  const names = openingNames(openings);
  const wallNames = room ? nameWalls(room.walls) : null;
  const wallChoices = wallNames?.numbered ? Object.entries(wallNames.names) : room ? sideChoices(wallNames!.names) : RECTANGLE_WALLS;
  const setOpening = (id: string, change: Partial<OpeningForm>) =>
    onChange((current) => current.map((opening) => opening.id === id ? { ...opening, ...change } : opening));

  return (
    <div className="mt-6 grid items-start gap-6 md:grid-cols-2">
      <div className="rounded-lg bg-[#f6f6f6] p-3 md:sticky md:top-6">
        {room ? (
          <>
            <RoomPlanEditor room={room} openings={openings} spans={placed.spans} errors={placed.errors} onMove={setOpening} />
            <p className="mt-2 text-center text-xs leading-5 text-[#666666]">
              위에서 본 모습이에요. 문과 창문을 끌어서 옮길 수 있어요.<br />문은 방 안쪽으로 열린다고 계산해요.
            </p>
          </>
        ) : (
          <p className="grid h-40 place-items-center px-6 text-center text-sm font-medium leading-6 text-[#777777] sm:h-80">
            가로와 세로 길이를 입력하면 방 모양이 여기에 보여요.
          </p>
        )}
      </div>

      <div>
        {openings.map((opening) => {
          const wall = room?.walls.find(({ id }) => id === opening.wall);
          return (
            <OpeningFields
              key={opening.id}
              name={names[opening.id]}
              opening={opening}
              walls={wallChoices}
              fromLeft={wall ? wallLine(wall).horizontal : opening.wall === "north" || opening.wall === "south"}
              middle={placed.spans[opening.id]?.start}
              error={placed.errors[opening.id]}
              onChange={(change) => setOpening(opening.id, change)}
              onRemove={() => onChange((current) => current.filter(({ id }) => id !== opening.id))}
            />
          );
        })}
        {!openings.some(({ type }) => type === "door") && (
          <p className="mb-4 text-xs font-semibold leading-5 text-[#8a5a00]">문이 없으면 가구가 문을 막는지 확인할 수 없어요.</p>
        )}
        <div className="flex gap-3">
          {(["door", "window"] as const).map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => onChange((current) => [...current, newOpening(type, current, wallOrder(type))])}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[#d8d8d8] px-5 text-sm font-bold hover:bg-[#f5f5f5]"
            >
              <FiPlus aria-hidden="true" />{type === "door" ? "문 추가" : "창문 추가"}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** In the same order for every rectangular room, whatever its walls are called. */
function sideChoices(names: Record<string, string>): [string, string][] {
  const order = RECTANGLE_WALLS.map(([, name]) => name);
  return Object.entries(names).sort((a, b) => order.indexOf(a[1]) - order.indexOf(b[1]));
}

function OpeningFields({ name, opening, walls, fromLeft, middle, error, onChange, onRemove }: {
  name: string;
  opening: OpeningForm;
  walls: [string, string][];
  fromLeft: boolean;
  /** Where the opening is now, shown while the distance is blank. */
  middle?: number;
  error?: string;
  onChange(change: Partial<OpeningForm>): void;
  onRemove(): void;
}) {
  const id = `custom-room-${opening.id}`;
  const errorId = `${id}-error`;
  return (
    <fieldset className="mb-4 rounded-lg border border-[#e5e5e5] px-4 pb-4 pt-2">
      <legend className="sr-only">{name}</legend>
      <div className="flex items-center justify-between">
        <strong aria-hidden="true" className="text-sm font-extrabold">{name}</strong>
        <button type="button" aria-label={`${name} 삭제`} onClick={onRemove} className="-mr-3 grid h-11 w-11 place-items-center text-[#777777] hover:text-[#b42318]">
          <FiTrash2 aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-[1.2fr_1fr_1fr] gap-3">
        <label htmlFor={`${id}-wall`} className="block text-xs font-bold text-[#444444]">
          위치
          <select id={`${id}-wall`} value={opening.wall} onChange={(event) => onChange({ wall: event.target.value })}
            className="mt-1.5 h-11 w-full rounded-md border border-[#d7d7d7] bg-white px-2 text-base font-semibold sm:text-sm">
            {walls.map(([wall, label]) => <option key={wall} value={wall}>{label}</option>)}
          </select>
        </label>
        <DialogField compact id={`${id}-start`} label={fromLeft ? "왼쪽에서" : "위쪽에서"} unit="m" value={opening.start}
          placeholder={middle === undefined ? "가운데" : String(Math.round(middle * 100) / 100)} invalid={!!error} describedBy={error && errorId}
          onChange={(start) => onChange({ start })} />
        <DialogField compact id={`${id}-width`} label="폭" unit="m" value={opening.width} invalid={!!error} describedBy={error && errorId}
          onChange={(width) => onChange({ width })} />
      </div>
      {opening.type === "window" && (
        <label className="mt-3 flex min-h-8 items-center gap-2 text-sm font-medium text-[#444444]">
          <input type="checkbox" checked={!!opening.fullHeight} onChange={(event) => onChange({ fullHeight: event.target.checked })} className="h-4 w-4 accent-[#111111]" />
          바닥까지 내려오는 창 (베란다 문 등)
        </label>
      )}
      {error && <p id={errorId} role="alert" className="mt-2 text-xs font-semibold leading-5 text-[#b42318]">{error}</p>}
    </fieldset>
  );
}
