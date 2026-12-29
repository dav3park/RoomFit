/** A labelled text or number box. `compact`: for several next to each other. */
export default function DialogField({ id, label, unit, value, error, invalid = !!error, describedBy, placeholder, compact = false, className = "", onChange }: {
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
