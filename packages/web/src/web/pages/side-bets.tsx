import { ArrowRight, Calculator, ChevronDown, Lock } from "lucide-react";
import { useState } from "react";
import { Link } from "wouter";
import { type Breakdown, SkinsBreakdown } from "../components/skins-breakdown";
import { Empty, ErrorBox, Loading, Page, PageHead, Reveal, SeasonSelect, SectionHead, Stat } from "../components/kit";
import { useSeasonParam } from "../hooks/use-season";
import { fmtDate, money } from "../lib/format";
import type { Out } from "../lib/types";
import { cn } from "../lib/utils";
import { useMe } from "../queries/auth";
import { useSeasons } from "../queries/league";
import { useSideBets } from "../queries/sideBets";

type Data = Out["sideBets"]["get"];
type Win = { key: string; name: string; amount: number; hole?: number; net?: number };
type SkinHole = { hole: number; winner: string | null; net: number | null; tiedWith: string[] };
const poolTotal = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

export default function SideBetsPage() {
  const me = useMe();
  const member = !!me.data && me.data.kind !== "public";
  const [sid, setSid] = useSeasonParam();
  const seasons = useSeasons();
  const q = useSideBets(sid);
  const d = q.data;

  return (
    <Page>
      <PageHead
        kicker={d ? `${d.season.year} · skins & Low Team` : "Skins & Low Team"}
        title="Side bets"
        sub={d ? `Skins ${money(d.perHole)} a hole per player · Low Team ${money(d.buyIn)} a player` : undefined}
        right={seasons.data && <SeasonSelect seasons={seasons.data.filter((s) => s.detail !== "summary")} value={d?.season.id ?? sid} onChange={setSid} />}
      />
      {q.isLoading && <Loading />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
      {d && (
        <Reveal i={1}>
          <div className="mb-14 grid grid-cols-2 gap-6 border-b border-rule pb-8 md:grid-cols-4">
            <Stat value={money(d.carry.skins)} label={d.over ? "Skins left unclaimed" : "Skins carryover"} />
            <Stat value={money(d.carry.lowman)} label={d.over ? "Low Team left unclaimed" : "Low Team carryover"} />
            <Stat value={d.weeks.length} label="Weeks settled" />
            <Stat value={poolTotal(d.paidOut)} label="Paid out" />
          </div>

          {d.prepay && (
            <p className="-mt-8 mb-14 text-[15px] text-dim">
              <strong className="text-ink">
                {money(d.prepay.perPlayer)} per player up front · {poolTotal(d.prepay.total)} season pool.
              </strong>{" "}
              Miss a week and your buy-in stays in the pots. Subs can't win skins or collect Low Team payouts. If a pot is still unclaimed at season end, it
              goes to the most recent winners of that bet, if there were any.
            </p>
          )}

          {d.over && d.weeks.length > 0 && (
            <p className="-mt-8 mb-14 text-[15px] text-dim">
              Skins and Low Team ended with the regular season — {d.weeks.length} weeks settled, nothing rides on the playoffs.
              {d.carry.skins + d.carry.lowman > 0 && " The carryover left after the last week was never won."}
            </p>
          )}

          {d.projection && <Projection p={d.projection} />}

          {d.weeks.length === 0 && !d.projection && (
            <Empty>
              No side bets settled {d.season.status === "complete" ? "this season" : "yet"}.{" "}
              {d.season.year <= 2026
                ? "Past seasons were scored on paper without hole-by-hole cards, so skins weren't tracked here."
                : "They settle once a week is final."}
            </Empty>
          )}

          {d.money && d.money.length > 0 && <MoneyBoard rows={d.money} />}
          {!d.money && d.paidOut > 0 && !me.isLoading && !member && <MoneyLocked />}

          {d.weeks.length > 0 && (
            <div className="mt-14">
              <SectionHead label="Week by week" title="Results" />
              {d.weeks.map((w) => (
                <WeekRow key={w.weekId} w={w} />
              ))}
            </div>
          )}
        </Reveal>
      )}
    </Page>
  );
}

function Projection({ p }: { p: NonNullable<Data["projection"]> }) {
  const thru = Math.min(...p.players.map((x) => x.thru));
  return (
    <div className="mb-14 border border-live/40 p-5">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <span className="live-dot" />
        <span className="label text-ink">Projected · {p.label}</span>
        <span className="label text-faint">from the cards as they stand · everyone thru {Number.isFinite(thru) ? thru : 0}</span>
      </div>
      <div className="grid gap-8 md:grid-cols-2">
        <div>
          <div className="label mb-2">Skins · pot {money(p.skins.pot)}</div>
          {p.skins.winners.length === 0 ? (
            <div className="text-[15px] text-dim">No skins yet.</div>
          ) : (
            p.skins.winners.map((w) => (
              <div key={`${w.key}${w.hole}`} className="flex items-baseline justify-between border-t border-rule py-2">
                <span>
                  <span className="num mr-2 font-bold">H{w.hole}</span>
                  <span className="name text-[17px]">{w.name}</span>
                </span>
                <span className="num">{money(w.amount)}</span>
              </div>
            ))
          )}
        </div>
        <div>
          <div className="label mb-2">Low Team · pot {money(p.lowman.pot)}</div>
          {p.lowman.winner ? (
            <div className="flex items-baseline justify-between border-t border-rule py-2">
              <span className="name text-[17px]">{p.lowman.winner.name}</span>
              <span className="num">net {p.lowman.winner.net}</span>
            </div>
          ) : (
            <div className="text-[15px] text-dim">
              {p.lowman.tied.length ? `Tied: ${p.lowman.tied.join(", ")} — pot would carry over.` : "Settles when cards are complete."}
            </div>
          )}
          <LowTeamTable teams={p.lowman.teams} />
        </div>
      </div>
      <MathToggle b={p.breakdown} settled={false} />
    </div>
  );
}

/** "Show the math" disclosure under a week's skins. */
function MathToggle({ b, settled }: { b: Breakdown | null; settled: boolean }) {
  const [open, setOpen] = useState(false);
  if (!b) return null;
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="label mt-4 inline-flex items-center gap-1.5 text-dim transition-colors hover:text-ink"
      >
        <Calculator className="size-3.5" />
        {open ? "Hide the skins math" : "Show the skins math"}
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
      </button>
      {open && <SkinsBreakdown b={b} settled={settled} />}
    </div>
  );
}

type LowTeam = NonNullable<Data["projection"]>["lowman"]["teams"][number];

/** Every team's net for the week: combined gross − team handicap, lowest first. */
function LowTeamTable({ teams }: { teams: LowTeam[] }) {
  const [open, setOpen] = useState(false);
  if (!teams.length) return null;
  const low = Math.min(...teams.filter((t) => t.complete && t.net !== null && t.players.some((p) => p.in)).map((t) => t.net!));
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="label mt-3 inline-flex items-center gap-1.5 text-dim transition-colors hover:text-ink"
      >
        <Calculator className="size-3.5" />
        {open ? "Hide team nets" : "Show team nets"}
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="mt-3 grid grid-cols-[1fr_auto_auto_auto] text-[14px]">
          <div className="label py-1.5">Team</div>
          <div className="label w-12 py-1.5 text-right">Gross</div>
          <div className="label w-12 py-1.5 text-right">Hcp</div>
          <div className="label w-12 py-1.5 text-right text-ink">Net</div>
          {teams.map((t) => {
            const out = !t.players.some((p) => p.in);
            const isLow = !out && t.complete && t.net === low;
            return (
              <div key={t.teamId} className={cn("contents", out && "text-faint")}>
                <div className="border-t border-rule py-1.5">
                  <span className={cn(isLow && "font-bold text-ink")}>{t.name}</span>
                  {out && <span className="label ml-2 text-faint">not in</span>}
                </div>
                <div className="num border-t border-rule py-1.5 text-right">{t.gross ?? "—"}</div>
                <div className="num border-t border-rule py-1.5 text-right">−{t.hcp}</div>
                <div className={cn("num border-t border-rule py-1.5 text-right", isLow && "font-bold text-gold")}>{t.net ?? "—"}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Public visitors: the season money board is members only. */
function MoneyLocked() {
  return (
    <div>
      <SectionHead label="Season" title="Money board" />
      <Link
        href="/login?next=/side-bets"
        className="group flex items-center justify-between gap-4 border border-rule px-5 py-5 transition-colors hover:bg-white/[0.04]"
      >
        <div className="flex items-center gap-3">
          <Lock className="size-4 shrink-0 text-dim" />
          <div>
            <div className="label">Members only</div>
            <div className="mt-1.5 text-[15px]">Sign in to see the money board — who's up for the season.</div>
          </div>
        </div>
        <ArrowRight className="size-5 shrink-0 transition-transform group-hover:translate-x-1" />
      </Link>
    </div>
  );
}

function MoneyBoard({ rows }: { rows: NonNullable<Data["money"]> }) {
  return (
    <div>
      <SectionHead label="Season" title="Money board" />
      <div className="grid grid-cols-[1fr_auto_auto_auto] text-[15px]">
        <div className="label py-2">Player</div>
        <div className="label w-20 py-2 text-right">Skins</div>
        <div className="label w-20 py-2 text-right">Low Team</div>
        <div className="label w-24 py-2 text-right text-ink">Total</div>
        {rows.map((r, i) => (
          <div key={r.key} className="contents">
            <div className="flex items-baseline gap-3 border-t border-rule py-2.5">
              <span className="num w-5 text-dim">{i + 1}</span>
              <span className="name text-[18px]">{r.name}</span>
              {r.skinsWon > 0 && (
                <span className="label text-faint">
                  {r.skinsWon} skin{r.skinsWon === 1 ? "" : "s"}
                </span>
              )}
            </div>
            <div className="num border-t border-rule py-2.5 text-right">{money(r.skins)}</div>
            <div className="num border-t border-rule py-2.5 text-right">{money(r.lowman)}</div>
            <div className="num border-t border-rule py-2.5 text-right text-[18px] font-bold">{money(r.total)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function WeekRow({ w }: { w: Data["weeks"][number] }) {
  const sk = w.skins;
  const lm = w.lowman;
  const skWins = (sk?.winners ?? []) as Win[];
  const lmWins = (lm?.winners ?? []) as Win[];
  const lmDetail = (lm?.detail ?? null) as { team?: { name: string; net: number } | null; teams?: LowTeam[]; tied?: string[] } | null;
  const holes = ((sk?.detail as { holes?: SkinHole[] } | null)?.holes ?? []) as SkinHole[];
  return (
    <div className="grid gap-6 border-t border-rule py-6 md:grid-cols-[160px_1fr_1fr]">
      <div>
        <div className="font-display text-xl font-bold">{w.label}</div>
        <div className="label mt-1">
          {fmtDate(w.date)}
          {w.skipped && " · skipped"}
        </div>
      </div>
      <div>
        <div className="label mb-2">
          Skins · pot {money(sk?.pot)}
          {sk && sk.carryIn > 0 && <span className="text-faint"> · incl. {money(sk.carryIn)} carried</span>}
        </div>
        {skWins.length === 0 ? (
          <div className="text-[15px] text-dim">No skins — {rollover(sk)}.</div>
        ) : (
          <div className="space-y-1">
            {skWins.map((x) => (
              <div key={`${x.key}${x.hole}`} className="flex items-baseline justify-between gap-3">
                <span>
                  <span className="num mr-2 font-bold">H{x.hole}</span>
                  <span className="name text-[17px]">{x.name}</span>
                </span>
                <span className="num">{money(x.amount)}</span>
              </div>
            ))}
          </div>
        )}
        {!!sk?.detail?.closeoutIn && <p className="mt-2 text-[13px] text-dim">Includes {money(sk.detail.closeoutIn)} from the season-end carryover.</p>}
        {holes.length === 9 && (
          <div className="mt-3 flex gap-1">
            {holes.map((h) => (
              <span
                key={h.hole}
                title={h.winner ? `H${h.hole}: ${h.winner}` : h.tiedWith.length ? `H${h.hole}: tied (${h.tiedWith.join(", ")})` : `H${h.hole}`}
                className={cn("num flex size-6 items-center justify-center text-[11px]", h.winner ? "bg-gold text-bg" : "border border-rule text-faint")}
              >
                {h.hole}
              </span>
            ))}
          </div>
        )}
      </div>
      <div>
        <div className="label mb-2">
          Low Team · pot {money(lm?.pot)}
          {lm && lm.carryIn > 0 && <span className="text-faint"> · incl. {money(lm.carryIn)} carried</span>}
        </div>
        {lmWins.length ? (
          <>
            {lmDetail?.team && (
              <div className="mb-1 flex items-baseline justify-between gap-3">
                <span className="name text-[17px]">{lmDetail.team.name}</span>
                <span className="num">net {lmDetail.team.net}</span>
              </div>
            )}
            {lmWins.map((x) => (
              <div key={x.key} className="flex items-baseline justify-between text-[15px] text-dim">
                <span>{x.name}</span>
                <span className="num">{money(x.amount)}</span>
              </div>
            ))}
          </>
        ) : (
          <div className="text-[15px] text-dim">
            {lmDetail?.tied?.length ? `Tied (${lmDetail.tied.join(", ")})` : "No winner"} — {rollover(lm)}.
          </div>
        )}
        {!!lm?.detail?.closeoutIn && <p className="mt-2 text-[13px] text-dim">Includes {money(lm.detail.closeoutIn)} from the season-end carryover.</p>}
        {lmDetail?.teams && <LowTeamTable teams={lmDetail.teams} />}
      </div>
      {w.breakdown && (
        <div className="min-w-0 md:col-span-3 md:-mt-4">
          <MathToggle b={w.breakdown} settled />
        </div>
      )}
    </div>
  );
}

function rollover(result: Data["weeks"][number]["skins"]) {
  const sent = Number(result?.detail?.closeoutOut ?? 0);
  return sent > 0 ? `${money(sent)} goes to the most recent winners` : `${money(result?.carryover)} rolls over`;
}
