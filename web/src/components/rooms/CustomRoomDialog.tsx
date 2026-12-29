import { useState } from "react";

import { createRectangularWalls } from "../../api/rooms";
import {
  createCustomRoom,
  type CustomRoomCard,
  type CustomRoomFormErrors,
  type CustomRoomFormValues,
} from "../../config/customRoom";
import { newOpening, type OpeningForm } from "../../config/wallOpenings";
import DialogField from "./DialogField";
import OpeningsEditor from "./OpeningsEditor";
import RoomDialog from "./RoomDialog";

interface CustomRoomDialogProps {
  onClose(): void;
  onCreate(room: CustomRoomCard): void;
}

const wallOrder = (type: OpeningForm["type"]) =>
  type === "door" ? ["south", "west", "east", "north"] : ["north", "east", "west", "south"];

// Nearly every room has both, and seeing them is the quickest way to learn that they can be moved.
function initialForm(): CustomRoomFormValues & { openings: OpeningForm[] } {
  return {
    name: "직접 만든 방",
    width: "",
    depth: "",
    openings: [newOpening("door", [], wallOrder("door")), newOpening("window", [], wallOrder("window"))],
  };
}

export default function CustomRoomDialog({ onClose, onCreate }: CustomRoomDialogProps) {
  const [form, setForm] = useState(initialForm);
  const [errors, setErrors] = useState<CustomRoomFormErrors>({});

  const width = Number(form.width);
  const depth = Number(form.depth);
  const room = width > 0 && depth > 0 && Number.isFinite(width * depth)
    ? { width, depth, walls: createRectangularWalls(width, depth) }
    : null;

  const submit = () => {
    const result = createCustomRoom(form);
    if (result.success) onCreate(result.room);
    else setErrors(result.errors);
    return result.success;
  };

  return (
    <RoomDialog title="직접 만들기" description="방 크기를 입력하고 문과 창문을 실제 위치로 옮겨 주세요." submitLabel="방 만들기"
      initialFocus="#custom-room-width" onClose={onClose} onSubmit={submit}>
      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-[1fr_140px_140px] sm:gap-5">
        <DialogField className="col-span-2 sm:col-span-1" id="custom-room-name" label="방 이름" value={form.name} error={errors.name} onChange={(name) => setForm({ ...form, name })} />
        <DialogField id="custom-room-width" label="가로 길이" unit="m" value={form.width} error={errors.width} onChange={(value) => setForm({ ...form, width: value })} />
        <DialogField id="custom-room-depth" label="세로 길이" unit="m" value={form.depth} error={errors.depth} onChange={(value) => setForm({ ...form, depth: value })} />
      </div>
      <OpeningsEditor room={room} openings={form.openings} wallOrder={wallOrder}
        onChange={(update) => setForm((current) => ({ ...current, openings: update(current.openings) }))} />
    </RoomDialog>
  );
}
