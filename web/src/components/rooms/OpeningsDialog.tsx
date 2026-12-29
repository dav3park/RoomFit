import { useState } from "react";

import { applyOpenings, placeOpenings, readOpenings, unchangedOpenings, wallLine } from "../../config/wallOpenings";
import type { RoomLayout } from "../../types";
import OpeningsEditor from "./OpeningsEditor";
import RoomDialog from "./RoomDialog";

interface OpeningsDialogProps {
  room: RoomLayout;
  onClose(): void;
  onSave(room: RoomLayout): void;
}

/** Corrects the doors and windows of a room that already exists, scanned or made by hand. */
export default function OpeningsDialog({ room, onClose, onSave }: OpeningsDialogProps) {
  const [before] = useState(() => readOpenings(room));
  const [openings, setOpenings] = useState(before);
  // A scan may hold a door that breaks our rules. Only what the user changed has to follow them.
  const measured = unchangedOpenings(before, openings);
  const longestFirst = [...room.walls].sort((a, b) => wallLine(b).length - wallLine(a).length).map(({ id }) => id);

  const submit = () => {
    if (Object.keys(placeOpenings(openings, room.walls, measured).errors).length > 0) return false;
    if (measured.size === before.length && openings.length === before.length) onClose();
    else onSave(applyOpenings(room, openings));
    return true;
  };

  return (
    <RoomDialog title="문·창문 수정" description="실제 방과 다른 문과 창문을 옮기거나 더하고 지울 수 있어요. 가구는 그대로 있어요." submitLabel="적용"
      initialFocus={before.length > 0 ? "select" : "button"} onClose={onClose} onSubmit={submit}>
      <OpeningsEditor room={room} openings={openings} measured={measured} wallOrder={() => longestFirst} onChange={setOpenings} />
    </RoomDialog>
  );
}
