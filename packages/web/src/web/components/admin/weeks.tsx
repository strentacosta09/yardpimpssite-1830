import { ChevronDown, ChevronRight, CloudRain, ExternalLink, Printer, SkipForward, Trash2, UserPlus, X } from "lucide-react";
import { useState } from "react";
import { Link } from "wouter";
import { prepaidSideBets } from "../../../api/lib/sideBetRules";
import { fmtDate } from "../../lib/format";
import type { AdminSeasonDetail } from "../../lib/types";
import { cn } from "../../lib/utils";
import {
  useAdminSeason,
  useSeasonAddSub,
  useSeasonDeleteOffWeek,
  useSeasonRainout,
  useSeasonRemoveSub,
  useSeasonSetMatchups,
  useSeasonSetWeek,
  useSeasonSideBetFlags,
  useSeasonSkipWeek,
} from "../../queries/admin";
import { Empty, ErrorBox, Field, FormError, Loading, Spin, StatusTag } from "../kit";
import { ConfirmButton, Note, Saved } from "./shared";

type D = AdminSeasonDetail;
type W = D["weeks"][number];

export function WeeksTab({ seasonId }: { seasonId: number }) {
  const d = useAdminSeason(seasonId);
  const [open, setOpen] = useState<number | null>(null);
  if (d.isLoading) return <Loading label="Loading weeks" />;
  if (d.error) return <ErrorBox error={d.error} retry={() => d.refetch()} />;
  if (!d.data) return null;
  if (d.data.season.detail === "summary") return <Empty>{d.data.season.year} is a summary year — it has no weeks.</Empty>;
  if (!d.data.weeks.length) return <Empty>No schedule yet. Generate one on the Season tab.</Empty>;
  return (
    <div>
      <Note className="mb-5">
        Open a week to set its date and nine, edit matchups, or add subs.{" "}
        {prepaidSideBets(d.data.season)
          ? "Side bets are prepaid for the regular season; subs cannot collect payouts. "
          : "Use the weekly flags to mark players in or out of side bets. "}
        <b className="text-ink">Rainout</b> pushes the week and everything after it back one date; <b className="text-ink">Skip</b> drops the week's matches.
      </Note>
      <div className="border-t border-rule">
        {d.data.weeks.map((w) => (
          <WeekRow key={w.id} d={d.data} w={w} open={open === w.id} onToggle={() => setOpen(open === w.id ? null : w.id)} />
        ))}
      </div>
    </div>
  );
}

const KIND: Record<string, string> = { warmup: "Warm-up", regular: "Regular", playoff: "Playoff", off: "Rainout" };

function WeekRow({ d, w, open, onToggle }: { d: D; w: W; open: boolean; onToggle: () => void }) {
  const off = w.kind === "off";
  const delOff = useSeasonDeleteOffWeek();
  return (
    <div className={cn("border-b border-rule", open && "bg-panel/40")}>
      <div className="flex min-h-[52px] flex-wrap items-center gap-x-5 gap-y-1 px-2 py-2">
        {off ? (
          <span className="flex w-36 items-center gap-2 text-dim">
            <CloudRain className="size-4" /> Rainout
          </span>
        ) : (
          <button type="button" onClick={onToggle} className="flex min-h-[44px] w-36 items-center gap-2 text-left">
            {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
            <span className="num font-semibold">{w.label}</span>
          </button>
        )}
        <span className="num w-28 text-[14px] text-dim">{fmtDate(w.date) ?? "No date"}</span>
        <span className="w-24 text-[14px] text-dim">{w.nine ?? "—"}</span>
        <span className="label w-20">{KIND[w.kind] ?? w.kind}</span>
        <span className="label w-20">{w.status}</span>
        <span className="flex flex-1 flex-wrap gap-3">
          {w.matches.map((m) => (
            <Link key={m.id} href={`/match/${m.id}`} className="inline-flex items-center gap-1.5 text-[13px] text-dim hover:text-ink">
              {m.home.label}
              <span className="num font-semibold text-ink">{m.pointsHome !== null ? `${m.pointsHome}–${m.pointsAway}` : "v"}</span>
              {m.away.label}
            </Link>
          ))}
        </span>
        {!off && !["skipped", "rainout"].includes(w.status) && w.matches.some((m) => w.status !== "decided" || m.status !== "scheduled") && (
          <Link href={`/print/week/${w.id}`} className="btn btn-sm" aria-label={`Print scorecards for ${w.label}`}>
            <Printer className="size-3.5" /> Print scorecards
          </Link>
        )}
        {off && (
          <button type="button" className="btn btn-sm" disabled={delOff.isPending} onClick={() => delOff.mutate({ weekId: w.id })}>
            <Spin on={delOff.isPending} /> <Trash2 className="size-3.5" /> Remove marker
          </button>
        )}
      </div>
      {delOff.error && (
        <div className="px-2 pb-2">
          <FormError error={delOff.error} />
        </div>
      )}
      {open && !off && <WeekDetail d={d} w={w} />}
    </div>
  );
}

function WeekDetail({ d, w }: { d: D; w: W }) {
  return (
    <div className="space-y-6 px-2 pb-6 pt-2">
      <WeekForm d={d} w={w} />
      <Matchups key={w.matches.map((m) => `${m.home.id}-${m.away.id}`).join(",")} d={d} w={w} />
      <People d={d} w={w} />
      <WeekActions w={w} />
    </div>
  );
}

function WeekForm({ d, w }: { d: D; w: W }) {
  const save = useSeasonSetWeek();
  const [date, setDate] = useState(w.date ?? "");
  const [nine, setNine] = useState(w.nineId ? String(w.nineId) : "");
  const [label, setLabel] = useState(w.label);
  const dirty = date !== (w.date ?? "") || nine !== (w.nineId ? String(w.nineId) : "") || label !== w.label;
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Label">
        <input value={label} onChange={(e) => setLabel(e.target.value)} className="w-40" />
      </Field>
      <Field label="Date">
        <input type="date" className="num" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="Nine">
        <select value={nine} onChange={(e) => setNine(e.target.value)}>
          <option value="">Unknown</option>
          {d.nines.map((n) => (
            <option key={n.id} value={n.id}>
              {n.name}
            </option>
          ))}
        </select>
      </Field>
      <button
        type="button"
        className="btn btn-solid"
        disabled={!dirty || save.isPending || !label.trim()}
        onClick={() => save.mutate({ weekId: w.id, date: date || null, nineId: nine ? Number(nine) : null, label: label.trim() })}
      >
        <Spin on={save.isPending} /> Save week
      </button>
      <Saved on={save.isSuccess && !dirty} />
      <FormError error={save.error} />
    </div>
  );
}

function Matchups({ d, w }: { d: D; w: W }) {
  const save = useSeasonSetMatchups();
  const slots = Math.floor(d.teams.length / 2);
  const init = Array.from({ length: slots }, (_, i) => ({
    home: w.matches[i] ? String(w.matches[i].home.id) : "",
    away: w.matches[i] ? String(w.matches[i].away.id) : "",
  }));
  const [pairs, setPairs] = useState(init);
  const locked = w.matches.some((m) => m.status !== "scheduled");
  const used = pairs.flatMap((p) => [p.home, p.away]).filter(Boolean);
  const dupe = new Set(used).size !== used.length;
  const dirty = JSON.stringify(pairs) !== JSON.stringify(init);
  const set = (i: number, side: "home" | "away", v: string) => setPairs(pairs.map((p, j) => (j === i ? { ...p, [side]: v } : p)));
  return (
    <div>
      <div className="label mb-3">Matchups {locked && "· locked (a match has started)"}</div>
      <div className="flex flex-wrap gap-3">
        {pairs.map((p, i) => (
          <div key={i} className="flex items-center gap-2 border border-rule p-2">
            {(["home", "away"] as const).map((side, k) => (
              <span key={side} className="flex items-center gap-2">
                {k === 1 && <span className="label">v</span>}
                <select className="num" value={p[side]} disabled={locked} onChange={(e) => set(i, side, e.target.value)}>
                  <option value="">—</option>
                  {d.teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </span>
            ))}
            {w.matches[i] && (
              <Link href={`/match/${w.matches[i].id}`} className="inline-flex min-h-[44px] items-center px-2 text-dim hover:text-ink" aria-label="Open match">
                <ExternalLink className="size-4" />
              </Link>
            )}
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn btn-sm"
          disabled={locked || !dirty || dupe || save.isPending}
          onClick={() =>
            save.mutate({
              weekId: w.id,
              pairs: pairs.filter((p) => p.home && p.away).map((p) => ({ homeTeamId: Number(p.home), awayTeamId: Number(p.away) })),
            })
          }
        >
          <Spin on={save.isPending} /> Save matchups
        </button>
        {dupe && <span className="text-[14px] text-red">A team is booked twice</span>}
        <FormError error={save.error} />
      </div>
    </div>
  );
}

/** Each scheduled team's players: sub in/out, and skins / Low Team flags. */
function People({ d, w }: { d: D; w: W }) {
  const teamIds = w.matches.flatMap((m) => [m.home.id, m.away.id]);
  const teams = d.teams.filter((t) => teamIds.includes(t.id));
  if (!teams.length) return null;
  const prepaid = prepaidSideBets(d.season);
  const weeklyFlags = !prepaid && w.kind !== "playoff";
  return (
    <div>
      <div className="label mb-3">
        {weeklyFlags ? "Players, subs & side bets" : prepaid && w.kind === "regular" ? "Players & subs · prepaid side bets" : "Players & subs · no side bets"}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {teams.map((t) => {
          const m = w.matches.find((x) => x.home.id === t.id || x.away.id === t.id)!;
          const started = m.status !== "scheduled";
          return (
            <div key={t.id} className="border border-rule p-3">
              <div className="mb-2 flex items-center gap-2">
                <span className="name text-[17px]">{t.label}</span>
                {started && <StatusTag status={m.status} />}
              </div>
              {t.players.map((p) => (
                <PlayerLine key={p.playerId} w={w} teamId={t.id} p={p} started={started} weeklyFlags={weeklyFlags} />
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PlayerLine({
  w,
  teamId,
  p,
  started,
  weeklyFlags,
}: {
  w: W;
  teamId: number;
  p: { playerId: number; name: string };
  started: boolean;
  weeklyFlags: boolean;
}) {
  const part = w.participants.find((x) => x.teamId === teamId && x.playerId === p.playerId);
  const flags = useSeasonSideBetFlags();
  const removeSub = useSeasonRemoveSub();
  const [adding, setAdding] = useState(false);
  const inSkins = part?.inSkins ?? true;
  const inLowMan = part?.inLowMan ?? true;
  const toggle = (k: "inSkins" | "inLowMan") =>
    flags.mutate({
      weekId: w.id,
      teamId,
      playerId: p.playerId,
      inSkins: k === "inSkins" ? !inSkins : inSkins,
      inLowMan: k === "inLowMan" ? !inLowMan : inLowMan,
    });
  return (
    <div className="border-t border-rule py-2 first:border-t-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-[8rem] flex-1">
          {part?.subName ? (
            <>
              <span className="name text-[16px]">{part.subName}</span>{" "}
              <span className="text-[13px] text-faint">
                sub for {p.name} · hcp <span className="num">{part.subHcp}</span>
              </span>
            </>
          ) : (
            <span className="name text-[16px]">{p.name}</span>
          )}
        </span>
        {weeklyFlags && (
          <>
            <FlagBtn on={inSkins} label="Skins" disabled={flags.isPending} onClick={() => toggle("inSkins")} />
            <FlagBtn on={inLowMan} label="Low Team" disabled={flags.isPending} onClick={() => toggle("inLowMan")} />
          </>
        )}
        {part?.subName ? (
          <button
            type="button"
            className="btn btn-sm"
            disabled={started || removeSub.isPending}
            onClick={() => removeSub.mutate({ participantId: part.id })}
            aria-label="Remove sub"
          >
            <Spin on={removeSub.isPending} /> <X className="size-3.5" />
          </button>
        ) : (
          <button type="button" className="btn btn-sm" disabled={started} onClick={() => setAdding(!adding)} aria-label="Add sub">
            <UserPlus className="size-3.5" />
          </button>
        )}
      </div>
      <FormError error={flags.error ?? removeSub.error} />
      {adding && !part?.subName && (
        <SubForm w={w} teamId={teamId} playerId={p.playerId} name={p.name} weeklyFlags={weeklyFlags} done={() => setAdding(false)} />
      )}
    </div>
  );
}

function FlagBtn({ on, label, disabled, onClick }: { on: boolean; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={cn("btn btn-sm", on ? "border-live/60 text-live" : "text-faint line-through")}
      disabled={disabled}
      onClick={onClick}
      aria-pressed={on}
    >
      {label}
    </button>
  );
}

function SubForm({
  w,
  teamId,
  playerId,
  name,
  weeklyFlags,
  done,
}: {
  w: W;
  teamId: number;
  playerId: number;
  name: string;
  weeklyFlags: boolean;
  done: () => void;
}) {
  const add = useSeasonAddSub();
  const [subName, setSubName] = useState("");
  const [hcp, setHcp] = useState("");
  const [skins, setSkins] = useState(false);
  const [low, setLow] = useState(false);
  const valid = subName.trim() && hcp.trim() !== "" && !Number.isNaN(Number(hcp));
  return (
    <form
      className="mt-2 grid gap-2 border border-rule p-3 sm:grid-cols-[1fr_90px]"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid)
          add.mutate({ weekId: w.id, teamId, playerId, subName: subName.trim(), subHcp: Number(hcp), inSkins: skins, inLowMan: low }, { onSuccess: done });
      }}
    >
      <Field label={`Sub for ${name}`}>
        <input value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="Name" />
      </Field>
      <Field label="Handicap">
        <input className="num" inputMode="decimal" value={hcp} onChange={(e) => setHcp(e.target.value)} />
      </Field>
      {weeklyFlags && (
        <>
          <label className="flex min-h-[44px] items-center gap-2 text-[14px] text-dim">
            <input type="checkbox" checked={skins} onChange={(e) => setSkins(e.target.checked)} /> In skins
          </label>
          <label className="flex min-h-[44px] items-center gap-2 text-[14px] text-dim">
            <input type="checkbox" checked={low} onChange={(e) => setLow(e.target.checked)} /> In Low Team
          </label>
        </>
      )}
      <div className="flex items-center gap-3 sm:col-span-2">
        <button type="submit" className="btn btn-sm btn-solid" disabled={!valid || add.isPending}>
          <Spin on={add.isPending} /> Add sub
        </button>
        <button type="button" className="btn btn-sm" onClick={done}>
          Cancel
        </button>
        <FormError error={add.error} />
      </div>
      <Note className="sm:col-span-2">A sub's score counts for the match but not for anyone's handicap.</Note>
    </form>
  );
}

function WeekActions({ w }: { w: W }) {
  const rain = useSeasonRainout();
  const skip = useSeasonSkipWeek();
  const done = w.status === "final" || w.status === "skipped" || w.status === "decided";
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-rule pt-4">
      <ConfirmButton
        message={`Rain out ${w.label}? It and every later week move back one date.`}
        yes="Rain out"
        disabled={done}
        pending={rain.isPending}
        onConfirm={() => rain.mutate({ weekId: w.id })}
      >
        <Spin on={rain.isPending} /> <CloudRain className="size-3.5" /> Rainout · push
      </ConfirmButton>
      <ConfirmButton
        message={`Skip ${w.label}? Its unplayed matches are dropped.`}
        yes="Skip"
        disabled={done}
        pending={skip.isPending}
        onConfirm={() => skip.mutate({ weekId: w.id })}
      >
        <Spin on={skip.isPending} /> <SkipForward className="size-3.5" /> Skip week
      </ConfirmButton>
      <FormError error={rain.error ?? skip.error} />
    </div>
  );
}
