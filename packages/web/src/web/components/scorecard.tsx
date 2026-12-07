import type { MatchView } from "../lib/types";
import { cn } from "../lib/utils";

type Grid = Record<string, (number | null)[]>;
type HolePts = { hole: number; homePts: number; awayPts: number }[];
type Side = "home" | "away";

const HOLES = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const sum = (xs: (number | null | undefined)[]) => (xs.every((x) => typeof x === "number") ? xs.reduce<number>((a, b) => a + (b as number), 0) : null);

/**
 * Hole-by-hole card for both teams: players' gross, team gross, stroke dots on the
 * receiving team, team net, and hole points. `grid` null renders a blank paper card.
 */
export function Scorecard({
  m,
  grid,
  points,
  diffs,
  className,
}: {
  m: MatchView;
  grid: Grid | null;
  points?: HolePts | null;
  /** "participant#hole" cells to flag as disagreeing */
  diffs?: Set<string>;
  className?: string;
}) {
  const receiving: Side | null = m.receivingTeamId === m.home.id ? "home" : m.receivingTeamId === m.away.id ? "away" : null;
  const parOf = (h: number) => m.holes.find((x) => x.number === h);
  const hasHoles = m.holes.length === 9;

  const team = (side: Side) => {
    const t = m[side];
    const gross = HOLES.map((h) => sum(t.players.map((p) => grid?.[p.key]?.[h - 1])));
    const net = gross.map((g, i) => (g === null ? null : g - (receiving === side ? m.strokeHoles[i] : 0)));
    const pts = HOLES.map((h) => {
      const r = points?.find((x) => x.hole === h);
      return r ? (side === "home" ? r.homePts : r.awayPts) : null;
    });
    const ptsTotal = points?.length ? pts.reduce<number>((a, b) => a + (b ?? 0), 0) : null;
    return (
      <tbody key={side}>
        <tr>
          <td colSpan={12} className="pt-5 pb-2">
            <div className="flex items-center gap-2.5">
              <span className="name text-[17px] text-ink">{t.label}</span>
              {t.teamHcp !== null && <span className="label">Team hcp {t.teamHcp}</span>}
              {receiving === side && (
                <span className="label text-ink">
                  · gets {m.strokes} stroke{m.strokes === 1 ? "" : "s"}
                </span>
              )}
            </div>
          </td>
        </tr>
        {t.players.map((p) => {
          const row = grid?.[p.key] ?? Array(9).fill(null);
          return (
            <tr key={p.key} className="border-t border-rule">
              <td className="sticky left-0 z-10 bg-bg py-2 pr-3">
                <div className="name max-w-[150px] truncate text-[16px] leading-tight">{p.name}</div>
                <div className="label mt-0.5 text-[9px]">
                  {p.hcp !== null ? `hcp ${p.hcp.toFixed(1)}` : ""}
                  {p.isSub ? ` · sub${p.replaces ? ` for ${p.replaces}` : ""}` : ""}
                </div>
              </td>
              {row.map((g, i) => {
                const flag = diffs?.has(`${p.key}#${i + 1}`);
                const par = parOf(i + 1)?.par;
                return (
                  <td key={i} className={cn("num h-11 w-11 text-center text-[17px]", flag && "bg-red/25 text-ink outline outline-1 outline-red")}>
                    <ScoreMark gross={g} par={par} />
                  </td>
                );
              })}
              <td className="num pl-2 text-right text-[17px] font-semibold">{sum(row) ?? (grid ? <span className="text-faint">–</span> : "")}</td>
            </tr>
          );
        })}
        <tr className="border-t border-rule text-dim">
          <td className="label sticky left-0 z-10 bg-bg py-2">Team gross</td>
          {gross.map((g, i) => (
            <td key={i} className="num text-center text-[15px]">
              {g ?? ""}
            </td>
          ))}
          <td className="num pl-2 text-right text-[15px]">{sum(gross) ?? ""}</td>
        </tr>
        {receiving === side && (
          <tr className="border-t border-rule">
            <td className="label sticky left-0 z-10 bg-bg py-2">Strokes</td>
            {m.strokeHoles.map((n, i) => (
              <td key={i} className="text-center">
                <span className="inline-flex gap-[3px]">
                  {Array.from({ length: n }).map((_, j) => (
                    <span key={j} className="stroke-dot size-[6px] rounded-full bg-ink" />
                  ))}
                </span>
              </td>
            ))}
            <td className="num pl-2 text-right text-[15px] text-dim">{m.strokesPicked ? `−${m.strokes}` : "TBD"}</td>
          </tr>
        )}
        <tr className="border-t border-rule">
          <td className="label sticky left-0 z-10 bg-bg py-2 text-ink">Team net</td>
          {net.map((g, i) => (
            <td key={i} className="num text-center text-[15px] font-semibold">
              {g ?? ""}
            </td>
          ))}
          <td className="num pl-2 text-right text-[15px] font-semibold">{sum(net) ?? ""}</td>
        </tr>
        {points !== undefined && (
          <tr className="border-t border-rule">
            <td className="label sticky left-0 z-10 bg-bg py-2 text-ink">Points</td>
            {pts.map((x, i) => (
              <td key={i} className="num text-center text-[16px] font-bold">
                {x === null ? "" : <span className={cn(x === 1 && "text-dim", x === 0 && "text-faint")}>{x}</span>}
              </td>
            ))}
            <td className="num pl-2 text-right text-[16px] font-bold">{ptsTotal ?? ""}</td>
          </tr>
        )}
      </tbody>
    );
  };

  return (
    <div className={cn("-mx-5 overflow-x-auto px-5", className)}>
      <table className="scorecard w-full min-w-[620px] border-collapse">
        <thead>
          <tr className="border-b border-rule">
            <th className="label sticky left-0 z-10 w-[160px] bg-bg py-2 text-left font-semibold">Hole</th>
            {HOLES.map((h) => (
              <th key={h} className="num w-11 py-2 text-center text-[15px] font-bold">
                {h}
              </th>
            ))}
            <th className="label w-14 py-2 pl-2 text-right font-semibold">Tot</th>
          </tr>
          {hasHoles && (
            <>
              <tr className="text-dim">
                <td className="label sticky left-0 z-10 bg-bg py-1.5">Par</td>
                {HOLES.map((h) => (
                  <td key={h} className="num text-center text-[14px]">
                    {parOf(h)?.par}
                  </td>
                ))}
                <td className="num pl-2 text-right text-[14px]">{m.nine?.par ?? sum(m.holes.map((x) => x.par))}</td>
              </tr>
              <tr className="text-faint">
                <td className="label sticky left-0 z-10 bg-bg py-1.5">Hcp</td>
                {HOLES.map((h) => (
                  <td key={h} className="num text-center text-[13px]">
                    {parOf(h)?.hcp}
                  </td>
                ))}
                <td />
              </tr>
            </>
          )}
        </thead>
        {team("home")}
        {team("away")}
      </table>
    </div>
  );
}

/** Birdie circle / bogey square, golf-card style. */
function ScoreMark({ gross, par }: { gross: number | null | undefined; par?: number }) {
  if (gross === null || gross === undefined) return <span className="text-faint" />;
  const d = par ? gross - par : 0;
  return (
    <span
      className={cn(
        "inline-flex size-8 items-center justify-center",
        par && d <= -1 && "rounded-full border border-gold text-gold",
        par && d <= -2 && "ring-1 ring-gold ring-offset-2 ring-offset-bg",
        par && d === 1 && "border border-rule",
        par && d >= 2 && "border border-white/40",
      )}
    >
      {gross}
    </span>
  );
}

/** Match / medal / total tally under a scored card. */
export function Tally({
  m,
  r,
}: {
  m: MatchView;
  r: {
    homeHolePts: number;
    awayHolePts: number;
    matchBonus: number[];
    medalBonus: number[];
    homeGross: number;
    awayGross: number;
    pointsHome: number;
    pointsAway: number;
  };
}) {
  const rows: [string, number | string, number | string, string?][] = [
    ["Hole points", r.homeHolePts, r.awayHolePts],
    ["Match bonus", r.matchBonus[0], r.matchBonus[1], "more hole points"],
    ["Medal bonus", r.medalBonus[0], r.medalBonus[1], `team gross ${r.homeGross} v ${r.awayGross}`],
  ];
  return (
    <div className="mt-6 grid grid-cols-[1fr_auto_auto] border-t border-rule">
      <div className="label py-2.5" />
      {(["home", "away"] as const).map((s) => (
        <div key={s} className="flex min-w-24 items-start justify-end gap-2 py-2.5 pl-4 text-right">
          <span className="label leading-tight text-ink">
            {m[s].players.map((p) => (
              <span key={p.key} className="block">
                {p.name}
              </span>
            ))}
          </span>
        </div>
      ))}
      {rows.map(([label, h, a, note]) => (
        <div key={label} className="contents">
          <div className="border-t border-rule py-2.5">
            <span className="label text-ink">{label}</span>
            {note && <span className="label ml-2 text-faint">{note}</span>}
          </div>
          <div className="num border-t border-rule py-2.5 text-right text-[17px]">{h}</div>
          <div className="num border-t border-rule py-2.5 text-right text-[17px]">{a}</div>
        </div>
      ))}
      <div className="border-t border-white/40 py-3">
        <span className="label text-ink">Total</span>
        <span className="label ml-2 text-faint">of 22</span>
      </div>
      <div className={cn("num border-t border-white/40 py-3 text-right text-[28px] font-bold leading-none", r.pointsHome < r.pointsAway && "text-dim")}>
        {r.pointsHome}
      </div>
      <div className={cn("num border-t border-white/40 py-3 text-right text-[28px] font-bold leading-none", r.pointsAway < r.pointsHome && "text-dim")}>
        {r.pointsAway}
      </div>
    </div>
  );
}
