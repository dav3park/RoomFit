import { useEffect, useRef, type FormEvent, type KeyboardEvent, type ReactNode } from "react";

interface RoomDialogProps {
  title: string;
  description: string;
  submitLabel: string;
  /** Selector of what gets the focus when the dialog opens. */
  initialFocus: string;
  onClose(): void;
  /** Returns whether everything was right. If not, the first wrong field gets the focus. */
  onSubmit(): boolean;
  children: ReactNode;
}

/** The dialog around the forms for a room. Fills the screen on a phone, above the tools of the workspace. */
export default function RoomDialog({ title, description, submitLabel, initialFocus, onClose, onSubmit, children }: RoomDialogProps) {
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>(initialFocus)?.focus();
  }, [initialFocus]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (onSubmit()) return;
    requestAnimationFrame(() => dialogRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    // The page behind has shortcuts of its own, such as undo.
    event.stopPropagation();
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
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/45 sm:px-5 sm:py-10">
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="room-dialog-title"
        aria-describedby="room-dialog-description"
        onKeyDown={handleKeyDown}
        className="h-dvh w-full max-w-4xl overflow-y-auto bg-white shadow-2xl sm:h-auto sm:max-h-[calc(100dvh-80px)] sm:rounded-lg"
      >
        <form onSubmit={submit} noValidate>
          <div className="p-5 sm:p-8">
            <h2 id="room-dialog-title" className="text-2xl font-extrabold">{title}</h2>
            <p id="room-dialog-description" className="mt-2 text-sm text-[#666666]">{description}</p>
            {children}
          </div>
          <div className="sticky bottom-0 flex justify-end gap-3 border-t border-[#ececec] bg-white px-5 py-4 sm:px-8">
            <button type="button" onClick={onClose} className="rounded-full border border-[#d8d8d8] px-6 py-3 text-sm font-bold">취소</button>
            <button type="submit" className="rounded-full bg-[#111111] px-7 py-3 text-sm font-bold text-white">{submitLabel}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
