import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";

export interface SelectMenuOption {
  value: string;
  label: string;
}

interface SelectMenuProps {
  value: string;
  options: SelectMenuOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  className?: string;
  menuClassName?: string;
  buttonClassName?: string;
}

export default function SelectMenu({
  value,
  options,
  onChange,
  ariaLabel,
  className,
  menuClassName,
  buttonClassName,
}: SelectMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = options.find((option) => option.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          "flex h-10 w-full items-center justify-between gap-2 rounded-control border border-stroke bg-surface-muted px-3 text-left text-sm text-ink transition focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20",
          buttonClassName,
        )}
      >
        <span className="truncate">{selected?.label || value}</span>
        <svg
          className={cn("size-3.5 shrink-0 text-ink-subtle transition-transform", open && "rotate-180")}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          className={cn(
            "absolute right-0 z-[70] mt-1.5 max-h-64 min-w-full overflow-y-auto rounded-control border border-stroke bg-surface p-1 shadow-panel",
            menuClassName,
          )}
        >
          {options.map((option) => (
            <button
              type="button"
              role="option"
              aria-selected={option.value === value}
              key={option.value}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
              className={cn(
                "flex w-full items-center justify-between gap-3 rounded-[6px] px-2.5 py-2 text-left text-sm transition-colors",
                option.value === value
                  ? "bg-brand/10 font-semibold text-brand"
                  : "text-ink-secondary hover:bg-surface-muted hover:text-ink",
              )}
            >
              <span className="truncate">{option.label || option.value}</span>
              {option.value === value && (
                <svg className="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m4 12 5 5L20 6" />
                </svg>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
