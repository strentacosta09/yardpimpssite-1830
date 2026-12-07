import { type ReactNode, useState } from "react";
import { cn } from "../../lib/utils";

/** A bordered admin block with a small-caps heading. */
export function Panel({ title, right, children, className }: { title: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("mb-8 border border-rule", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-5 py-3">
        <h2 className="label text-ink">{title}</h2>
        {right}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

export function Note({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-[14px] leading-relaxed text-dim", className)}>{children}</p>;
}

export function Saved({ on }: { on: boolean }) {
  return on ? <span className="label text-live">Saved</span> : null;
}

export const numOrNull = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? null : Number(v));

/**
 * A button that asks inline before running (browser confirm() dialogs are blocked inside embedded
 * previews, which silently cancelled every destructive action). Pass ask={false} to run straight away.
 */
export function ConfirmButton({
  message,
  yes = "Yes",
  onConfirm,
  ask = true,
  disabled,
  pending,
  danger,
  className,
  label,
  children,
}: {
  message: ReactNode;
  yes?: ReactNode;
  onConfirm: () => void;
  ask?: boolean;
  disabled?: boolean;
  pending?: boolean;
  danger?: boolean;
  className?: string;
  label?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (open && !pending) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2 border border-rule px-3 py-1.5">
        <span className="text-[14px] text-ink">{message}</span>
        <button
          type="button"
          className={cn("btn btn-sm", danger ? "border-red/60 text-red" : "btn-solid")}
          onClick={() => {
            setOpen(false);
            onConfirm();
          }}
        >
          {yes}
        </button>
        <button type="button" className="btn btn-sm" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </span>
    );
  }
  return (
    <button
      type="button"
      aria-label={label}
      className={cn("btn", danger && "text-red", className)}
      disabled={disabled || pending}
      onClick={() => (ask ? setOpen(true) : onConfirm())}
    >
      {children}
    </button>
  );
}
