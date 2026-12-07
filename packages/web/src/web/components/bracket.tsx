import { Trophy } from "lucide-react";
import { Link } from "wouter";
import { fmtDate } from "../lib/format";
import type { Bracket } from "../lib/types";
import { cn } from "../lib/utils";
import { Empty } from "./kit";

/** Playoff rounds, left to right. Winners in white, losers dimmed; ties flagged for the commissioner. */
export function BracketView({ rounds, championId }: { rounds: Bracket; championId?: number | null }) {
  if (!rounds.length) return <Empty>No playoff rounds entered.</Empty>;
  return (
    <div className="-mx-5 overflow-x-auto px-5">
      <div className="flex min-w-max gap-6">
        {rounds.map((r, ri) => (
          <div key={r.id} className="w-[260px] shrink-0">
            <div className="mb-3 flex items-baseline justify-between">
              <span className="font-display text-lg font-bold">{r.label}</span>
              <span className="label">{r.status}</span>
            </div>
            {r.scheduled && (
              <div className="label -mt-2 mb-3 text-[10px]">
                {r.dates.length} wk{r.dates.length > 1 ? "s" : ""} · {r.total} pts · {r.toWin} to{" "}
                {r.matchups.some((m) => m.kind === "seed") ? "win" : "advance"}
                {r.dates[0] ? ` · ${r.dates.map((d) => fmtDate(d)).join(", ")}` : ""}
              </div>
            )}
            <div className="space-y-3">
              {r.matchups.map((m) => {
                const rows = [{ t: m.a, pts: m.pointsA, soFar: m.soFar?.a }, ...(m.b ? [{ t: m.b, pts: m.pointsB, soFar: m.soFar?.b }] : [])];
                const verdict =
                  m.tied && !m.winnerTeamId
                    ? "Tied — commissioner decision"
                    : m.decidedBy === "net"
                      ? "Level on points — won on combined net"
                      : m.decidedBy === "commissioner"
                        ? "Commissioner's call"
                        : null;
                return (
                  <div key={m.id} className="border border-rule">
                    {rows.map(({ t, pts, soFar }, i) => {
                      const won = m.winnerTeamId === t.id;
                      const lost = m.winnerTeamId !== null && !won;
                      return (
                        <div
                          key={t.id}
                          className={cn("flex min-h-[46px] items-center justify-between gap-3 px-3", i > 0 && "border-t border-rule", lost && "text-faint")}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="name truncate text-[16px]">{t.label}</span>
                            {championId === t.id && ri === rounds.length - 1 && <Trophy className="size-3.5 shrink-0 text-gold" />}
                          </span>
                          {pts !== null ? (
                            <span className={cn("num text-[17px] font-bold", won && "text-ink")}>{pts}</span>
                          ) : (
                            soFar !== undefined && <span className="num text-[15px] text-dim">{soFar}</span>
                          )}
                        </div>
                      );
                    })}
                    {!m.b && <div className="label border-t border-rule px-3 py-2">Bye</div>}
                    {m.kind === "seed" && <div className="label border-t border-rule px-3 py-2 text-[10px] text-gold">For the top seed — both advance</div>}
                    {m.soFar && (
                      <div className="label border-t border-rule px-3 py-2 text-[10px]">
                        {m.soFar.holes ? `Hole pts thru week ${m.soFar.played} · bonuses pending` : `Pts thru week ${m.soFar.played}`}
                      </div>
                    )}
                    {(verdict || m.note) && (
                      <div className={cn("border-t border-rule px-3 py-2 text-[13px]", m.tied && !m.winnerTeamId ? "text-gold" : "text-dim")}>
                        {verdict}
                        {verdict && m.note ? " · " : ""}
                        {m.note}
                      </div>
                    )}
                    {m.games.length > 0 && (
                      <div className="flex gap-3 border-t border-rule px-3 py-2">
                        {m.games.map((g, gi) => (
                          <Link key={g.id} href={`/match/${g.id}`} className="label underline decoration-rule underline-offset-4 hover:text-ink">
                            {m.games.length > 1 ? `Week ${gi + 1}` : "Card"}
                            {g.status === "signed" ? "" : " · " + (g.status === "scheduled" ? "upcoming" : g.status === "decided" ? "no card entered" : "live")}
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              {r.matchups.length === 0 && <Empty>Pairings TBD</Empty>}
            </div>
            {r.tieNote && <div className="mt-2 text-[13px] text-dim">{r.tieNote}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}
