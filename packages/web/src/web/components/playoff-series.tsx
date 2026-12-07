import { Link } from "wouter";
import { fmtDate } from "../lib/format";
import type { MatchView } from "../lib/types";
import { cn } from "../lib/utils";
import { SectionHead } from "./kit";

type Playoff = NonNullable<MatchView["playoff"]>;

/**
 * Where this match sits in its playoff round: a single 22-point week; 2+ weekly 22-point matches added up (44 over 2 weeks);
 * or, for a multi-week Championship, one long match (40 over 2 weeks).
 */
export function PlayoffSeries({ m }: { m: MatchView }) {
  const p = m.playoff;
  if (!p) return null;
  const multi = p.weeks > 1;
  const label = [p.label, multi && p.weekIndex > 0 ? `Week ${p.weekIndex} of ${p.weeks}` : null].filter(Boolean).join(" · ");
  const winner = p.winnerTeamId === m.home.id ? m.home.label : p.winnerTeamId === m.away.id ? m.away.label : null;
  const champ = /champ/i.test(p.label);

  return (
    <div className="mb-12">
      <SectionHead
        label={`Playoffs · ${label}`}
        title={multi ? "The series" : p.kind === "seed" ? "For the top seed" : champ ? "For the title" : "Win and advance"}
        right={
          winner && (
            <span className="label text-gold">
              {p.kind === "seed" ? `${winner} takes the top seed` : champ ? `${winner} win the ${p.label}` : `${winner} advance`}
            </span>
          )
        }
      />
      {p.kind === "seed" && (
        <p className="-mt-2 mb-4 text-[14px] text-dim">Both teams advance. This match only decides who goes into the Semi Final as the higher seed.</p>
      )}
      {multi ? <SeriesTable m={m} p={p} /> : <OneWeek p={p} champ={champ} />}
    </div>
  );
}

function OneWeek({ p, champ }: { p: Playoff; champ: boolean }) {
  return (
    <p className="text-[14px] text-dim">
      One week, scored as a normal match: {p.series.total} points, {p.series.toWin} to {p.kind === "seed" ? "take the top seed" : champ ? "win" : "advance"}.
      Level on points goes to lower combined net (team gross minus team handicap), then the commissioner.
    </p>
  );
}

function SeriesTable({ m, p }: { m: MatchView; p: Playoff }) {
  const s = p.series;
  let k = 0;
  const rows = p.games.map((g) => {
    const w = g.status === "signed" ? s.byWeek[k++] : undefined;
    return { g, w };
  });
  const cell = (a: number | null | undefined, b: number | null | undefined) => {
    const lose = (x: number | null | undefined, y: number | null | undefined) => x != null && y != null && x < y;
    return [
      <td key="a" className={cn("num px-2 py-2.5 text-right text-[17px]", lose(a, b) && "text-dim")}>
        {a ?? "—"}
      </td>,
      <td key="b" className={cn("num px-2 py-2.5 text-right text-[17px]", lose(b, a) && "text-dim")}>
        {b ?? "—"}
      </td>,
    ];
  };
  const decided = s.complete && s.winner;
  const combined = s.scoring === "combined";
  // Combined: until every week is signed only hole points are in; a lone week's 22-point score isn't the series score.
  const holesSoFar = (x: "holeA" | "holeB") => (s.byWeek.every((w) => w[x] !== null) ? s.byWeek.reduce((t, w) => t + (w[x] ?? 0), 0) : null);
  const totA = s.complete || !combined ? s.pointsA : holesSoFar("holeA");
  const totB = s.complete || !combined ? s.pointsB : holesSoFar("holeB");
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[320px] border-collapse">
          <thead>
            <tr className="border-b border-rule">
              <th className="label py-2 text-left font-normal">{combined ? `${p.weeks * 9} holes` : "Points"}</th>
              <th className="label max-w-[7rem] truncate px-2 py-2 text-right font-normal">{m.home.label}</th>
              <th className="label max-w-[7rem] truncate px-2 py-2 text-right font-normal">{m.away.label}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ g, w }, i) => (
              <tr key={g.weekId} className={cn("border-b border-rule", g.matchId === m.id && "bg-white/[0.04]")}>
                <td className="py-2.5 pr-2">
                  {g.matchId && g.matchId !== m.id ? (
                    <Link href={`/match/${g.matchId}`} className="name text-[16px] underline decoration-rule underline-offset-4 hover:decoration-ink">
                      Week {i + 1}
                    </Link>
                  ) : (
                    <span className="name text-[16px]">Week {i + 1}</span>
                  )}
                  <span className="label block sm:ml-2 sm:inline">
                    {g.matchId === m.id ? "this week" : w ? (combined ? "hole pts" : "of 22") : g.date ? fmtDate(g.date) : "not played"}
                  </span>
                </td>
                {combined ? cell(w?.holeA, w?.holeB) : cell(w?.pointsA, w?.pointsB)}
              </tr>
            ))}
            {combined && (
              <>
                <tr className="border-b border-rule">
                  <td className="py-2.5 pr-2 text-[15px] text-dim">Match · most hole points</td>
                  {cell(s.matchBonus?.[0], s.matchBonus?.[1])}
                </tr>
                <tr className="border-b border-rule">
                  <td className="py-2.5 pr-2 text-[15px] text-dim">
                    Medal · lower gross
                    {s.grossA !== null && s.grossB !== null && (
                      <span className="label block sm:ml-2 sm:inline">
                        {s.grossA}–{s.grossB}
                      </span>
                    )}
                  </td>
                  {cell(s.medalBonus?.[0], s.medalBonus?.[1])}
                </tr>
              </>
            )}
            <tr className="border-t border-white/40">
              <td className="py-3 pr-2">
                <span className="label text-ink">Total</span>
                <span className="label block sm:ml-2 sm:inline">
                  {s.complete ? `of ${s.total}` : combined ? "so far · bonuses pending" : `so far · of ${s.total}`}
                </span>
              </td>
              {s.played ? (
                cell(totA, totB)
              ) : (
                <>
                  <td className="num px-2 py-3 text-right text-[17px] text-faint">—</td>
                  <td className="num px-2 py-3 text-right text-[17px] text-faint">—</td>
                </>
              )}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-[13px] text-faint">
        {combined ? (
          <>
            The {p.weeks} weeks are one {p.weeks * 9}-hole match: hole points add up, then 2 for the match (most hole points overall) and 2 for medal (lower
            combined gross, no handicap) — {s.total} points, {s.toWin} to win. Each week's own 22-point score doesn't count by itself; bonuses settle once every
            week is signed.
          </>
        ) : (
          <>
            Each week is a full 22-point match with its own match and medal points, and the {p.weeks} weeks add up — {s.total} points, {s.toWin} to advance.
          </>
        )}{" "}
        Level on points goes to lower combined net, then the commissioner.
        {combined && !s.exact && " A week has no gross on file, so the weekly points are summed instead."}
        {decided && s.decidedBy === "net" && ` Level on points — won on combined net (${s.netA}–${s.netB}).`}
      </p>
    </>
  );
}
