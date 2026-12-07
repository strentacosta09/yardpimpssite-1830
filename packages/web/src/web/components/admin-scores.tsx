import { Check, Save } from "lucide-react";
import { useState } from "react";
import type { MatchView } from "../lib/types";
import { cn } from "../lib/utils";
import type { useMatchActions } from "../queries/matches";
import { FormError, SectionHead, Spin } from "./kit";

type Actions = ReturnType<typeof useMatchActions>;
const HOLES = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/**
 * Commissioner score sheet for a started, unsigned match: every player × every hole in one grid.
 * Saving writes exactly what's shown to BOTH team cards, so it doubles as entering a paper card and
 * overriding anything either team typed.
 */
export function AdminScoreSheet({ m, a }: { m: MatchView; a: Actions }) {
  const live = m.live!;
  const players = [...m.home.players.map((p) => ({ ...p, team: m.home.label })), ...m.away.players.map((p) => ({ ...p, team: m.away.label }))];
  const [edits, setEdits] = useState<Record<string, string>>({});

  const cardVal = (side: "home" | "away", key: string, h: number) => (side === "home" ? live.homeCard : live.awayCard)[key]?.[h - 1] ?? null;
  const base = (key: string, h: number) => cardVal("home", key, h) ?? cardVal("away", key, h);
  const shown = (key: string, h: number): string => {
    const k = `${key}#${h}`;
    if (k in edits) return edits[k];
    const v = base(key, h);
    return v === null ? "" : String(v);
  };
  const parsed = (s: string) => (s === "" ? null : Number(s));

  // Every cell where either card differs from what's on screen gets written to both.
  const entries = players.flatMap((p) =>
    HOLES.flatMap((h) => {
      const v = parsed(shown(p.key, h));
      if (v !== null && (!Number.isInteger(v) || v < 1 || v > 15)) return [];
      return cardVal("home", p.key, h) !== v || cardVal("away", p.key, h) !== v ? [{ participant: p.key, hole: h, gross: v }] : [];
    }),
  );
  const invalid = players.some((p) =>
    HOLES.some((h) => {
      const v = parsed(shown(p.key, h));
      return v !== null && (!Number.isInteger(v) || v < 1 || v > 15);
    }),
  );
  const allFilled = players.every((p) => HOLES.every((h) => shown(p.key, h) !== ""));
  const save = (signBoth: boolean) =>
    a.setScores.mutate(
      { id: m.id, entries, signBoth },
      {
        onSuccess: () => {
          setEdits({});
        },
      },
    );
  const busy = a.setScores.isPending;
  const lastSigned = a.setScores.isSuccess && a.setScores.variables?.signBoth;

  return (
    <div className="mb-10">
      <SectionHead label="Enter or override" title="Score sheet" />
      <p className="mb-5 max-w-2xl text-[14px] text-dim">
        Type a paper card in, or change any score either team entered. Saving writes what you see here to both team cards (and clears any signatures so
        they can re-check). Red cells are where the two cards disagree right now.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse">
          <thead>
            <tr className="border-b border-rule">
              <th className="label py-2 pr-3 text-left font-normal">Hole</th>
              {HOLES.map((h) => (
                <th key={h} className="num px-0.5 py-2 text-center text-[15px] font-bold">
                  {h}
                </th>
              ))}
              <th className="label px-2 py-2 text-right font-normal">Tot</th>
            </tr>
            <tr className="border-b border-rule">
              <th className="label py-1.5 pr-3 text-left font-normal">Par · strokes</th>
              {HOLES.map((h, i) => (
                <th key={h} className="px-0.5 py-1.5 text-center font-normal">
                  <span className="num text-[13px] text-dim">{m.holes[i]?.par ?? "–"}</span>
                  {m.strokeHoles[i] > 0 && <span className="num ml-1 text-[12px] text-gold">+{m.strokeHoles[i]}</span>}
                </th>
              ))}
              <th className="py-1.5" aria-label="Par total">
                <span className="num block text-right text-[13px] text-dim">{m.holes.reduce((x, y) => x + y.par, 0) || "–"}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {players.map((p, pi) => {
              const total = HOLES.reduce((acc, h) => acc + (parsed(shown(p.key, h)) ?? 0), 0);
              return (
                <tr key={p.key} className={cn("border-b border-rule", pi === m.home.players.length && "border-t-2 border-t-rule")}>
                  <th className="py-2 pr-3 text-left font-normal">
                    <div className="name text-[16px] leading-tight">{p.name}</div>
                    <div className="label mt-0.5 max-w-[11rem] truncate text-[9px]">{p.team}</div>
                  </th>
                  {HOLES.map((h) => {
                    const hv = cardVal("home", p.key, h);
                    const av = cardVal("away", p.key, h);
                    const differs = hv !== null && av !== null && hv !== av;
                    const k = `${p.key}#${h}`;
                    const edited = k in edits && parsed(edits[k]) !== base(p.key, h);
                    return (
                      <td key={h} className="px-0.5 py-1.5 text-center">
                        <input
                          aria-label={`${p.name}, hole ${h}`}
                          title={differs ? `Cards differ: ${m.home.label} ${hv}, ${m.away.label} ${av}` : undefined}
                          className={cn(
                            "num w-11 px-0 py-2 text-center text-[17px]",
                            differs && !edited && "border-red text-red",
                            edited && "border-gold text-gold",
                          )}
                          inputMode="numeric"
                          value={shown(p.key, h)}
                          onChange={(e) => {
                            const v = e.target.value.replace(/\D/g, "").slice(0, 2);
                            setEdits((cur) => ({ ...cur, [k]: v }));
                          }}
                        />
                      </td>
                    );
                  })}
                  <td className="num px-2 text-right text-[17px] font-bold">{total || "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" className="btn" disabled={busy || invalid || entries.length === 0} onClick={() => save(false)}>
          {busy && !a.setScores.variables?.signBoth ? <Spin on /> : <Save className="size-3.5" />} Save to both cards
          {entries.length > 0 && <span className="num text-dim">· {entries.length}</span>}
        </button>
        <button type="button" className="btn btn-solid" disabled={busy || invalid || !allFilled} onClick={() => save(true)}>
          {busy && a.setScores.variables?.signBoth ? <Spin on /> : <Check className="size-3.5" />} Save &amp; sign off both teams
        </button>
        {a.setScores.isSuccess && !busy && <span className="label text-live">{lastSigned ? "Signed — official" : "Saved"}</span>}
      </div>
      {invalid && <p className="mt-2 text-[14px] text-red">Scores must be 1–15.</p>}
      {!allFilled && <p className="mt-2 text-[13px] text-faint">Sign-off unlocks once every hole has a score.</p>}
      <FormError error={a.setScores.error} />
    </div>
  );
}
