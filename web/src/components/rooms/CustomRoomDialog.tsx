import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { FiPlus, FiTrash2 } from "react-icons/fi";

import {
  createCustomRoom,
  isHorizontal,
  openingNames,
  placeOpenings,
  type CustomOpeningForm,
  type CustomRoomCard,
  type CustomRoomFormErrors,
  type CustomRoomFormValues,
  type RoomSide,
} from "../../config/customRoom";
import RoomPlanEditor from "./RoomPlanEditor";

interface CustomRoomDialogProps {
  onClose(): void;
  onCreate(room: CustomRoomCard): void;
}

const SIDES: [RoomSide, string][] = [["south", "아래쪽 벽"], ["north", "위쪽 벽"], ["west", "왼쪽 벽"], ["east", "오른쪽 벽"]];

function newOpening(type: CustomOpeningForm["type"], others: CustomOpeningForm[]): CustomOpeningForm {
  const taken = new Set(others.map(({ id }) => id));
  let number = 1;
  while (taken.has(`${type}-${number}`)) number += 1;
  const order: RoomSide[] = type === "door" ? ["south", "west", "east", "north"] : ["north", "east", "west", "south"];
  return {
    id: `${type}-${number}`,
    type,
    wall: order.find((side) => !others.some(({ wall }) => wall === side)) ?? order[0],
    start: "",
    width: type === "door" ? "0.8" : "1.4",
  };
}

// Nearly every room has both, and seeing them is the quickest way to learn that they can be moved.
function initialForm(): CustomRoomFormValues & { openings: CustomOpeningForm[] } {
  return { name: "직접 만든 방", width: "", depth: "", openings: [newOpening("door", []), newOpening("window", [])] };
}

export default function CustomRoomDialog({ onClose, onCreate }: CustomRoomDialogProps) {
  const [form, setForm] = useState(initialForm);
  const [errors, setErrors] = useState<CustomRoomFormErrors>({});
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLInputElement>("#custom-room-width")?.focus();
  }, []);

  const width = Number(form.width);
  const depth = Number(form.depth);
  const size = width > 0 && depth > 0 && Number.isFinite(width * depth) ? { width, depth } : null;
  // Checked while editing: a door that does not fit cannot be shown on the plan, so say why right away.
  const placed = size ? placeOpenings(form.openings, size) : { spans: {}, errors: {} };
  const names = openingNames(form.openings);

  const setOpening = (id: string, change: Partial<CustomOpeningForm>) => setForm((current) => ({
    ...current,
    openings: current.openings.map((opening) => opening.id === id ? { ...opening, ...change } : opening),
  }));

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = createCustomRoom(form);
    if (result.success) {
      onCreate(result.room);
      return;
    }
    setErrors(result.errors);
    requestAnimationFrame(() => dialogRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>("input, select, button") ?? [];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/45 sm:px-5 sm:py-10">
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="custom-room-dialog-title"
        aria-describedby="custom-room-dialog-description"
        onKeyDown={handleKeyDown}
        className="h-dvh w-full max-w-4xl overflow-y-auto bg-white shadow-2xl sm:h-auto sm:max-h-[calc(100dvh-80px)] sm:rounded-lg"
      >
        <form onSubmit={submit} noValidate>
          <div className="p-5 sm:p-8">
            <h2 id="custom-room-dialog-title" className="text-2xl font-extrabold">직접 만들기</h2>
            <p id="custom-room-dialog-description" className="mt-2 text-sm text-[#666666]">
              방 크기를 입력하고 문과 창문을 실제 위치로 옮겨 주세요.
            </p>
            <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-[1fr_140px_140px] sm:gap-5">
              <Field className="col-span-2 sm:col-span-1" id="custom-room-name" label="방 이름" value={form.name} error={errors.name} onChange={(name) => setForm({ ...form, name })} />
              <Field id="custom-room-width" label="가로 길이" unit="m" value={form.width} error={errors.width} onChange={(value) => setForm({ ...form, width: value })} />
              <Field id="custom-room-depth" label="세로 길이" unit="m" value={form.depth} error={errors.depth} onChange={(value) => setForm({ ...form, depth: value })} />
            </div>

            <div className="mt-6 grid items-start gap-6 md:grid-cols-2">
              <div className="rounded-lg bg-[#f6f6f6] p-3 md:sticky md:top-6">
                {size ? (
                  <>
                    <RoomPlanEditor {...size} openings={form.openings} spans={placed.spans} errors={placed.errors} onMove={setOpening} />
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
                {form.openings.map((opening) => (
                  <OpeningFields
                    key={opening.id}
                    name={names[opening.id]}
                    opening={opening}
                    middle={placed.spans[opening.id]?.start}
                    error={placed.errors[opening.id]}
                    onChange={(change) => setOpening(opening.id, change)}
                    onRemove={() => setForm({ ...form, openings: form.openings.filter(({ id }) => id !== opening.id) })}
                  />
                ))}
                {!form.openings.some(({ type }) => type === "door") && (
                  <p className="mb-4 text-xs font-semibold leading-5 text-[#8a5a00]">문이 없으면 가구가 문을 막는지 확인할 수 없어요.</p>
                )}
                <div className="flex gap-3">
                  {(["door", "window"] as const).map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setForm({ ...form, openings: [...form.openings, newOpening(type, form.openings)] })}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[#d8d8d8] px-5 text-sm font-bold hover:bg-[#f5f5f5]"
                    >
                      <FiPlus aria-hidden="true" />{type === "door" ? "문 추가" : "창문 추가"}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div className="sticky bottom-0 flex justify-end gap-3 border-t border-[#ececec] bg-white px-5 py-4 sm:px-8">
            <button type="button" onClick={onClose} className="rounded-full border border-[#d8d8d8] px-6 py-3 text-sm font-bold">취소</button>
            <button type="submit" className="rounded-full bg-[#111111] px-7 py-3 text-sm font-bold text-white">방 만들기</button>
          </div>
        </form>
      </section>
    </div>
  );
}

function OpeningFields({ name, opening, middle, error, onChange, onRemove }: {
  name: string;
  opening: CustomOpeningForm;
  /** Where the opening is now, shown while the distance is blank. */
  middle?: number;
  error?: string;
  onChange(change: Partial<CustomOpeningForm>): void;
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
          <select id={`${id}-wall`} value={opening.wall} onChange={(event) => onChange({ wall: event.target.value as RoomSide })}
            className="mt-1.5 h-11 w-full rounded-md border border-[#d7d7d7] bg-white px-2 text-base font-semibold sm:text-sm">
            {SIDES.map(([side, label]) => <option key={side} value={side}>{label}</option>)}
          </select>
        </label>
        <Field compact id={`${id}-start`} label={isHorizontal(opening.wall) ? "왼쪽에서" : "위쪽에서"} unit="m" value={opening.start}
          placeholder={middle === undefined ? "가운데" : String(Math.round(middle * 100) / 100)} invalid={!!error} describedBy={error && errorId}
          onChange={(start) => onChange({ start })} />
        <Field compact id={`${id}-width`} label="폭" unit="m" value={opening.width} invalid={!!error} describedBy={error && errorId}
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

function Field({ id, label, unit, value, error, invalid = !!error, describedBy, placeholder, compact = false, className = "", onChange }: {
  id: string;
  label: string;
  unit?: string;
  value: string;
  error?: string;
  invalid?: boolean;
  describedBy?: string;
  placeholder?: string;
  compact?: boolean;
  className?: string;
  onChange(value: string): void;
}) {
  const errorId = `${id}-error`;
  return (
    <label htmlFor={id} className={`block font-bold ${className} ${compact ? "text-xs text-[#444444]" : "text-sm text-[#222222]"}`}>
      {label}
      <span className={`relative block ${compact ? "mt-1.5" : "mt-2"}`}>
        <input
          id={id}
          type="text"
          inputMode={unit ? "decimal" : undefined}
          value={value}
          placeholder={placeholder}
          aria-invalid={invalid}
          aria-describedby={error ? errorId : describedBy || undefined}
          onChange={(event) => onChange(event.target.value)}
          className={`w-full rounded-md border bg-white font-semibold outline-none placeholder:text-[#a0a0a0] ${compact ? "h-11 pl-3 pr-7 text-base sm:text-sm" : "h-12 pl-4 pr-10 text-base"} ${invalid ? "border-[#b42318]" : "border-[#d7d7d7] focus:border-[#111111]"}`}
        />
        {unit && <span className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-sm font-bold text-[#666666] ${compact ? "right-2.5" : "right-4"}`}>{unit}</span>}
      </span>
      {error && <span id={errorId} className="mt-2 block text-xs font-semibold text-[#b42318]">{error}</span>}
    </label>
  );
}
