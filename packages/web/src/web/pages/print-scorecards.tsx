import { ArrowLeft, Printer } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useParams } from "wouter";
import { Empty, ErrorBox, Loading, Page } from "../components/kit";
import { fmtDate } from "../lib/format";
import type { MatchView } from "../lib/types";
import { useWeekPrintCards } from "../queries/admin";
import { useMe } from "../queries/auth";
import { useMatch } from "../queries/matches";
import "./print-scorecards.css";

type Card = Pick<
  MatchView,
  "id" | "season" | "week" | "nine" | "holes" | "home" | "away" | "receivingTeamId" | "strokes" | "hcpProjected"
>;
const holes = Array.from({ length: 9 }, (_, i) => i + 1);

export function PrintWeekPage() {
  const id = Number(useParams<{ id: string }>().id);
  const valid = Number.isSafeInteger(id) && id > 0;
  const me = useMe();
  const q = useWeekPrintCards(id, valid && me.data?.kind === "admin");
  if (!valid)
    return (
      <Page>
        <Empty>Week not found.</Empty>
      </Page>
    );
  if (me.isLoading)
    return (
      <Page>
        <Loading />
      </Page>
    );
  if (me.error)
    return (
      <Page>
        <ErrorBox error={me.error} retry={() => me.refetch()} />
      </Page>
    );
  if (me.data?.kind !== "admin")
    return (
      <Page>
        <Empty>
          Only the commissioner can print a full week of scorecards.{" "}
          <Link href={`/login?next=/print/week/${id}`} className="underline">
            Sign in
          </Link>
          .
        </Empty>
      </Page>
    );
  if (q.isLoading)
    return (
      <Page>
        <Loading label="Preparing scorecards" />
      </Page>
    );
  if (q.error)
    return (
      <Page>
        <ErrorBox error={q.error} retry={() => q.refetch()} />
      </Page>
    );
  if (!q.data) return null;
  return (
    <PrintBook back={`/admin?tab=weeks&season=${q.data.seasonId}`} label={q.data.label} count={q.data.cards.length}>
      {q.data.cards.map((card) => (
        <PaperCard key={card.id} m={card} />
      ))}
    </PrintBook>
  );
}

export function PrintMatchPage() {
  const id = Number(useParams<{ id: string }>().id);
  const q = useMatch(id);
  if (!Number.isSafeInteger(id) || id <= 0)
    return (
      <Page>
        <Empty>Match not found.</Empty>
      </Page>
    );
  if (q.isLoading)
    return (
      <Page>
        <Loading label="Preparing scorecard" />
      </Page>
    );
  if (q.error)
    return (
      <Page>
        <ErrorBox error={q.error} retry={() => q.refetch()} />
      </Page>
    );
  const m = q.data;
  if (!m) return null;
  const printable = m.status !== "decided" && !["skipped", "rainout"].includes(m.week.status);
  return (
    <PrintBook back={`/match/${id}`} label={m.week.label} count={printable ? 1 : 0}>
      {printable && <PaperCard m={m} official={m.official} />}
    </PrintBook>
  );
}

function PrintBook({ back, label, count, children }: { back: string; label: string; count: number; children: ReactNode }) {
  return (
    <Page className="print-book">
      <div className="no-print mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href={back} className="btn btn-sm">
            <ArrowLeft className="size-3.5" /> Back
          </Link>
          <h1 className="mt-4 font-display text-3xl font-semibold">{label} scorecards</h1>
          {count > 0 && (
            <p className="mt-1 text-sm text-dim">
              {count} {count === 1 ? "sheet" : "sheets"} · US Letter portrait · One matchup per sheet, above the horizontal fold
            </p>
          )}
        </div>
        {count > 0 && (
          <button type="button" className="btn btn-solid" onClick={() => window.print()}>
            <Printer className="size-4" /> Print {count === 1 ? "scorecard" : "scorecards"}
          </button>
        )}
      </div>
      {count === 0 ? <Empty>No playable matchups to print for this week.</Empty> : <div className="paper-preview">{children}</div>}
    </Page>
  );
}

function PaperCard({ m, official }: { m: Card; official?: MatchView["official"] }) {
  const holeOf = (number: number) => m.holes.find((h) => h.number === number);
  const scoring = official?.result;
  const spot = m.receivingTeamId === m.home.id ? m.home : m.receivingTeamId === m.away.id ? m.away : null;
  return (
    <article className="paper-scorecard" aria-label={`Team ${m.home.number} versus Team ${m.away.number}`}>
      <div className="paper-heading">
        <div>
          <strong>Yard Pimps Golf League</strong>
          <br />
          <span>
            {m.season.year} · {m.week.label}
            {m.week.date && ` · ${fmtDate(m.week.date)}`}
          </span>
        </div>
        <div className="paper-course">
          {m.nine?.name ?? "Nine not set"}
          <br />
          <span>
            Team {m.home.number} vs. Team {m.away.number}
          </span>
        </div>
      </div>
      <table className="paper-grid">
        <colgroup>
          <col className="paper-name-col" />
          <col className="paper-hcp-col" />
          {holes.map((i) => (
            <col key={i} />
          ))}
          <col className="paper-total-col" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Hole</th>
            <th scope="col">Hcp</th>
            {holes.map((i) => (
              <th scope="col" key={i}>
                {i}
              </th>
            ))}
            <th scope="col">Total</th>
          </tr>
          <tr>
            <th scope="row">Par</th>
            <td>—</td>
            {holes.map((i) => (
              <td key={i}>{holeOf(i)?.par}</td>
            ))}
            <td>{m.nine?.par}</td>
          </tr>
          <tr>
            <th scope="row">Stroke index</th>
            <td>—</td>
            {holes.map((i) => (
              <td key={i}>{holeOf(i)?.hcp}</td>
            ))}
            <td>—</td>
          </tr>
        </thead>
        {([m.home, m.away] as const).map((t, side) => (
          <tbody key={t.id}>
            {side === 1 && (
              <tr className="paper-spot">
                <th scope="row" colSpan={2}>
                  Spot strokes <small>Mark at tee-off</small>
                </th>
                {holes.map((i) => (
                  <td key={i} className="paper-spot-hole">
                    <svg aria-hidden="true" viewBox="0 0 1 1" preserveAspectRatio="none">
                      <line x1="0" y1="1" x2="1" y2="0" stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                    </svg>
                  </td>
                ))}
                <td>{m.strokes}</td>
              </tr>
            )}
            <tr className="paper-team">
              <th scope="row" colSpan={7}>
                Team {t.number} · Team handicap {t.teamHcp ?? "—"}
              </th>
              <td colSpan={5}>Initials: __________________</td>
            </tr>
            {[0, 1].map((i) => {
              const p = t.players[i];
              const gross = p ? official?.grid[p.key] : undefined;
              return (
                <tr key={i} className="paper-write">
                  <th scope="row">
                    {p?.name ?? `Player ${i + 1}`}
                    {p?.isSub && <small> (sub)</small>}
                  </th>
                  <td>{p?.hcp == null ? "" : Number(p.hcp.toFixed(2))}</td>
                  {holes.map((h) => (
                    <td key={h}>{gross?.[h - 1]}</td>
                  ))}
                  <td>{gross?.length === 9 && gross.every((g) => g != null) ? gross.reduce<number>((sum, g) => sum + (g ?? 0), 0) : ""}</td>
                </tr>
              );
            })}
            <tr className="paper-write">
              <th scope="row" colSpan={2}>
                Team gross
              </th>
              {holes.map((i) => (
                <td key={i}>{side === 0 ? scoring?.holes[i - 1]?.homeGross : scoring?.holes[i - 1]?.awayGross}</td>
              ))}
              <td>{side === 0 ? scoring?.homeGross : scoring?.awayGross}</td>
            </tr>
            <tr className="paper-write">
              <th scope="row" colSpan={2}>
                Match net
              </th>
              {holes.map((i) => (
                <td key={i}>{side === 0 ? scoring?.holes[i - 1]?.homeNet : scoring?.holes[i - 1]?.awayNet}</td>
              ))}
              <td>{scoring ? (side === 0 ? scoring.homeGross : scoring.awayGross) - (spot?.id === t.id ? (m.strokes ?? 0) : 0) : ""}</td>
            </tr>
            <tr className="paper-write paper-points">
              <th scope="row" colSpan={2}>
                Hole points
              </th>
              {holes.map((i) => (
                <td key={i}>{side === 0 ? scoring?.holes[i - 1]?.homePts : scoring?.holes[i - 1]?.awayPts}</td>
              ))}
              <td>{side === 0 ? scoring?.homeHolePts : scoring?.awayHolePts}</td>
            </tr>
            <tr className="paper-bonus">
              <td colSpan={4}>Match bonus: {scoring?.matchBonus[side] ?? "_____"}</td>
              <td colSpan={4}>Medal bonus: {scoring?.medalBonus[side] ?? "_____"}</td>
              <td colSpan={4}>Total points: {(side === 0 ? scoring?.pointsHome : scoring?.pointsAway) ?? "_____"}</td>
            </tr>
          </tbody>
        ))}
      </table>
      <div className="paper-note">
        {m.week.kind === "playoff"
          ? "Use the league’s playoff scoring rules for the round total."
          : "Hole points: 2 per win, 1 each per tie. Match bonus: 2 for most hole points. Medal bonus: 2 for lowest combined gross. Tied bonuses split 1–1."}
        {m.hcpProjected && " Handicaps shown are projected until the match starts."}
      </div>
    </article>
  );
}
