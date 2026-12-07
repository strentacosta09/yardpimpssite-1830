import { AlertTriangle, Loader2, Trophy } from "lucide-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { errMsg, isLiveStatus, MATCH_STATUS } from "../lib/format";
import { cn } from "../lib/utils";

export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <main className={cn("mx-auto w-full max-w-[1100px] px-5 pb-28 pt-8 md:pt-12", className)}>{children}</main>;
}

/** One staggered fade-up per page: give each block its index. */
export function Reveal({ i = 0, children, className }: { i?: number; children: ReactNode; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: "easeOut", delay: Math.min(i, 12) * 0.05 }}
    >
      {children}
    </motion.div>
  );
}

export function PageHead({ kicker, title, right, sub }: { kicker: ReactNode; title: ReactNode; right?: ReactNode; sub?: ReactNode }) {
  return (
    <Reveal i={0} className="mb-8 flex flex-wrap items-end justify-between gap-4 md:mb-12">
      <div className="min-w-0">
        <div className="label mb-3">{kicker}</div>
        <h1 className="font-display text-[44px] font-extrabold leading-[0.95] tracking-[-0.03em] md:text-[72px]">{title}</h1>
        {sub && <div className="mt-3 text-[15px] text-dim">{sub}</div>}
      </div>
      {right && <div className="shrink-0">{right}</div>}
    </Reveal>
  );
}

export function SectionHead({ label, title, right }: { label: ReactNode; title?: ReactNode; right?: ReactNode }) {
  return (
    <div className="hair mb-5 flex items-end justify-between gap-3 pt-5">
      <div>
        <div className="label">{label}</div>
        {title && <h2 className="mt-2 font-display text-2xl font-bold tracking-tight md:text-3xl">{title}</h2>}
      </div>
      {right}
    </div>
  );
}

export function Loading({ label = "Loading", className }: { label?: string; className?: string }) {
  return (
    <div className={cn("flex items-center gap-3 py-16", className)} role="status">
      <Loader2 className="size-4 animate-spin text-dim" />
      <span className="label">{label}…</span>
    </div>
  );
}

export function ErrorBox({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div className="my-8 flex flex-wrap items-center gap-4 border border-red/50 px-4 py-4">
      <AlertTriangle className="size-4 text-red" />
      <span className="text-[15px]">{errMsg(error) ?? "Something went wrong"}</span>
      {retry && (
        <button type="button" className="btn btn-sm" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="border border-dashed border-rule px-5 py-10 text-center text-[15px] text-dim">{children}</div>;
}

export function Stat({ value, label, className }: { value: ReactNode; label: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <div className="num text-[40px] font-bold leading-none tracking-tight md:text-[52px]">{value}</div>
      <div className="label mt-2">{label}</div>
    </div>
  );
}

export type Side = "home" | "away" | null;

/** Teams are identified by their players. Neither side of a match is special. */
export function TeamName({ team, dim, champion, className }: { team: { label: string }; dim?: boolean; champion?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-2.5", className)}>
      <span className={cn("name truncate text-[17px] leading-tight", dim && "text-dim")}>{team.label}</span>
      {champion && <Trophy className="size-4 shrink-0 text-gold" role="img" aria-label="Champion" />}
    </span>
  );
}

export function StatusTag({ status }: { status: string }) {
  const live = isLiveStatus(status);
  return (
    <span className={cn("label inline-flex items-center gap-2", live && "text-ink")}>
      {live && <span className="live-dot" />}
      {MATCH_STATUS[status] ?? status}
    </span>
  );
}

export function SeasonSelect({
  seasons,
  value,
  onChange,
  className,
}: {
  seasons: { id: number; year: number; detail?: string; status?: string }[];
  value: number | null;
  onChange: (id: number) => void;
  className?: string;
}) {
  return (
    <label className={cn("flex items-center gap-3", className)}>
      <span className="label">Season</span>
      <select className="num min-h-[44px] pr-8 font-semibold" value={value ?? ""} onChange={(e) => onChange(Number(e.target.value))}>
        {seasons.map((s) => (
          <option key={s.id} value={s.id}>
            {s.year}
            {s.status === "setup" ? " (draft)" : ""}
            {s.detail === "summary" ? " (summary)" : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Sparkline({ values, width = 96, height = 26, className }: { values: number[]; width?: number; height?: number; className?: string }) {
  if (values.length < 2) return <span className="text-faint">—</span>;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (width - 4) + 2, height - 2 - ((v - min) / span) * (height - 4)]);
  const last = pts[pts.length - 1];
  return (
    <svg width={width} height={height} className={className} aria-hidden>
      <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke="currentColor" strokeOpacity={0.7} strokeWidth={1.25} />
      <circle cx={last[0]} cy={last[1]} r={2.25} fill="currentColor" />
    </svg>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="-mx-5 mb-8 flex gap-0 overflow-x-auto overflow-y-hidden px-5 shadow-[inset_0_-1px_0_var(--color-rule)] [scrollbar-width:none]">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onChange(t.id)}
          className={cn(
            "label min-h-[44px] shrink-0 border-b-2 px-3.5 transition-colors",
            value === t.id ? "border-ink text-ink" : "border-transparent hover:text-ink",
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn("flex flex-col gap-2", className)}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  return <div className="text-[14px] text-red">{errMsg(error)}</div>;
}

export function Spin({ on }: { on: boolean }) {
  return on ? <Loader2 className="size-3.5 animate-spin" /> : null;
}
