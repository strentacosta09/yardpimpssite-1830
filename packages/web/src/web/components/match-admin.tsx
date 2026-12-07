import { Check, ChevronDown, Flag, Grid3x3, PenLine, Pencil, RotateCcw, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import type { MatchView } from "../lib/types";
import { cn } from "../lib/utils";
import type { useMatchActions } from "../queries/matches";
import { useStoredToggle } from "../queries/prefs";
import { AdminScoreSheet } from "./admin-scores";
import { Field, FormError, SectionHead, Spin } from "./kit";
import { ResetMatch } from "./play/reset-match";
import { StrokePicker } from "./play/stroke-picker";

type Actions = ReturnType<typeof useMatchActions>;
const HOLES = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/** Commissioner tools on a match: start it, pick strokes, enter/override scores, settle differences, sign, correct. */
export function MatchAdmin({ m, a }: { m: MatchView; a: Actions }) {
  const live = m.live;
  const signedTeams = new Set(m.signoffs.map((s) => s.teamId));
  const canCorrect = m.status === "signed" && m.source === "live" && !!m.official;
  const [editStrokes, setEditStrokes] = useState(false);
  const [open, setOpen] = useStoredToggle("commissioner_panel", true);
  // Links from the admin Sign-off tab end in #commissioner — open the panel and scroll there once it exists.
  useEffect(() => {
    if (window.location.hash === "#commissioner") {
      setOpen(true);
      document.getElementById("commissioner")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [setOpen]);
  const scheduled = m.status === "scheduled" && m.week.status !== "rainout" && m.week.status !== "skipped";
  const lateCard = m.status === "decided";
  if (!live && !canCorrect && !scheduled && !lateCard) return null;
  const receiving = m.receivingTeamId === m.home.id ? m.home : m.receivingTeamId === m.away.id ? m.away : null;
  const running = m.season.status === "active" || m.season.status === "playoffs";
  return (
    <div id="commissioner" className="no-print mt-14 border border-gold/40 p-5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn("flex min-h-10 w-full items-center gap-2 text-left", open && "mb-5")}
      >
        <ShieldCheck className="size-4 text-gold" />
        <span className="label text-gold">Commissioner</span>
        {!open && (
          <span className="label ml-2 hidden text-faint sm:inline">{canCorrect ? "Correct scores" : lateCard ? "Enter the card" : "Run this match"}</span>
        )}
        <span className="label ml-auto flex items-center gap-1.5 text-dim">
          {open ? "Hide" : "Show"} <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
        </span>
      </button>
      {open && (
        <>
          {scheduled && (
            <div className="mb-2">
              <SectionHead label="Not started" title="Start this match" />
              <p className="mb-4 max-w-2xl text-[14px] text-dim">
                Starting locks tonight's handicaps and works out the strokes. Then you can pick the stroke holes and type the whole card in here — or leave it
                to the players on their phones.
              </p>
              {!running && (
                <p className="mb-4 text-[14px] text-red">
                  The {m.season.year} season is in {m.season.status}. Set it to Active on the admin Season tab before starting a match.
                </p>
              )}
              <button type="button" className="btn btn-solid" disabled={a.start.isPending || !running} onClick={() => a.start.mutate({ id: m.id })}>
                <Spin on={a.start.isPending} /> <Flag className="size-3.5" /> Start match
              </button>
              <FormError error={a.start.error} />
            </div>
          )}

          {lateCard && <LateCard m={m} a={a} />}

          {live && receiving && (!m.strokesPicked || editStrokes) && (
            <div className="mb-10">
              <StrokePicker m={m} a={a} who={receiving.label} onDone={() => setEditStrokes(false)} />
              {editStrokes && (
                <button type="button" className="btn btn-sm mt-3" onClick={() => setEditStrokes(false)}>
                  Cancel
                </button>
              )}
            </div>
          )}

          {live && m.strokesPicked && !editStrokes && (
            <>
              {receiving && (m.strokes ?? 0) > 0 && (
                <div className="mb-6 flex flex-wrap items-center gap-3 text-[14px] text-dim">
                  <span>
                    {receiving.label} get {m.strokes} on{" "}
                    <span className="num text-ink">
                      {m.strokeHoles
                        .map((n, i) => (n > 0 ? `${i + 1}${n > 1 ? `×${n}` : ""}` : null))
                        .filter(Boolean)
                        .join(", ")}
                    </span>
                  </span>
                  <button type="button" className="btn btn-sm" onClick={() => setEditStrokes(true)}>
                    <Pencil className="size-3" /> Change stroke holes
                  </button>
                </div>
              )}
              <AdminScoreSheet m={m} a={a} />
            </>
          )}

          {live && !editStrokes && live.homeFilled + live.awayFilled === 0 && <ResetMatch m={m} a={a} className="mb-8" />}

          {live && live.differences.length > 0 && (
            <div className="mb-8">
              <SectionHead label={`${live.differences.length} difference${live.differences.length === 1 ? "" : "s"}`} title="Settle the cards" />
              <p className="mb-4 text-[14px] text-dim">Picking a value writes it to both cards.</p>
              <div className="space-y-2">
                {live.differences.map((d) => (
                  <Resolve key={`${d.participant}#${d.hole}`} m={m} d={d} a={a} />
                ))}
              </div>
              <FormError error={a.resolve.error} />
            </div>
          )}

          {live && m.strokesPicked && (
            <div className="mb-2">
              <SectionHead label="Sign-off" title="Sign for a team" />
              {!live.ready && <p className="text-[14px] text-dim">Unlocks when both cards are complete with no differences.</p>}
              <div className="flex flex-wrap gap-2">
                {[m.home, m.away].map((t) => {
                  const done = signedTeams.has(t.id);
                  const busy = a.adminSign.isPending && a.adminSign.variables?.teamId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      className="btn"
                      disabled={!live.ready || done || a.adminSign.isPending}
                      onClick={() => a.adminSign.mutate({ id: m.id, teamId: t.id })}
                    >
                      {done ? (
                        <>
                          <Check className="size-3.5" /> {t.label} signed
                        </>
                      ) : (
                        <>Sign for {t.label}</>
                      )}
                      <Spin on={busy} />
                    </button>
                  );
                })}
              </div>
              <FormError error={a.adminSign.error} />
            </div>
          )}

          {canCorrect && <Correct m={m} a={a} />}
        </>
      )}
    </div>
  );
}

/** A playoff match settled by the commissioner's pick, with no card — enter the card if it turns up. */
function LateCard({ m, a }: { m: MatchView; a: Actions }) {
  const [sure, setSure] = useState(false);
  const winner = m.playoff?.winnerTeamId === m.home.id ? m.home.label : m.playoff?.winnerTeamId === m.away.id ? m.away.label : "your pick";
  const title = m.playoff && /champ/i.test(m.playoff.label) ? `the ${m.playoff.label}` : "the round";
  return (
    <div className="mb-2">
      <SectionHead label="No card entered" title="Enter the card" />
      <p className="mb-4 max-w-2xl text-[14px] text-dim">
        If the card turns up, start the match here and type it in. Handicaps and strokes are worked out as for any match, then you settle any differences and
        sign for both teams. Once it's signed, the card decides {title} — if it disagrees with your pick ({winner}), the result changes to match the card.
      </p>
      <p className="mb-4 max-w-2xl text-[14px] text-dim">
        Started it by mistake? Use "Reset the match" before anyone enters a score and it goes back to your pick with no card.
      </p>
      {sure ? (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-solid" disabled={a.start.isPending} onClick={() => a.start.mutate({ id: m.id })}>
            <Spin on={a.start.isPending} /> <Flag className="size-3.5" /> Start and enter the card
          </button>
          <button type="button" className="btn" disabled={a.start.isPending} onClick={() => setSure(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <button type="button" className="btn" onClick={() => setSure(true)}>
          <PenLine className="size-3.5" /> Enter the card
        </button>
      )}
      <FormError error={a.start.error} />
    </div>
  );
}

function Resolve({ m, d, a }: { m: MatchView; d: NonNullable<MatchView["live"]>["differences"][number]; a: Actions }) {
  const [custom, setCustom] = useState("");
  const busy = a.resolve.isPending && a.resolve.variables?.participant === d.participant && a.resolve.variables?.hole === d.hole;
  const go = (gross: number) => a.resolve.mutate({ id: m.id, participant: d.participant, hole: d.hole, gross });
  const opt = (v: number | null, team: MatchView["home"]) =>
    v === null ? (
      <span className="label px-2">{team.label} · blank</span>
    ) : (
      <button type="button" className="btn btn-sm" disabled={a.resolve.isPending} onClick={() => go(v)}>
        <span className="max-w-[8rem] truncate normal-case tracking-normal text-dim">{team.label}</span>
        <span className="num text-[15px]">{v}</span>
      </button>
    );
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-rule pt-2">
      <div className="min-w-[150px]">
        <span className="num mr-2 font-bold">H{d.hole}</span>
        <span className="name text-[16px]">{d.name}</span>
      </div>
      {opt(d.home, m.home)}
      {opt(d.away, m.away)}
      <form
        className="flex items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number(custom);
          if (Number.isInteger(n) && n >= 1 && n <= 15) go(n);
        }}
      >
        <input
          className="num w-16 py-1.5"
          inputMode="numeric"
          placeholder="other"
          value={custom}
          onChange={(e) => setCustom(e.target.value.replace(/\D/g, ""))}
        />
        <button type="submit" className="btn btn-sm" disabled={!custom || a.resolve.isPending}>
          Set
        </button>
      </form>
      <Spin on={busy} />
    </div>
  );
}

function Correct({ m, a }: { m: MatchView; a: Actions }) {
  const [mode, setMode] = useState<"hole" | "card">("hole");
  return (
    <div className="mt-2">
      <SectionHead label="After sign-off" title="Correct scores" />
      <p className="mb-4 max-w-2xl text-[14px] text-dim">
        Fix one hole, or open the whole card and change as many scores — and the stroke holes — as you need in one go. Points, handicaps, standings and side
        bets recalculate, and every change shows on this page with your reason.
      </p>
      <div className="mb-5 flex gap-2">
        <button
          type="button"
          className={mode === "hole" ? "btn btn-sm btn-solid" : "btn btn-sm"}
          aria-pressed={mode === "hole"}
          onClick={() => setMode("hole")}
        >
          <PenLine className="size-3" /> One hole
        </button>
        <button
          type="button"
          className={mode === "card" ? "btn btn-sm btn-solid" : "btn btn-sm"}
          aria-pressed={mode === "card"}
          onClick={() => setMode("card")}
        >
          <Grid3x3 className="size-3" /> Whole card
        </button>
      </div>
      {mode === "hole" ? <CorrectHole m={m} a={a} /> : <CorrectCard m={m} a={a} />}
    </div>
  );
}

function CorrectHole({ m, a }: { m: MatchView; a: Actions }) {
  const players = [...m.home.players, ...m.away.players];
  const [participant, setP] = useState(players[0]?.key ?? "");
  const [hole, setHole] = useState(1);
  const [gross, setGross] = useState("");
  const [reason, setReason] = useState("");
  const current = m.official?.grid[participant]?.[hole - 1] ?? null;
  const n = Number(gross);
  const valid = Number.isInteger(n) && n >= 1 && n <= 15 && n !== current && reason.trim().length > 2;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        a.correct.mutate(
          { id: m.id, participant, hole, gross: n, reason: reason.trim() },
          {
            onSuccess: () => {
              setGross("");
              setReason("");
            },
          },
        );
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[1.4fr_0.6fr_0.6fr]">
        <Field label="Player">
          <select value={participant} onChange={(e) => setP(e.target.value)} className="min-h-[44px]">
            {players.map((p) => (
              <option key={p.key} value={p.key}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Hole">
          <select value={hole} onChange={(e) => setHole(Number(e.target.value))} className="min-h-[44px]">
            {HOLES.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
        </Field>
        <Field label={`New (now ${current ?? "—"})`}>
          <input className="num min-h-[44px]" inputMode="numeric" value={gross} onChange={(e) => setGross(e.target.value.replace(/\D/g, "").slice(0, 2))} />
        </Field>
      </div>
      <Field label="Reason (required)" className="mt-4">
        <input
          className="min-h-[44px]"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Neil's 5 on 6 was a 4 — confirmed with both teams"
        />
      </Field>
      <div className="mt-4 flex items-center gap-3">
        <button type="submit" className="btn btn-solid" disabled={!valid || a.correct.isPending}>
          <PenLine className="size-3.5" /> Save correction <Spin on={a.correct.isPending} />
        </button>
        {a.correct.isSuccess && <span className="label text-live">Saved</span>}
      </div>
      <FormError error={a.correct.error} />
    </form>
  );
}

/** The whole official card as an editable grid — change any number of scores and the stroke holes, one reason, one save. */
function CorrectCard({ m, a }: { m: MatchView; a: Actions }) {
  const players = [...m.home.players.map((p) => ({ ...p, team: m.home.label })), ...m.away.players.map((p) => ({ ...p, team: m.away.label }))];
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [strokeEdits, setStrokeEdits] = useState<Record<number, string>>({});
  const [reason, setReason] = useState("");
  const [saved, setSaved] = useState<{ scores: number; strokes: number } | null>(null);

  // scores
  const base = (key: string, h: number) => m.official?.grid[key]?.[h - 1] ?? null;
  const shown = (key: string, h: number) => {
    const k = `${key}#${h}`;
    if (k in edits) return edits[k];
    const v = base(key, h);
    return v === null ? "" : String(v);
  };
  const ok = (s: string) => {
    const v = Number(s);
    return s !== "" && Number.isInteger(v) && v >= 1 && v <= 15;
  };
  const cells = players.flatMap((p) => HOLES.map((h) => ({ key: p.key, h, s: shown(p.key, h) })));
  const invalid = cells.some((c) => !ok(c.s));
  const entries = cells.filter((c) => ok(c.s) && Number(c.s) !== base(c.key, c.h)).map((c) => ({ participant: c.key, hole: c.h, gross: Number(c.s) }));

  // stroke holes (receiving team) — same rules as picking them before the round
  const receiving = m.receivingTeamId === m.home.id ? m.home : m.receivingTeamId === m.away.id ? m.away : null;
  const totalStrokes = receiving ? (m.strokes ?? 0) : 0;
  const hasStrokes = totalStrokes > 0;
  const maxPer = Math.max(1, Math.ceil(totalStrokes / 9));
  const minPer = totalStrokes > 9 ? 1 : 0;
  const strokeShown = (h: number) => (h in strokeEdits ? strokeEdits[h] : String(m.strokeHoles[h - 1] ?? 0));
  const strokeVal = HOLES.map((h) => (strokeShown(h) === "" ? 0 : Number(strokeShown(h))));
  const strokeBadHole = (h: number) => {
    const v = strokeVal[h - 1];
    return strokeShown(h) === "" || v < minPer || v > maxPer;
  };
  const placed = strokeVal.reduce((x, y) => x + y, 0);
  const strokeDiff = HOLES.filter((h) => strokeVal[h - 1] !== (m.strokeHoles[h - 1] ?? 0)).length;
  const strokesInvalid = hasStrokes && (HOLES.some(strokeBadHole) || placed !== totalStrokes);
  const strokeRule = `${maxPer === 1 ? "max 1 a hole" : `up to ${maxPer} a hole`}${minPer ? ", at least 1 on every hole" : ""}`;

  const changes = entries.length + strokeDiff;
  const valid = !invalid && !strokesInvalid && changes > 0 && reason.trim().length > 2;
  const busy = a.correctCard.isPending;
  const reset = () => {
    setEdits({});
    setStrokeEdits({});
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        a.correctCard.mutate(
          { id: m.id, entries, reason: reason.trim(), strokes: hasStrokes && strokeDiff ? strokeVal : undefined },
          {
            onSuccess: (r) => {
              reset();
              setReason("");
              setSaved({ scores: r.changed, strokes: r.strokesChanged });
            },
          },
        );
      }}
    >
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
              <th className="label py-1.5 pr-3 text-left font-normal">Par · hcp</th>
              {HOLES.map((h, i) => (
                <th key={h} className="px-0.5 py-1.5 text-center font-normal">
                  <span className="num text-[13px] text-dim">{m.holes[i]?.par ?? "–"}</span>
                  <span className="num ml-1 text-[11px] text-faint">{m.holes[i]?.hcp ?? ""}</span>
                </th>
              ))}
              <th className="py-1.5" aria-label="Par total">
                <span className="num block text-right text-[13px] text-dim">{m.holes.reduce((x, y) => x + y.par, 0) || "–"}</span>
              </th>
            </tr>
            {hasStrokes && receiving && (
              <tr className="border-b-2 border-rule">
                <th className="py-2 pr-3 text-left font-normal">
                  <div className="label text-gold">Strokes</div>
                  <div className="label mt-0.5 max-w-[11rem] truncate text-[9px]">{receiving.label}</div>
                </th>
                {HOLES.map((h) => {
                  const s = strokeShown(h);
                  const bad = strokeBadHole(h);
                  const edited = !bad && strokeVal[h - 1] !== (m.strokeHoles[h - 1] ?? 0);
                  return (
                    <td key={h} className="px-0.5 py-1.5 text-center">
                      <input
                        aria-label={`Strokes on hole ${h}`}
                        title={edited ? `Was ${m.strokeHoles[h - 1] ?? 0}` : undefined}
                        className={cn("num w-11 px-0 py-1.5 text-center text-[15px] text-dim", edited && "border-gold text-gold", bad && "border-red text-red")}
                        inputMode="numeric"
                        value={s}
                        onChange={(e) => {
                          const v = e.target.value.replace(/\D/g, "").slice(0, 1);
                          setSaved(null);
                          setStrokeEdits((cur) => ({ ...cur, [h]: v }));
                        }}
                      />
                    </td>
                  );
                })}
                <td className="num px-2 text-right text-[15px] font-bold">
                  <span className={placed !== totalStrokes ? "text-red" : undefined}>{placed}</span>
                  <span className="text-faint">/{totalStrokes}</span>
                </td>
              </tr>
            )}
          </thead>
          <tbody>
            {players.map((p, pi) => {
              const total = HOLES.reduce((acc, h) => acc + (ok(shown(p.key, h)) ? Number(shown(p.key, h)) : 0), 0);
              const was = HOLES.reduce((acc, h) => acc + (base(p.key, h) ?? 0), 0);
              return (
                <tr key={p.key} className={cn("border-b border-rule", pi === m.home.players.length && "border-t-2 border-t-rule")}>
                  <th className="py-2 pr-3 text-left font-normal">
                    <div className="name text-[16px] leading-tight">{p.name}</div>
                    <div className="label mt-0.5 max-w-[11rem] truncate text-[9px]">{p.team}</div>
                  </th>
                  {HOLES.map((h) => {
                    const k = `${p.key}#${h}`;
                    const s = shown(p.key, h);
                    const bad = !ok(s);
                    const edited = !bad && Number(s) !== base(p.key, h);
                    return (
                      <td key={h} className="px-0.5 py-1.5 text-center">
                        <input
                          aria-label={`${p.name}, hole ${h}`}
                          title={edited ? `Was ${base(p.key, h) ?? "blank"}` : undefined}
                          className={cn("num w-11 px-0 py-2 text-center text-[17px]", edited && "border-gold text-gold", bad && "border-red text-red")}
                          inputMode="numeric"
                          value={s}
                          onChange={(e) => {
                            const v = e.target.value.replace(/\D/g, "").slice(0, 2);
                            setSaved(null);
                            setEdits((cur) => ({ ...cur, [k]: v }));
                          }}
                        />
                      </td>
                    );
                  })}
                  <td className="num px-2 text-right text-[17px] font-bold">
                    <span className={total !== was ? "text-gold" : undefined}>{total || "–"}</span>
                    {total !== was && <div className="text-[11px] font-normal text-faint">was {was}</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {hasStrokes && receiving && (
        <p className={cn("mt-2 text-[13px]", strokesInvalid ? "text-red" : "text-faint")}>
          {receiving.label} get {totalStrokes} stroke{totalStrokes === 1 ? "" : "s"} — {strokeRule}.{placed !== totalStrokes && ` ${placed} placed.`}
        </p>
      )}
      {invalid && <p className="mt-2 text-[14px] text-red">Every hole needs a score from 1 to 15.</p>}
      <Field label="Reason (required)" className="mt-5">
        <input
          className="min-h-[44px]"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Paper card re-checked with both captains — holes 4 to 7 were entered a row off"
        />
      </Field>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-solid" disabled={!valid || busy}>
          {busy ? <Spin on /> : <PenLine className="size-3.5" />} Save {changes || ""} correction{changes === 1 ? "" : "s"}
        </button>
        {changes > 0 && (
          <button type="button" className="btn btn-sm" disabled={busy} onClick={reset}>
            <RotateCcw className="size-3" /> Reset
          </button>
        )}
        {saved !== null && !busy && (
          <span className="label text-live">
            Saved ·{" "}
            {[
              saved.scores && `${saved.scores} score${saved.scores === 1 ? "" : "s"}`,
              saved.strokes && `${saved.strokes} stroke hole${saved.strokes === 1 ? "" : "s"}`,
            ]
              .filter(Boolean)
              .join(", ")}{" "}
            changed
          </span>
        )}
      </div>
      <FormError error={a.correctCard.error} />
    </form>
  );
}
