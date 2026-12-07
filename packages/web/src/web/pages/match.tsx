import { Check, ChevronDown, Gavel, Lock, Printer, ShieldCheck, Trophy } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "wouter";
import { Empty, ErrorBox, Loading, Page, Reveal, SectionHead, StatusTag } from "../components/kit";
import { MatchAdmin } from "../components/match-admin";
import { PlayoffSeries } from "../components/playoff-series";
import { Scorecard, Tally } from "../components/scorecard";
import { StrokesPreview } from "../components/strokes-preview";
import { fmtDate, fmtDateTime, isLiveStatus } from "../lib/format";
import type { MatchView } from "../lib/types";
import { cn } from "../lib/utils";
import { useMe } from "../queries/auth";
import { useMatch, useMatchActions } from "../queries/matches";
import { useStoredToggle } from "../queries/prefs";

export default function MatchPage() {
  const { id } = useParams<{ id: string }>();
  const mid = Number(id);
  const q = useMatch(mid);
  const a = useMatchActions(mid);
  const me = useMe();
  const m = q.data;

  if (!Number.isInteger(mid) || mid <= 0) {
    return (
      <Page>
        <Empty>That isn't a match.</Empty>
      </Page>
    );
  }

  return (
    <Page>
      {q.isLoading && <Loading label="Loading match" />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
      {m && (
        <>
          <Hero m={m} />
          <Reveal i={1}>
            <PlayoffSeries m={m} />
            <Body m={m} member={!!me.data && me.data.kind !== "public"} />
            <Signoffs m={m} />
            <Corrections m={m} />
            {m.viewerIsAdmin && <MatchAdmin m={m} a={a} />}
          </Reveal>
        </>
      )}
    </Page>
  );
}

function Hero({ m }: { m: MatchView }) {
  const signed = m.status === "signed";
  const scored = signed && m.pointsHome !== null && m.pointsAway !== null;
  const winnerId = m.status === "decided" ? (m.playoff?.winnerTeamId ?? null) : null;
  const won = winnerId === m.home.id ? m.home : winnerId === m.away.id ? m.away : null;
  const kicker = [m.season.year, m.week.label, fmtDate(m.week.date), m.nine ? `${m.nine.name} nine` : null].filter(Boolean).join(" · ");
  return (
    <Reveal i={0} className="mb-10 md:mb-14">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="label">{kicker}</div>
        <div className="no-print flex items-center gap-2">
          <Link href={`/schedule?season=${m.season.id}`} className="btn btn-sm">
            Schedule
          </Link>
          {m.status !== "decided" && !["skipped", "rainout"].includes(m.week.status) && (
            <Link href={`/print/match/${m.id}`} className="btn btn-sm">
              <Printer className="size-3.5" /> Print card
            </Link>
          )}
        </div>
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-y border-rule py-6 md:gap-8 md:py-9">
        <Side t={m.home} side="home" receiving={m.receivingTeamId === m.home.id} strokes={m.strokes ?? 0} dim={!!won && won !== m.home} />
        <div className="text-center">
          {scored ? (
            <div className="num flex items-baseline gap-2 text-[48px] font-extrabold leading-none tracking-tight md:text-[88px]">
              <span className={cn(m.pointsHome! < m.pointsAway! && "text-dim")}>{m.pointsHome}</span>
              <span className="text-faint text-[0.5em]">–</span>
              <span className={cn(m.pointsAway! < m.pointsHome! && "text-dim")}>{m.pointsAway}</span>
            </div>
          ) : (
            <div className="num text-[28px] font-bold text-faint md:text-[44px]">v</div>
          )}
          <div className="mt-3 flex justify-center">
            <StatusTag status={m.status} />
          </div>
          {m.week.status === "rainout" && <div className="label mt-2 text-ink">Rained out</div>}
          {m.status === "decided" && won && (
            <div className="label mt-2 inline-flex items-center gap-1.5 text-gold">
              <Trophy className="size-3.5" /> {won.label}
            </div>
          )}
        </div>
        <Side t={m.away} side="away" receiving={m.receivingTeamId === m.away.id} strokes={m.strokes ?? 0} dim={!!won && won !== m.away} />
      </div>
    </Reveal>
  );
}

function Side({ t, side, receiving, strokes, dim }: { t: MatchView["home"]; side: "home" | "away"; receiving: boolean; strokes: number; dim?: boolean }) {
  return (
    <div className={cn("min-w-0", side === "away" && "text-right", dim && "text-dim")}>
      <div className="space-y-0.5">
        {t.players.map((p) => (
          <div key={p.key} className="name truncate text-[19px] leading-tight md:text-[28px]">
            {p.name}
            {p.isSub && <span className="label ml-2 align-middle text-[9px]">sub</span>}
          </div>
        ))}
        {t.players.length === 0 && <div className="name text-[19px] text-faint md:text-[28px]">TBD</div>}
      </div>
      <div className="label mt-3">
        {t.teamHcp !== null ? `Hcp ${t.teamHcp}` : "Hcp —"}
        {receiving && strokes > 0 ? ` · +${strokes}` : ""}
      </div>
    </div>
  );
}

function Body({ m, member }: { m: MatchView; member: boolean }) {
  if (m.week.status === "rainout" && m.status === "scheduled") {
    return <Empty>Rained out. No points this week.</Empty>;
  }
  if (m.status === "decided") {
    const w = m.playoff?.winnerTeamId === m.home.id ? m.home : m.playoff?.winnerTeamId === m.away.id ? m.away : null;
    return (
      <div className="flex items-start gap-3 border border-rule px-5 py-6 text-[15px] text-dim">
        <Gavel className="mt-0.5 size-4 shrink-0 text-gold" />
        <div>
          Decided by the commissioner — no card was entered.
          {w && m.playoff && (
            <>
              {" "}
              <span className="name text-ink">{w.label}</span>{" "}
              {m.playoff.kind === "seed" ? "take the top seed" : /champ/i.test(m.playoff.label) ? `win the ${m.playoff.label}` : "advance"}.
            </>
          )}
        </div>
      </div>
    );
  }
  if (m.status === "scheduled") return <Scheduled m={m} />;
  if (isLiveStatus(m.status)) {
    if (m.live) return <Live m={m} />;
    return (
      <div className="flex items-center gap-3 border border-rule px-5 py-6 text-[15px] text-dim">
        <Lock className="size-4" />
        {member ? "In progress — open once your card loads." : "In progress — scores go public once both teams sign."}
        {!member && (
          <Link href={`/login?next=/match/${m.id}`} className="btn btn-sm ml-auto">
            Member sign-in
          </Link>
        )}
      </div>
    );
  }
  if (m.official) {
    return (
      <>
        <SectionHead label="Official card" title="Final scorecard" />
        <Scorecard m={m} grid={m.official.grid} points={m.official.result.holes} />
        <Tally m={m} r={m.official.result} />
      </>
    );
  }
  if (m.source === "import") return <Imported m={m} />;
  return <Empty>No card for this match.</Empty>;
}

function Scheduled({ m }: { m: MatchView }) {
  const inMatch = m.viewerTeamId === m.home.id || m.viewerTeamId === m.away.id;
  return (
    <>
      <SectionHead
        label={m.nine ? `${m.nine.name} · par ${m.nine.par}` : "Nine not picked yet"}
        title="Scorecard"
        right={
          inMatch && (
            <Link href="/play" className="btn btn-solid no-print">
              Start scoring
            </Link>
          )
        }
      />
      {!m.nine && <p className="mb-4 text-[14px] text-dim">The commissioner picks the nine before the week starts. Par and hole handicaps show then.</p>}
      {m.week.status !== "rainout" && m.week.status !== "skipped" && <StrokesPreview m={m} className="mb-6" />}
      <Scorecard m={m} grid={null} />
      <p className="mt-4 text-[13px] text-faint">
        Stroke holes are picked by the receiving team once the match starts — use the hole handicaps above to plan. 2 points a hole (1 each on a tie), plus 2
        for the match and 2 for medal (lower team gross, no handicap) — 22 total.
      </p>
    </>
  );
}

function Live({ m }: { m: MatchView }) {
  const live = m.live!;
  const mine: "home" | "away" = m.viewerTeamId === m.away.id ? "away" : "home";
  const [view, setView] = useState<"home" | "away">(mine);
  const grid = view === "home" ? live.homeCard : live.awayCard;
  const diffs = new Set(live.differences.map((d) => `${d.participant}#${d.hole}`));
  const inMatch = m.viewerTeamId === m.home.id || m.viewerTeamId === m.away.id;
  return (
    <>
      <div className="mb-8 grid grid-cols-3 gap-4 border-b border-rule pb-6">
        <Count label={`${m.home.label} card`} n={live.homeFilled} of={live.expected} />
        <Count label={`${m.away.label} card`} n={live.awayFilled} of={live.expected} />
        <div>
          <div className={cn("num text-[34px] font-bold leading-none", live.differences.length ? "text-red" : "text-live")}>{live.differences.length}</div>
          <div className="label mt-2">Differences</div>
        </div>
      </div>
      {!m.strokesPicked && (m.strokes ?? 0) > 0 && (
        <p className="mb-6 text-[14px] text-dim">
          Waiting on {m.receivingTeamId === m.home.id ? m.home.label : m.away.label} to pick their {m.strokes} stroke hole{m.strokes === 1 ? "" : "s"}.
        </p>
      )}
      <SectionHead
        label="Live · provisional"
        title="Cards"
        right={
          inMatch && (
            <Link href="/play" className="btn btn-sm btn-solid no-print">
              Score
            </Link>
          )
        }
      />
      <div className="no-print mb-4 grid grid-cols-2 border border-rule" role="tablist" aria-label="Whose card">
        {(["home", "away"] as const).map((s, i) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={view === s}
            onClick={() => setView(s)}
            className={cn(
              "flex min-h-[52px] min-w-0 flex-col items-start justify-center gap-0.5 px-3 py-2 text-left",
              i === 1 && "border-l border-rule",
              view === s ? "bg-white text-bg" : "text-dim hover:bg-white/[0.05]",
            )}
          >
            <span className="label text-[9px] text-inherit opacity-70">{inMatch ? (s === mine ? "Your card" : "Their card") : "Card"}</span>
            <span className="name w-full truncate text-[16px] leading-tight">{m[s].label}</span>
          </button>
        ))}
      </div>
      <p className="mb-4 text-[13px] text-dim">Each team keeps a card for all four players. Red cells disagree with the other card.</p>
      <Scorecard m={m} grid={grid} points={live.provisional.holes} diffs={diffs} />

      {live.differences.length > 0 && (
        <div className="mt-8">
          <SectionHead label="Cards disagree" />
          <div className="space-y-1">
            {live.differences.map((d) => (
              <div key={`${d.participant}#${d.hole}`} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-rule py-2">
                <span className="num w-8 font-bold">H{d.hole}</span>
                <span className="name min-w-[5rem] flex-1 text-[16px]">{d.name}</span>
                <span className="ml-auto flex gap-4">
                  {(inMatch ? [mine, mine === "home" ? "away" : "home"] : ["home", "away"]).map((s, i) => (
                    <span key={s} className="flex items-baseline gap-1.5">
                      <span className="label max-w-[7rem] truncate">{inMatch ? (i === 0 ? "Your card" : "Their card") : m[s as "home" | "away"].label}</span>{" "}
                      <span className={cn("num", inMatch && i === 0 && "text-red")}>{(s === "home" ? d.home : d.away) ?? "–"}</span>
                    </span>
                  ))}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[13px] text-faint">Fix it on the card that's wrong, or the commissioner settles it.</p>
        </div>
      )}

      {live.result ? (
        <Tally m={m} r={live.result} />
      ) : (
        <div className="mt-6 flex gap-8 border-t border-rule pt-4">
          <div>
            <div className="num text-[28px] font-bold">{live.provisional.homeHolePts}</div>
            <div className="label mt-1">{m.home.label} · hole pts</div>
          </div>
          <div>
            <div className="num text-[28px] font-bold">{live.provisional.awayHolePts}</div>
            <div className="label mt-1">{m.away.label} · hole pts</div>
          </div>
          <p className="self-end text-[13px] text-faint">Bonuses settle once both cards are complete and match.</p>
        </div>
      )}
    </>
  );
}

function Count({ label, n, of }: { label: string; n: number; of: number }) {
  const done = n >= of && of > 0;
  return (
    <div>
      <div className="num text-[34px] font-bold leading-none">
        <span className={cn(!done && "text-dim")}>{n}</span>
        <span className="text-[18px] text-faint">/{of}</span>
      </div>
      <div className="label mt-2">{label}</div>
    </div>
  );
}

function Imported({ m }: { m: MatchView }) {
  const lost = (s: "home" | "away") => {
    const mine = s === "home" ? m.pointsHome : m.pointsAway;
    const theirs = s === "home" ? m.pointsAway : m.pointsHome;
    return mine !== null && theirs !== null && mine < theirs;
  };
  const byTeam = (t: MatchView["home"]) => t.players.map((p) => ({ p, g: m.importedTotals.find((x) => x.playerId === p.playerId)?.gross ?? null }));
  return (
    <>
      <SectionHead label="From the league sheet" title="Result" />
      <div className="grid gap-8 sm:grid-cols-2">
        {(["home", "away"] as const).map((s) => {
          const rows = byTeam(m[s]);
          const tot = rows.every((r) => r.g !== null) && rows.length ? rows.reduce((a, r) => a + (r.g ?? 0), 0) : null;
          const pts = s === "home" ? m.pointsHome : m.pointsAway;
          return (
            <div key={s}>
              <div className="mb-2 flex items-center gap-2">
                <span className="name text-[18px] text-ink">{m[s].label}</span>
              </div>
              {rows.map(({ p, g }) => (
                <div key={p.key} className="flex items-baseline justify-between border-t border-rule py-2">
                  <span className="name text-[17px]">{p.name}</span>
                  <span className="num text-[17px]">{g ?? "—"}</span>
                </div>
              ))}
              <div className="flex items-baseline justify-between border-t border-white/40 py-2">
                <span className="label">Gross {tot ?? "—"}</span>
                <span className={cn("num text-[26px] font-bold", lost(s) && "text-dim")}>{pts ?? "—"} pts</span>
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-5 text-[13px] text-faint">Imported from the season sheet. Hole-by-hole scores weren't recorded, so there's no card.</p>
    </>
  );
}

function Signoffs({ m }: { m: MatchView }) {
  if (!m.signoffs.length) return null;
  return (
    <div className="mt-12">
      <SectionHead label="Sign-off" />
      <div className="space-y-1">
        {m.signoffs.map((s) => {
          const side = s.teamId === m.home.id ? "home" : "away";
          return (
            <div key={s.teamId} className="flex flex-wrap items-center gap-3 border-t border-rule py-2.5">
              <span className="name text-[16px] text-dim">{m[side].label}</span>
              {s.byCommissioner ? (
                <span className="flex items-center gap-1.5 text-[15px]">
                  <ShieldCheck className="size-3.5 text-gold" /> Signed by commissioner
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-[15px]">
                  <Check className="size-3.5 text-live" /> Signed by <span className="name text-[17px]">{s.name}</span>
                </span>
              )}
              <span className="label ml-auto">{fmtDateTime(s.signedAt)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Corrections({ m }: { m: MatchView }) {
  const [open, setOpen] = useStoredToggle("match_corrections", false);
  if (!m.corrections.length) return null;
  const n = m.corrections.length;
  return (
    <div className="mt-10">
      <SectionHead
        label="After sign-off"
        title={`${n} correction${n === 1 ? "" : "s"}`}
        right={
          <button type="button" className="btn btn-sm no-print" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Hide" : "Show"} <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
          </button>
        }
      />
      {open ? (
        <div className="space-y-1">
          {m.corrections.map((c) => (
            <div key={c.id} className="border-t border-rule py-2.5 text-[15px]">
              <span className="label mr-2 text-gold">Corrected by commissioner</span>
              <span className="num font-bold">H{c.hole}</span> · <span className="name text-[16px]">{c.name}</span>{" "}
              <span className="num">
                {c.oldGross ?? "–"}→{c.newGross}
              </span>{" "}
              · <span className="text-dim">{c.reason}</span> · <span className="label">{fmtDateTime(c.at)}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="-mt-2 text-[13px] text-faint">The commissioner changed this card after it was signed. Show the list to see what and why.</p>
      )}
    </div>
  );
}
