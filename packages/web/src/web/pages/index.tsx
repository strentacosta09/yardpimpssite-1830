import { ArrowRight, Dumbbell, Flag, Trophy } from "lucide-react";
import { Link } from "wouter";
import { Empty, ErrorBox, Loading, Page, Reveal, SectionHead, Stat, StatusTag, TeamName } from "../components/kit";
import { fmtDate, isLiveStatus, money } from "../lib/format";
import type { Overview } from "../lib/types";
import { cn } from "../lib/utils";
import { useMe } from "../queries/auth";
import { useOverview } from "../queries/league";
import { useMyMatch } from "../queries/matches";

const SEASON_STATUS: Record<string, string> = {
  setup: "Season setup",
  active: "Regular season",
  playoffs: "Playoffs",
  complete: "Final",
};

export default function Home() {
  const me = useMe();
  const member = !!me.data && me.data.kind !== "public";
  const ov = useOverview(null, member);

  return (
    <>
      <Hero data={ov.data} />
      <Page className="pt-0 md:pt-0">
        {me.data?.kind === "player" && <Tonight />}
        {ov.isLoading && <Loading />}
        {ov.error && <ErrorBox error={ov.error} retry={() => ov.refetch()} />}
        {ov.data && (
          <div className="grid gap-12 md:grid-cols-[1.35fr_1fr] md:gap-14">
            <div className="min-w-0">
              <Reveal i={3}>
                <WeekBlock data={ov.data} member={member} />
              </Reveal>
              {ov.data.pots && (
                <Reveal i={5} className="mt-12">
                  <Pots pots={ov.data.pots} />
                </Reveal>
              )}
              {!member && !me.isLoading && (
                <Reveal i={5} className="mt-12">
                  <Link
                    href="/login"
                    className="group flex items-center justify-between gap-4 border border-rule px-5 py-5 transition-colors hover:bg-white/[0.04]"
                  >
                    <div>
                      <div className="label">Members</div>
                      <div className="mt-1.5 text-[15px]">Sign in for live cards and the side-bets money board.</div>
                    </div>
                    <ArrowRight className="size-5 transition-transform group-hover:translate-x-1" />
                  </Link>
                </Reveal>
              )}
            </div>
            <Reveal i={4} className="min-w-0">
              <StandingsSnap data={ov.data} />
            </Reveal>
          </div>
        )}
      </Page>
    </>
  );
}

const CTA: Record<string, string> = {
  scheduled: "Start scoring",
  in_progress: "Keep scoring",
  reviewing: "Check the cards",
  awaiting_signoff: "Sign the card",
};

/** Signed-in players: one big way into tonight's card. */
function Tonight() {
  const q = useMyMatch(true);
  if (q.isLoading) return <Loading label="Finding your match" className="py-6" />;
  if (q.error) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const d = q.data;
  if (!d) return null;
  if (!d.summary) {
    return (
      <Reveal i={3} className="mb-12">
        <div className="flex flex-wrap items-center justify-between gap-3 border border-rule px-5 py-4">
          <div>
            <div className="label">Tonight's Matchup</div>
            <div className="mt-1 text-[15px] text-dim">{d.reason}</div>
          </div>
          <Link href="/practice" className="btn btn-sm">
            <Dumbbell className="size-3.5" /> Practice a card
          </Link>
        </div>
      </Reveal>
    );
  }
  const x = d.summary;
  const live = isLiveStatus(x.status);
  const when = [x.weekLabel, fmtDate(x.date), x.nine ? `${x.nine} nine` : null].filter(Boolean).join(" · ");
  return (
    <Reveal i={3} className="mb-12">
      <Link href="/play" className="group block border border-white/70 bg-white/[0.03] px-5 py-5 transition-colors hover:bg-white/[0.07] md:px-7 md:py-6">
        <div className="label flex items-center gap-2 text-ink">
          {live && <span className="live-dot" />}
          Tonight's Matchup
        </div>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <div className="name text-[24px] leading-tight md:text-[32px]">
              {x.us} <span className="text-faint">v</span> {x.them}
            </div>
            <div className="label mt-2">{when}</div>
          </div>
          <span className="btn btn-solid min-h-[52px] w-full px-6 sm:w-auto">
            <Flag className="size-4" /> {CTA[x.status] ?? "Open the card"} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
          </span>
        </div>
      </Link>
      <Link href="/practice" className="label mt-3 inline-flex items-center gap-2 hover:text-ink">
        <Dumbbell className="size-3.5" /> Practice a card first — nothing counts
      </Link>
    </Reveal>
  );
}

function Hero({ data }: { data?: Overview }) {
  const s = data?.season;
  return (
    <section className="relative overflow-hidden">
      <img
        src="/logo-white.png"
        alt=""
        aria-hidden
        className="pointer-events-none absolute -right-[12%] top-1/2 w-[620px] max-w-none -translate-y-1/2 select-none opacity-[0.07] md:-right-[2%] md:w-[760px]"
      />
      <div className="relative mx-auto max-w-[1100px] px-5 pb-12 pt-14 md:pb-16 md:pt-24">
        <Reveal i={0}>
          <div className="label">Yard Pimps Golf League{s?.course ? ` · ${s.course}` : ""}</div>
        </Reveal>
        <Reveal i={1}>
          <h1 className="mt-4 font-display text-[64px] font-extrabold leading-[0.86] tracking-[-0.045em] sm:text-[96px] md:text-[136px]">
            {s ? s.year : " "}
            <span className="block text-dim">Season</span>
          </h1>
        </Reveal>
        <Reveal i={2}>
          <div className="mt-10 flex flex-wrap gap-x-12 gap-y-6">
            {s && (
              <>
                <Stat value={data.weeksPlayed} label={`of ${s.regularWeeks} weeks played`} />
                <Stat value={<span className="text-[28px] md:text-[34px]">{SEASON_STATUS[s.status] ?? s.status}</span>} label="Status" className="self-end" />
                {data.champion && (
                  <div className="self-end border-l-2 border-gold pl-4">
                    <div className="label text-gold">Champion</div>
                    <div className="name mt-1 flex items-center gap-2 text-2xl">
                      {data.champion.label} <Trophy className="size-4 shrink-0 text-gold" aria-hidden="true" />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function WeekBlock({ data, member }: { data: Overview; member: boolean }) {
  const w = data.week;
  if (!w) return <Empty>No weeks on the schedule yet.</Empty>;
  const bits = [fmtDate(w.date), w.nine].filter(Boolean).join(" · ");
  const anyLive = data.matches.some((m) => isLiveStatus(m.status));
  const championId = w.kind === "playoff" ? data.champion?.id : undefined;
  return (
    <div>
      <SectionHead
        label={
          <span className="flex items-center gap-2">
            {anyLive && <span className="live-dot" />}
            {w.label}
            {bits && ` · ${bits}`}
          </span>
        }
        title={w.status === "final" || w.status === "decided" ? "Last week" : anyLive ? "Tonight" : "This week"}
        right={
          <Link href="/schedule" className="label hover:text-ink">
            Schedule →
          </Link>
        }
      />
      {data.matches.length === 0 ? (
        <Empty>Matchups not set yet.</Empty>
      ) : (
        <div>
          {data.matches.map((m) => {
            const signed = m.status === "signed";
            const live = isLiveStatus(m.status);
            const hp = signed ? m.pointsHome : m.live?.home;
            const ap = signed ? m.pointsAway : m.live?.away;
            const hasNums = hp !== null && hp !== undefined && ap !== null && ap !== undefined;
            const decided = m.status === "decided" && m.winnerTeamId !== null;
            const homeLost = (signed && hasNums && hp! < ap!) || (decided && m.winnerTeamId !== m.home.id);
            const awayLost = (signed && hasNums && ap! < hp!) || (decided && m.winnerTeamId !== m.away.id);
            return (
              <Link
                key={m.id}
                href={`/match/${m.id}`}
                className="group grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 border-b border-rule py-4 transition-colors hover:bg-white/[0.03] sm:grid-cols-[1fr_110px_1fr]"
              >
                <TeamName team={m.home} dim={homeLost} champion={m.home.id === championId} className="min-w-0" />
                <div className="row-span-2 text-right sm:row-span-1 sm:text-center">
                  {hasNums ? (
                    <div className="num text-[28px] font-bold leading-none">
                      <span className={cn(homeLost && "text-dim")}>{hp}</span>
                      <span className="px-1.5 text-faint">–</span>
                      <span className={cn(awayLost && "text-dim")}>{ap}</span>
                    </div>
                  ) : null}
                  <div className="mt-1.5">
                    {live && member && m.live ? (
                      <span className="label inline-flex items-center gap-2 text-ink">
                        <span className="live-dot" />
                        Thru {m.live.thru}
                      </span>
                    ) : (
                      <StatusTag status={m.status} />
                    )}
                  </div>
                </div>
                <TeamName
                  team={m.away}
                  dim={awayLost}
                  champion={m.away.id === championId}
                  className="min-w-0 sm:flex-row-reverse sm:justify-self-end sm:text-right"
                />
              </Link>
            );
          })}
          {w.status === "decided" && <p className="mt-4 text-[14px] text-dim">Decided by the commissioner — no card was entered.</p>}
        </div>
      )}
    </div>
  );
}

function StandingsSnap({ data }: { data: Overview }) {
  return (
    <div>
      <SectionHead
        label="Standings"
        title="The table"
        right={
          <Link href="/standings" className="label hover:text-ink">
            Full →
          </Link>
        }
      />
      <div>
        {data.standings.map((r, i) => (
          <div key={r.teamId}>
            <div className="grid grid-cols-[28px_1fr_auto] items-center gap-3 py-3">
              <span className="num text-[15px] font-semibold text-dim">{r.rank}</span>
              <Link href={`/teams/${r.teamId}`} className="name min-w-0 truncate text-[17px] hover:underline">
                {r.label}
              </Link>
              <span className="text-right">
                <span className="num block text-[24px] font-bold leading-none">{r.pointsFor}</span>
                <span className="label">{r.played} played</span>
              </span>
            </div>
            {i + 1 === data.playoffLine && i + 1 < data.standings.length && (
              <div className="flex items-center gap-3 py-1">
                <span className="h-px flex-1 border-t border-dashed border-white/35" />
                <span className="label text-[9px]">Playoff line</span>
              </div>
            )}
            {i + 1 !== data.playoffLine && <div className="h-px bg-rule" />}
          </div>
        ))}
      </div>
    </div>
  );
}

function Pots({ pots }: { pots: NonNullable<Overview["pots"]> }) {
  const p = pots.projection;
  const left = (n: number, bet: string) => (pots.over ? (n > 0 ? `${bet} left unclaimed` : `${bet} · all paid`) : `${bet} carryover`);
  return (
    <div>
      <SectionHead
        label={
          p ? (
            <span className="flex items-center gap-2">
              <span className="live-dot" /> Live projection · {p.label}
            </span>
          ) : pots.over ? (
            "Side bets · regular season done"
          ) : (
            "Side bets"
          )
        }
        title="The pots"
        right={
          <Link href="/side-bets" className="label hover:text-ink">
            Details →
          </Link>
        }
      />
      <div className="grid grid-cols-2 gap-6">
        <div>
          <Stat value={money(p ? p.skinsPot : pots.carry.skins)} label={p ? "Skins pot tonight" : left(pots.carry.skins, "Skins")} />
          {p && p.skinsLeaders.length > 0 && (
            <div className="mt-3 space-y-1 text-[14px] text-dim">
              {p.skinsLeaders.map((w) => (
                <div key={`${w.key}-${w.hole}`}>
                  <span className="name text-ink">{w.name}</span> · hole {w.hole}
                </div>
              ))}
            </div>
          )}
        </div>
        <div>
          <Stat value={money(p ? p.lowmanPot : pots.carry.lowman)} label={p ? "Low Team pot tonight" : left(pots.carry.lowman, "Low Team")} />
          {p?.lowmanLeader && (
            <div className="mt-3 text-[14px] text-dim">
              Leader <span className="name text-ink">{p.lowmanLeader.name}</span> · net {p.lowmanLeader.net}
            </div>
          )}
        </div>
      </div>
      {pots.over && !p && <p className="mt-4 text-[14px] text-dim">Skins and Low Team end with the regular season. Nothing rides on the playoffs.</p>}
    </div>
  );
}
