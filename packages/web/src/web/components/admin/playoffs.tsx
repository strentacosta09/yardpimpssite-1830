import { Calendar, Check, Lock, Pencil, Plus, RefreshCw, Trash2, Trophy, Undo2, X } from "lucide-react";
import { useState } from "react";
import { Link } from "wouter";
import { fmtDate } from "../../lib/format";
import type { AdminSeasonDetail } from "../../lib/types";
import { cn } from "../../lib/utils";
import {
  useAdminSeason,
  useSeasonDecideMatchup,
  useSeasonDeleteRound,
  useSeasonGeneratePlayoffs,
  useSeasonSaveRound,
  useSeasonScheduleRound,
  useSeasonSetPlayoffFormat,
  useSeasonSetPlayoffHcpLock,
  useSeasonTallyPlayoffs,
  useSeasonTallyRound,
  useSeasonUnscheduleRound,
} from "../../queries/admin";
import { ErrorBox, Field, FormError, Loading, Spin } from "../kit";
import { ConfirmButton, Note, numOrNull, Panel } from "./shared";

type D = AdminSeasonDetail;
type R = D["bracket"][number];
type M = R["matchups"][number];
type FormatId = keyof D["playoffFormats"];

export function PlayoffsTab({ seasonId }: { seasonId: number }) {
  const d = useAdminSeason(seasonId);
  if (d.isLoading) return <Loading label="Loading playoffs" />;
  if (d.error) return <ErrorBox error={d.error} retry={() => d.refetch()} />;
  if (!d.data) return null;
  const summary = d.data.season.detail === "summary" || !d.data.weeks.length;
  return (
    <div key={seasonId}>
      {!summary && <FormatPanel d={d.data} />}
      {!summary && <HcpLockPanel d={d.data} />}
      <BracketPanel d={d.data} manualOnly={summary} />
      <Champion d={d.data} />
    </div>
  );
}

/* ---------------- Format ---------------- */

function FormatPanel({ d }: { d: D }) {
  const set = useSeasonSetPlayoffFormat();
  const locked = d.bracket.some((r) => r.scheduled);
  const current = d.season.playoffFormat as FormatId;
  const [rebuilt, setRebuilt] = useState<boolean | null>(null);
  const ids = Object.keys(d.playoffFormats) as FormatId[];
  const need = d.playoffFormats[current]?.teams ?? 4;
  return (
    <Panel
      title="Playoff format"
      right={
        locked ? (
          <span className="label inline-flex items-center gap-1.5">
            <Lock className="size-3" /> Locked — playoff weeks are on the calendar
          </span>
        ) : (
          set.isPending && <Spin on />
        )
      }
    >
      <div className="grid gap-3 md:grid-cols-3">
        {ids.map((id) => {
          const f = d.playoffFormats[id];
          const on = id === current;
          return (
            <button
              key={id}
              type="button"
              disabled={locked || set.isPending || on}
              aria-pressed={on}
              onClick={() => {
                setRebuilt(null);
                set.mutate({ seasonId: d.season.id, format: id }, { onSuccess: (r) => setRebuilt(r.rebuilt) });
              }}
              className={cn(
                "flex flex-col items-start gap-2 border p-4 text-left transition-colors",
                on ? "border-white bg-white/[0.06]" : "border-rule hover:border-white/50",
                locked && !on && "opacity-50",
              )}
            >
              <span className="flex w-full items-center justify-between gap-2">
                <span className="font-display text-[17px] font-bold leading-tight">{f.name}</span>
                {on && <Check className="size-4 shrink-0 text-live" />}
              </span>
              <span className="label">{f.teams} teams</span>
              <ul className="space-y-1 text-[13px] leading-snug text-dim">
                {f.rules.map((r) => (
                  <li key={r}>· {r}</li>
                ))}
              </ul>
            </button>
          );
        })}
      </div>
      <Note className="mt-4">
        One-week rounds score as a normal 22-point match. Two-week rounds are two full 22-point matches — each week has its own match and medal points — added
        up: 44 points, 23 to advance. A two-week Championship is the exception: one 18-hole match where hole points add up over both weeks, then 2 for the match
        and 2 for medal (lower combined gross) — 40 points, 21 to win. Level on points goes to lower combined net, then your call.
      </Note>
      {rebuilt !== null && (
        <Note className="mt-2 text-live">
          {rebuilt
            ? "Format saved — the bracket was rebuilt to match."
            : d.bracket.length
              ? "Format saved. The bracket already has results, so it was left as is — Rebuild from standings to start it over."
              : "Format saved. Generate the bracket below."}
        </Note>
      )}
      <FormError error={set.error} />
      <Seeds d={d} need={need} />
    </Panel>
  );
}

const HCP_OPTIONS = [
  { locked: false, name: "Keep updating", rule: "Playoff rounds count toward handicaps like any other week." },
  { locked: true, name: "Lock at end of regular season", rule: "Playoff rounds are recorded but don't change anyone's handicap." },
];

function HcpLockPanel({ d }: { d: D }) {
  const set = useSeasonSetPlayoffHcpLock();
  const current = d.season.lockPlayoffHcps;
  const [saved, setSaved] = useState<{ locked: boolean; resnapshot: boolean } | null>(null);
  return (
    <Panel
      title="Playoff handicaps"
      right={
        set.isPending ? (
          <Spin on />
        ) : (
          current && (
            <span className="label inline-flex items-center gap-1.5">
              <Lock className="size-3" /> Locked
            </span>
          )
        )
      }
    >
      <div className="grid gap-3 md:grid-cols-2">
        {HCP_OPTIONS.map((o) => {
          const on = o.locked === current;
          return (
            <button
              key={String(o.locked)}
              type="button"
              disabled={set.isPending || on}
              aria-pressed={on}
              onClick={() => {
                setSaved(null);
                set.mutate({ seasonId: d.season.id, locked: o.locked }, { onSuccess: (r) => setSaved(r) });
              }}
              className={cn(
                "flex flex-col items-start gap-2 border p-4 text-left transition-colors",
                on ? "border-white bg-white/[0.06]" : "border-rule hover:border-white/50",
              )}
            >
              <span className="flex w-full items-center justify-between gap-2">
                <span className="font-display text-[17px] font-bold leading-tight">{o.name}</span>
                {on && <Check className="size-4 shrink-0 text-live" />}
              </span>
              <span className="text-[13px] leading-snug text-dim">{o.rule}</span>
            </button>
          );
        })}
      </div>
      <Note className="mt-4">
        When locked, everyone plays the playoffs on their end-of-regular-season handicap, and that's the final handicap that seeds next season. Matches already
        started keep the numbers they were frozen with. Can be changed any time.
      </Note>
      {saved && (
        <Note className="mt-2 text-live">
          {saved.locked ? "Handicaps locked at the end of the regular season." : "Playoff rounds now count toward handicaps."}
          {saved.resnapshot && " Final handicaps were re-saved, so history and next season's seeds follow."}
        </Note>
      )}
      <FormError error={set.error} />
    </Panel>
  );
}

function Seeds({ d, need }: { d: D; need: number }) {
  if (!d.standings.length) return null;
  return (
    <div className="mt-5 border-t border-rule pt-4">
      <div className="label mb-2">Seeding · regular-season standings</div>
      <div className="flex flex-wrap gap-x-5 gap-y-1.5">
        {d.standings.map((r, i) => (
          <span key={r.teamId} className={cn("inline-flex items-baseline gap-1.5 text-[14px]", i >= need && "text-faint line-through")}>
            <span className="num font-bold">{i + 1}</span>
            <span className="name text-[16px]">{r.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/* ---------------- Bracket ---------------- */

function BracketPanel({ d, manualOnly }: { d: D; manualOnly: boolean }) {
  const gen = useSeasonGeneratePlayoffs();
  const tallyAll = useSeasonTallyPlayoffs();
  const [adding, setAdding] = useState(false);
  const rounds = d.bracket;
  const scheduled = rounds.some((r) => r.scheduled);
  const regularDone = d.weeks.filter((w) => w.kind === "regular").every((w) => w.status === "final" || w.status === "skipped" || w.status === "rainout");
  return (
    <Panel
      title="Bracket"
      right={
        <span className="flex flex-wrap gap-2">
          {!manualOnly && rounds.length > 0 && !scheduled && (
            <ConfirmButton
              message="Throw away these rounds and rebuild from the standings?"
              yes="Rebuild"
              className="btn-sm"
              pending={gen.isPending}
              onConfirm={() => gen.mutate({ seasonId: d.season.id, replace: true })}
            >
              <Spin on={gen.isPending} /> <RefreshCw className="size-3.5" /> Rebuild from standings
            </ConfirmButton>
          )}
          {scheduled && (
            <button type="button" className="btn btn-sm" disabled={tallyAll.isPending} onClick={() => tallyAll.mutate({ seasonId: d.season.id })}>
              <Spin on={tallyAll.isPending} /> <RefreshCw className="size-3.5" /> Re-tally
            </button>
          )}
        </span>
      }
    >
      {rounds.length === 0 && !manualOnly && (
        <div className="flex flex-col items-start gap-3">
          <Note>
            No bracket yet. Generate it from the {regularDone ? "final" : "current"} standings using the{" "}
            <b className="text-ink">{d.playoffFormats[d.season.playoffFormat as FormatId]?.name ?? "Top 4"}</b> format.
            {!regularDone && " The regular season isn't finished — seeds may still change, and you can rebuild until a round is scheduled."}
          </Note>
          <button type="button" className="btn btn-solid" disabled={gen.isPending} onClick={() => gen.mutate({ seasonId: d.season.id })}>
            <Spin on={gen.isPending} /> <Trophy className="size-3.5" /> Generate bracket
          </button>
        </div>
      )}
      {rounds.length === 0 && manualOnly && <Note>No playoff results entered. Add each round with its matchups and winners.</Note>}
      <FormError error={gen.error ?? tallyAll.error} />

      <div className="space-y-6">
        {rounds.map((r, i) => (
          <RoundBlock key={r.id} d={d} r={r} last={i === rounds.length - 1} prev={rounds[i - 1]} />
        ))}
      </div>

      <div className="mt-6 border-t border-rule pt-4">
        {adding ? (
          <RoundEditor d={d} onDone={() => setAdding(false)} order={(rounds[rounds.length - 1]?.order ?? 0) + 1} />
        ) : (
          <button type="button" className="btn btn-sm" onClick={() => setAdding(true)}>
            <Plus className="size-3.5" /> Add a round by hand
          </button>
        )}
        <Note className="mt-2 text-[13px]">For past years or anything the formats don't cover: enter the matchups, points and winners directly.</Note>
      </div>
    </Panel>
  );
}

function RoundBlock({ d, r, last, prev }: { d: D; r: R; last: boolean; prev?: R }) {
  const [editing, setEditing] = useState(false);
  const tally = useSeasonTallyRound();
  const unschedule = useSeasonUnscheduleRound();
  const del = useSeasonDeleteRound();
  const started = r.matchups.some((m) => m.games.some((g) => g.status !== "scheduled" && g.status !== "decided"));
  const ready = r.matchups.length > 0 && r.matchups.every((m) => m.b);
  if (editing) return <RoundEditor d={d} round={r} order={r.order} onDone={() => setEditing(false)} />;
  return (
    <div className="border border-rule">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule px-4 py-3">
        <span className="font-display text-[19px] font-bold">{r.label}</span>
        <span className="label">
          {r.scheduled
            ? `${r.dates.length} wk${r.dates.length === 1 ? "" : "s"} · ${r.total} pts · ${r.toWin} to win`
            : r.weeks
              ? `${r.weeks} wk planned`
              : "result only"}
        </span>
        <span className={cn("label", r.status === "complete" ? "text-live" : r.status === "active" ? "text-ink" : "")}>{r.status}</span>
        {r.scheduled && r.dates[0] && <span className="label">{r.dates.map((x) => fmtDate(x)).join(" · ")}</span>}
        <span className="ml-auto flex flex-wrap gap-2">
          {r.scheduled && (
            <button type="button" className="btn btn-sm" disabled={tally.isPending} onClick={() => tally.mutate({ roundId: r.id })}>
              <Spin on={tally.isPending} /> Tally
            </button>
          )}
          {r.scheduled && !started && (
            <ConfirmButton
              message="Take this round off the calendar? Its weeks and matches are deleted."
              yes="Unschedule"
              danger
              className="btn-sm"
              pending={unschedule.isPending}
              onConfirm={() => unschedule.mutate({ roundId: r.id })}
            >
              <Spin on={unschedule.isPending} /> <Undo2 className="size-3.5" /> Unschedule
            </ConfirmButton>
          )}
          {!r.scheduled && (
            <button type="button" className="btn btn-sm" onClick={() => setEditing(true)}>
              <Pencil className="size-3.5" /> Edit
            </button>
          )}
          {!started && (
            <ConfirmButton
              message={`Delete ${r.label}?`}
              yes="Delete"
              danger
              className="btn-sm"
              label={`Delete ${r.label}`}
              pending={del.isPending}
              onConfirm={() => del.mutate({ roundId: r.id })}
            >
              <Spin on={del.isPending} /> <Trash2 className="size-3.5" />
            </ConfirmButton>
          )}
        </span>
      </div>
      <div className="px-4">
        <FormError error={tally.error ?? unschedule.error ?? del.error} />
      </div>

      {r.matchups.length === 0 ? (
        <div className="px-4 py-4 text-[14px] text-dim">
          Pairings fill in automatically once {prev ? `${prev.label} is decided` : "the round before is decided"}.
        </div>
      ) : (
        <div>
          {r.matchups.map((m) => (
            <MatchupRow key={m.id} m={m} />
          ))}
        </div>
      )}

      {!r.scheduled && ready && r.status !== "complete" && <ScheduleRow d={d} r={r} last={last} />}
      {r.scheduled && r.matchups.some((m) => m.decidedBy === "points" || m.decidedBy === "net") && (
        <p className="border-t border-rule px-4 py-2.5 text-[13px] text-dim">
          Results won on the course stand — to change one, correct the scores from the match page.
        </p>
      )}
    </div>
  );
}

function MatchupRow({ m }: { m: M }) {
  const decide = useSeasonDecideMatchup();
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<number | null>(m.winnerTeamId);
  const [note, setNote] = useState(m.note ?? "");
  const needsCall = m.tied && !m.winnerTeamId;
  // a result on the course (points or net) stands — fix it with a score correction; anything else (ties, unplayed, forfeits) is the commissioner's call
  const settled = m.decidedBy === "points" || m.decidedBy === "net";
  const canDecide = !!m.b && !settled;
  const side = (t: NonNullable<M["b"]>, pts: number | null, soFar: number | undefined) => {
    const won = m.winnerTeamId === t.id;
    const lost = m.winnerTeamId !== null && !won;
    return (
      <span className={cn("flex min-w-0 items-baseline gap-2", lost && "text-faint")}>
        <span className="name truncate text-[17px]">{t.label}</span>
        {won && <Check className="size-3.5 shrink-0 text-live" />}
        <span className="num ml-auto text-[17px] font-bold">{pts ?? (soFar !== undefined ? <span className="text-dim font-normal">{soFar}</span> : "")}</span>
      </span>
    );
  };
  return (
    <div className="border-t border-rule px-4 py-3 first:border-t-0">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        {side(m.a, m.pointsA, m.soFar?.a)}
        <span className="label">v</span>
        {m.b ? side(m.b, m.pointsB, m.soFar?.b) : <span className="label">Bye</span>}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-dim">
        {m.kind === "seed" && <span className="label text-gold">For the top seed — both advance</span>}
        {m.soFar && (
          <span>{m.soFar.holes ? `Hole points thru week ${m.soFar.played} · bonuses settle after the last week` : `Points thru week ${m.soFar.played}`}</span>
        )}
        {needsCall && <span className="text-gold">Level on points and net — your call</span>}
        {m.decidedBy === "net" && <span>Won on combined net</span>}
        {m.decidedBy === "commissioner" && <span>Commissioner's call</span>}
        {m.note && <span>{m.note}</span>}
        {m.games.map((g, i) => (
          <Link key={g.id} href={`/match/${g.id}`} className="label underline decoration-rule underline-offset-4 hover:text-ink">
            {m.games.length > 1 ? `Week ${i + 1}` : "Match"} ·{" "}
            {g.status === "signed" ? "signed" : g.status === "scheduled" ? "upcoming" : g.status === "decided" ? "not played" : "live"}
          </Link>
        ))}
        {canDecide && !open && (
          <button type="button" className={cn("btn btn-sm ml-auto", needsCall && "btn-solid")} onClick={() => setOpen(true)}>
            {needsCall ? "Decide" : m.winnerTeamId ? "Change winner" : "Enter winner"}
          </button>
        )}
      </div>
      {open && m.b && (
        <div className="mt-3 flex flex-wrap items-end gap-3 border border-rule p-3">
          <Field label="Advances">
            <select value={pick ?? ""} onChange={(e) => setPick(numOrNull(e.target.value))}>
              <option value="">— undecided —</option>
              <option value={m.a.id}>{m.a.label}</option>
              <option value={m.b.id}>{m.b.label}</option>
            </select>
          </Field>
          <Field label="Note (shown on the bracket)" className="min-w-[12rem] flex-1">
            <input value={note} maxLength={500} placeholder="e.g. Card playoff on 9" onChange={(e) => setNote(e.target.value)} />
          </Field>
          <button
            type="button"
            className="btn btn-solid"
            disabled={decide.isPending}
            onClick={() => decide.mutate({ matchupId: m.id, winnerTeamId: pick, note: note.trim() || null }, { onSuccess: () => setOpen(false) })}
          >
            <Spin on={decide.isPending} /> Save
          </button>
          <button type="button" className="btn" aria-label="Cancel" onClick={() => setOpen(false)}>
            <X className="size-3.5" />
          </button>
          <FormError error={decide.error} />
        </div>
      )}
    </div>
  );
}

function ScheduleRow({ d, r, last }: { d: D; r: R; last: boolean }) {
  const sched = useSeasonScheduleRound();
  const [date, setDate] = useState("");
  const [weeks, setWeeks] = useState(Math.max(1, r.weeks));
  const lastDate = [...d.weeks].reverse().find((w) => w.date)?.date ?? null;
  return (
    <div className="border-t border-rule bg-panel/40 px-4 py-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="First week">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        {last ? (
          <Field label="Length">
            <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
              <option value={1}>1 week · 22 pts</option>
              <option value={2}>2 weeks · one 18-hole match · 40 pts</option>
            </select>
          </Field>
        ) : (
          <span className="label pb-3">
            {r.weeks} week{r.weeks === 1 ? "" : "s"} · {r.total} pts
          </span>
        )}
        <button
          type="button"
          className="btn btn-solid"
          disabled={sched.isPending}
          onClick={() => sched.mutate({ roundId: r.id, startDate: date || null, weeks: last ? weeks : null })}
        >
          <Spin on={sched.isPending} /> <Calendar className="size-3.5" /> Schedule {r.label}
        </button>
      </div>
      <Note className="mt-2 text-[13px]">
        {date ? "" : lastDate ? `Leave the date blank to start a week after ${fmtDate(lastDate)}. ` : "No date set — add dates on the Weeks tab later. "}
        Matches are created for every pairing; nines continue the rotation.
        {last && " Or skip the weeks and just enter the winner above."}
      </Note>
      <FormError error={sched.error} />
    </div>
  );
}

/* ---------------- Manual round editor ---------------- */

interface Row {
  a: number | null;
  b: number | null;
  pa: string;
  pb: string;
  w: number | null;
  kind: "elim" | "seed";
  note: string;
}

function RoundEditor({ d, round, order, onDone }: { d: D; round?: R; order: number; onDone: () => void }) {
  const save = useSeasonSaveRound();
  const [label, setLabel] = useState(round?.label ?? (order === 1 ? "Semi Final" : "Championship"));
  const [weeks, setWeeks] = useState(round?.weeks ?? 0);
  const [rows, setRows] = useState<Row[]>(
    round?.matchups.length
      ? round.matchups.map((m) => ({
          a: m.a.id,
          b: m.b?.id ?? null,
          pa: m.pointsA?.toString() ?? "",
          pb: m.pointsB?.toString() ?? "",
          w: m.winnerTeamId,
          kind: m.kind,
          note: m.note ?? "",
        }))
      : [{ a: null, b: null, pa: "", pb: "", w: null, kind: "elim", note: "" }],
  );
  const upd = (i: number, p: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const teams = d.teams;
  const valid = label.trim() && rows.every((r) => r.a !== null);
  const submit = () =>
    save.mutate(
      {
        seasonId: d.season.id,
        round: {
          id: round?.id,
          order,
          label: label.trim(),
          weeks,
          matchups: rows.map((r) => ({
            teamAId: r.a!,
            teamBId: r.b,
            pointsA: numOrNull(r.pa),
            pointsB: numOrNull(r.pb),
            winnerTeamId: r.w && (r.w === r.a || r.w === r.b) ? r.w : null,
            kind: r.kind,
            note: r.note.trim() || null,
          })),
        },
      },
      { onSuccess: onDone },
    );
  return (
    <div className="border border-white/40 p-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Round" className="min-w-[10rem] flex-1">
          <input value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <Field label="Weeks (0 = result only)">
          <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
            {[0, 1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="mt-4 space-y-3">
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-2 gap-2 border-t border-rule pt-3 md:grid-cols-[1fr_5rem_1fr_5rem_1fr_auto]">
            <select aria-label="Team A" value={r.a ?? ""} onChange={(e) => upd(i, { a: numOrNull(e.target.value) })}>
              <option value="">Team A</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            <input
              className="num"
              aria-label="Team A points"
              inputMode="decimal"
              placeholder="pts"
              value={r.pa}
              onChange={(e) => upd(i, { pa: e.target.value })}
            />
            <select aria-label="Team B" value={r.b ?? ""} onChange={(e) => upd(i, { b: numOrNull(e.target.value) })}>
              <option value="">Bye</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            <input
              className="num"
              aria-label="Team B points"
              inputMode="decimal"
              placeholder="pts"
              value={r.pb}
              onChange={(e) => upd(i, { pb: e.target.value })}
            />
            <select aria-label="Winner" value={r.w ?? ""} onChange={(e) => upd(i, { w: numOrNull(e.target.value) })}>
              <option value="">Winner?</option>
              {[r.a, r.b]
                .filter((x): x is number => x !== null)
                .map((id) => (
                  <option key={id} value={id}>
                    {teams.find((t) => t.id === id)?.label}
                  </option>
                ))}
            </select>
            <button
              type="button"
              className="btn btn-sm"
              aria-label="Remove matchup"
              disabled={rows.length === 1}
              onClick={() => setRows(rows.filter((_, j) => j !== i))}
            >
              <X className="size-3.5" />
            </button>
            <label className="col-span-2 flex items-center gap-2 text-[13px] text-dim md:col-span-1">
              <input type="checkbox" checked={r.kind === "seed"} onChange={(e) => upd(i, { kind: e.target.checked ? "seed" : "elim" })} /> Both advance (for
              seeding)
            </label>
            <input
              className="col-span-2 md:col-span-5"
              placeholder="Note (optional)"
              maxLength={500}
              value={r.note}
              onChange={(e) => upd(i, { note: e.target.value })}
            />
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn btn-sm"
          disabled={rows.length >= 6}
          onClick={() => setRows([...rows, { a: null, b: null, pa: "", pb: "", w: null, kind: "elim", note: "" }])}
        >
          <Plus className="size-3.5" /> Matchup
        </button>
        <span className="flex-1" />
        <button type="button" className="btn" onClick={onDone}>
          Cancel
        </button>
        <button type="button" className="btn btn-solid" disabled={!valid || save.isPending} onClick={submit}>
          <Spin on={save.isPending} /> Save round
        </button>
      </div>
      <FormError error={save.error} />
    </div>
  );
}

/* ---------------- Champion ---------------- */

function Champion({ d }: { d: D }) {
  const name = (id: number | null) => d.teams.find((t) => t.id === id)?.label ?? null;
  const champ = name(d.season.championTeamId);
  const ru = name(d.season.runnerUpTeamId);
  if (!d.bracket.length && !champ) return null;
  return (
    <Panel title="Champion">
      {champ ? (
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
          <span className="inline-flex items-center gap-2">
            <Trophy className="size-4 text-gold" />
            <span className="name text-[22px]">{champ}</span>
          </span>
          {ru && <span className="text-[14px] text-dim">Runner-up · {ru}</span>}
        </div>
      ) : (
        <Note>Filled in automatically when the last round is decided.</Note>
      )}
      <Note className="mt-3 text-[13px]">Set or clear it by hand under Honours on the Season tab.</Note>
    </Panel>
  );
}
