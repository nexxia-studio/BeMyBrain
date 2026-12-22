"use client";

// Interrupteur « Archivés » / « Archivées » des écrans de gestion Clients et Catégories (libellé en prop).
import { cn } from "@/lib/utils";

export function ArchivedSwitch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="glass flex min-h-11 cursor-pointer items-center gap-2.5 self-start rounded-full pr-3 pl-4 text-small font-semibold text-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring"
    >
      {label}
      <span
        aria-hidden="true"
        className={cn(
          "flex h-5 w-9 shrink-0 items-center rounded-full",
          checked
            ? "bg-primary p-0.5"
            : "border border-input bg-pill-track p-px",
        )}
      >
        <span
          className={cn(
            "size-4 rounded-full bg-popover shadow-raised",
            checked && "translate-x-4",
          )}
        />
      </span>
    </button>
  );
}
