import { CircleAlert, CircleCheck } from "lucide-react";
import { money } from "../lib/format";
import type { Out } from "../lib/types";
import { cn } from "../lib/utils";

export type Breakdown = NonNullable<Out["sideBets"]["get"]["weeks"][number]["breakdown"]>;

const HOLES = [0, 1, 2, 3, 4, 5, 6, 7, 8];

function Dots({ n }: { n: number }) {
  if (!n) return null;
  return (
    <span className="absolute top-1 right-1 flex gap-[2px]" aria-hidden>
      {Array.from({ length: Math.abs(n) }).map((_, j) => (
        <span key={j} className={cn("size-[5px] rounded-full", n > 0 ? "bg-ink" : "border border-ink")} />
      ))}
    </span>
  );
}

/**
 * The working behind a week's skins: pot math, then every player's gross, strokes and net
 * on each hole, with the hole's low net marked as won (gold) or tied.
 */
export function SkinsBreakdown({ b, settled }: { b: Breakdown; settled: boolean }) {
  const nameOf = new Map(b.players.map((p) => [p.key, p.name]));
  const base = Math.round(b.perHole * (b.fundedPlayers ?? b.entrants) * 9 * 100) / 100;
  const paid = b.paid;
  const players = [...b.players].sort((x, y) => Number(y.inSkins) - Number(x.inSkins));
  const out = players.filter((p) => !p.inSkins);

  return (
    <div className="mt-5 min-w-0 border border-rule bg-panel p-5">
      <div className="label mb-3 text-ink">Pot</div>
      <div className="num space-y-1 text-[15px] text-dim">
        <div>
          {money(b.perHole)} a hole × {b.fundedPlayers ?? b.entrants} {b.fundedPlayers === null ? "entrants" : "prepaid roster spots"} × 9 holes ={" "}
          <span className="text-ink">{money(base)}</span>
        </div>
        {b.carryIn > 0 && (
          <div>
            + {money(b.carryIn)} carried in = <span className="text-ink">{money(b.pot - b.closeoutIn)}</span>
          </div>
        )}
        {b.closeoutIn > 0 && (
          <div>
            + {money(b.closeoutIn)} from season-end carryover = <span className="text-ink">{money(b.pot)}</span>
          </div>
        )}
        {b.skinsWon > 0 ? (
          <>
            <div>
              {money(b.pot)} ÷ {b.skinsWon} skin{b.skinsWon === 1 ? "" : "s"} won ={" "}
              <span className="font-bold text-gold">
                {b.fundedPlayers !== null ? "about " : ""}
                {money(b.perSkin)} a skin
              </span>
            </div>
            <div>
              {money(paid)} paid out
              {Math.abs(paid - b.pot) >= 0.005 && <span className="text-faint"> (pot {money(b.pot)}, the difference is rounding to the cent)</span>}
            </div>
          </>
        ) : (
          <div>
            No skins won, so {b.closeoutOut > 0 ? `${money(b.closeoutOut)} goes to the most recent winners.` : `${money(b.carryover)} rolls over to next week.`}
          </div>
        )}
      </div>

      <div className="label mt-6 mb-1 text-ink">Hole by hole</div>
      <p className="mb-3 max-w-[70ch] text-[14px] leading-relaxed text-dim">
        Net = gross − strokes. Each player gets strokes from their rounded handicap on the hardest holes first (hole handicap 1 is hardest); a dot is one stroke
        {b.players.some((p) => p.hcp < 0) ? ", a ring is a stroke given back by a plus handicap" : ""}. The lowest net on a hole wins its skin outright. A tie
        means nobody wins that hole, and its money stays in the pot shared by the skins that were won.
      </p>

      <div className="-mx-5 overflow-x-auto px-5">
        <table className="w-full min-w-[640px] border-collapse">
          <thead>
            <tr className="border-b border-rule">
              <th className="label sticky left-0 z-10 w-[150px] bg-panel py-2 text-left font-semibold">Hole</th>
              {HOLES.map((i) => (
                <th key={i} className="num w-14 py-2 text-center text-[15px] font-bold">
                  {i + 1}
                </th>
              ))}
            </tr>
            <tr className="border-b border-rule">
              <th className="label sticky left-0 z-10 bg-panel py-1.5 text-left font-normal">Hole hcp</th>
              {HOLES.map((i) => (
                <th key={i} className="num py-1.5 text-center text-[13px] font-normal text-dim">
                  {b.holeHcps[i]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {players.map((p) => (
              <tr key={p.key} className={cn("border-t border-rule", !p.inSkins && "opacity-40")}>
                <td className="sticky left-0 z-10 bg-panel py-2 pr-3">
                  <div className="name max-w-[140px] truncate text-[16px] leading-tight">{p.name}</div>
                  <div className="label mt-0.5 text-[9px]">
                    hcp {p.hcp}
                    {!p.inSkins && " · not in skins"}
                  </div>
                </td>
                {HOLES.map((i) => {
                  const h = b.holes[i];
                  const g = p.gross[i];
                  const n = p.net[i];
                  const won = p.inSkins && h?.winner === p.key;
                  const tied = p.inSkins && !!h?.tiedWith.includes(p.key);
                  return (
                    <td key={i} className="p-0.5">
                      <div
                        className={cn(
                          "relative flex h-12 flex-col items-center justify-center",
                          won && "bg-gold/15 outline outline-1 outline-gold",
                          tied && "outline outline-1 outline-dashed outline-dim",
                        )}
                        title={
                          g === null
                            ? undefined
                            : `${p.name} H${i + 1}: gross ${g}, ${p.strokes[i]} stroke${Math.abs(p.strokes[i]) === 1 ? "" : "s"}, net ${n}${won ? " — wins the skin" : tied ? " — tied low" : ""}`
                        }
                      >
                        {g === null ? (
                          <span className="text-faint">–</span>
                        ) : (
                          <>
                            <Dots n={p.strokes[i]} />
                            <span className="num text-[12px] leading-none text-dim">{g}</span>
                            <span className={cn("num mt-1 text-[17px] leading-none font-semibold", won && "text-gold")}>{n}</span>
                          </>
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="border-t border-rule">
              <td className="label sticky left-0 z-10 bg-panel py-2.5 text-ink">Skin</td>
              {HOLES.map((i) => {
                const h = b.holes[i];
                return (
                  <td key={i} className="px-0.5 py-2.5 text-center align-top">
                    {!h || h.net === null ? (
                      <span className="text-faint">–</span>
                    ) : h.winner ? (
                      <div>
                        <div className="name truncate text-[13px] leading-tight text-gold">{(nameOf.get(h.winner) ?? "?").split(" ")[0]}</div>
                        <div className="num text-[12px] text-dim">{money(b.perSkin)}</div>
                      </div>
                    ) : (
                      <div>
                        <div className="label text-[10px] text-ink">Tie</div>
                        <div className="num text-[12px] text-dim">net {h.net}</div>
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-dim">
        <span>Small number gross, big number net</span>
        <span className="flex items-center gap-1.5">
          <span className="size-3 bg-gold/15 outline outline-1 outline-gold" /> won the skin
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-3 outline outline-1 outline-dashed outline-dim" /> tied low, no skin
        </span>
        {out.length > 0 && <span>Dimmed: playing but not in skins</span>}
      </div>

      {settled &&
        (b.matches ? (
          <div className="mt-4 flex items-center gap-2 text-[14px] text-dim">
            <CircleCheck className="size-4 text-live" /> Recomputed from the signed scores just now: same winners and pot as the settled result.
          </div>
        ) : (
          <div className="mt-4 flex items-center gap-2 text-[14px] text-red">
            <CircleAlert className="size-4" /> Recomputed from the signed scores this doesn't match the settled result. Ask the commissioner to re-finalize the
            week.
          </div>
        ))}
    </div>
  );
}
