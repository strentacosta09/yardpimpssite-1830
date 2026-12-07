import type { MatchView } from "../lib/types";
import { cn } from "../lib/utils";

/**
 * Before tee-off: team handicaps and strokes on today's numbers, so the receiving team can plan their holes.
 * Renders nothing once the match has started (the real, locked numbers show elsewhere).
 */
export function StrokesPreview({ m, className }: { m: MatchView; className?: string }) {
  if (m.status !== "scheduled") return null;
  if (!m.hcpProjected || m.home.teamHcp === null || m.away.teamHcp === null) {
    return (
      <p className={cn("text-[14px] text-dim", className)}>
        Team handicaps show here once every player has one — ask the commissioner to set a seed for anyone missing.
      </p>
    );
  }
  const n = m.strokes ?? 0;
  const rec = m.receivingTeamId === m.home.id ? m.home : m.receivingTeamId === m.away.id ? m.away : null;
  const giver = rec ? (rec.id === m.home.id ? m.away : m.home) : null;
  const perHole = Math.max(1, Math.ceil(n / 9));
  return (
    <div className={cn("border border-rule", className)}>
      <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-3 px-5 pt-5 pb-4">
        {[m.home, m.away].map((t, i) => (
          <div key={t.id} className={cn("min-w-0", i === 1 && "order-3 text-right")}>
            <div className="num text-[34px] font-bold leading-none">{t.teamHcp}</div>
            <div className="label mt-2">{t.label}</div>
            <div className="mt-1 text-[12px] text-faint">{t.players.map((p) => `${p.name} ${p.hcp !== null ? p.hcp.toFixed(1) : "—"}`).join(" · ")}</div>
          </div>
        ))}
        <div className="order-2 pb-6 text-center">
          <div className="label">Team hcp</div>
        </div>
      </div>
      <div className="border-t border-rule px-5 py-4">
        {rec && giver ? (
          <p className="text-[16px]">
            <span className="font-semibold">{rec.label}</span> get <span className="num font-bold">{n}</span> stroke{n === 1 ? "" : "s"} from {giver.label}
            {perHole > 1 ? <span className="text-dim"> · up to {perHole} on a hole</span> : <span className="text-dim"> · max 1 a hole</span>}
          </p>
        ) : (
          <p className="text-[16px]">Even match — no strokes either way.</p>
        )}
        <p className="mt-1.5 text-[13px] text-faint">
          Based on today's handicaps. They lock when the match starts{rec ? `, then ${rec.label} pick their stroke holes` : ""}.
        </p>
      </div>
    </div>
  );
}
