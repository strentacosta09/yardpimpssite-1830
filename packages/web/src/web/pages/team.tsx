import { ArrowLeft, ArrowRight, Trophy } from "lucide-react";
import { Link, useParams } from "wouter";
import { Empty, ErrorBox, Loading, Page, PageHead, Reveal, SectionHead, Stat, StatusTag } from "../components/kit";
import { fmtDate, fmtHcp } from "../lib/format";
import type { Out } from "../lib/types";
import { cn } from "../lib/utils";
import { useTeam } from "../queries/league";

type TeamData = Out["league"]["team"];
type M = TeamData["matches"][number];

export default function TeamPage() {
  const { id } = useParams<{ id: string }>();
  const q = useTeam(Number(id));
  const d = q.data;

  return (
    <Page>
      <Link href={d ? (d.season.detail === "summary" ? `/history?season=${d.season.id}` : `/teams?season=${d.season.id}`) : "/teams"} className="btn btn-sm mb-8">
        <ArrowLeft className="size-3.5" /> {d?.season.detail === "summary" ? "History" : "Teams"}
      </Link>
      {q.isLoading && <Loading label="Loading team" />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
      {d && (
        <>
          <PageHead
            kicker={`${d.season.year}${d.season.course ? ` · ${d.season.course}` : ""}`}
            title={d.team.label}
            right={
              (d.champion || d.runnerUp) && (
                <span className={cn("label inline-flex items-center gap-2", d.champion ? "text-gold" : "text-ink")}>
                  {d.champion && <Trophy className="size-4" />}
                  {d.champion ? `${d.season.year} champions` : `${d.season.year} runner-up`}
                </span>
              )
            }
          />

          {d.season.detail === "summary" && (
            <Reveal i={1} className="mb-12">
              <p className="max-w-2xl text-[15px] text-dim">
                No scores survive from {d.season.year} — the league only has the {d.champion ? "title" : d.runnerUp ? "runner-up finish" : "pairing"} on record.{" "}
                <Link href={`/history?season=${d.season.id}`} className="text-ink underline-offset-4 hover:underline">
                  See {d.season.year} in History
                </Link>
                .
              </p>
            </Reveal>
          )}
          <Reveal i={1} className={cn("mb-12", d.season.detail === "summary" && "hidden")}>
            <div className="grid grid-cols-2 gap-px bg-rule md:grid-cols-5">
              <Stat className="bg-bg p-5" value={d.rank ?? "—"} label="Place" />
              <Stat className="bg-bg p-5" value={`${d.record.w}-${d.record.l}${d.record.t ? `-${d.record.t}` : ""}`} label={d.record.t ? "Record W-L-T" : "Record W-L"} />
              <Stat className="bg-bg p-5" value={d.pointsFor} label="Points for" />
              <Stat className="bg-bg p-5" value={d.pointsAgainst} label="Points against" />
              <Stat className="col-span-2 bg-bg p-5 md:col-span-1" value={d.team.hcp ?? "—"} label="Team hcp" />
            </div>
          </Reveal>

          <Reveal i={2} className="mb-14">
            <SectionHead label="Players" />
            <div className="grid gap-px bg-rule md:grid-cols-2">
              {d.players.map((p) => (
                <Link key={p.playerId} href={`/history/players/${p.playerId}`} className="group block bg-bg p-5 hover:bg-white/[0.03]">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="name text-[28px] leading-tight group-hover:underline">{p.name}</span>
                    {d.season.detail !== "summary" && <span className="num text-[26px] font-bold">{fmtHcp(p.current, 1)}</span>}
                  </div>
                  <div className={cn("label mt-2 flex flex-wrap gap-x-4 gap-y-1", d.season.detail === "summary" && "hidden")}>
                    <span>Prev. season hcp {p.seed ?? "—"}</span>
                    <span>{p.rounds} rounds</span>
                    <span>Avg {p.avg !== null ? p.avg.toFixed(1) : "—"}</span>
                    <span>Best {p.best ?? "—"}</span>
                  </div>
                </Link>
              ))}
            </div>
          </Reveal>

          <Reveal i={3} className={cn(d.season.detail === "summary" && "hidden")}>
            <SectionHead label="Matchups" title={`${d.matches.length} match${d.matches.length === 1 ? "" : "es"}`} />
            {d.matches.length === 0 ? <Empty>No matches scheduled yet.</Empty> : <Matches d={d} />}
          </Reveal>
        </>
      )}
    </Page>
  );
}

const RESULT_TONE: Record<string, string> = { W: "text-ink", L: "text-faint", T: "text-dim" };

function Matches({ d }: { d: TeamData }) {
  const names = d.players.map((p) => p.name);
  const showNet = d.matches.some((m) => m.net !== null || m.oppNet !== null);
  return (
    <div className="-mx-5 overflow-x-auto px-5">
      <table className="w-full min-w-[820px] border-collapse">
        <thead>
          <tr className="border-b border-rule text-left">
            <th className="label w-28 py-3 font-semibold">Week</th>
            <th className="label py-3 font-semibold">Opponent</th>
            <th className="label w-24 py-3 text-center font-semibold">Result</th>
            <th className="label w-28 py-3 text-right font-semibold">Gross</th>
            {showNet && <th className="label w-28 py-3 text-right font-semibold">Net</th>}
            {names.map((n) => (
              <th key={n} className="label w-20 py-3 text-right font-semibold">
                {n}
              </th>
            ))}
            <th className="w-10 py-3" />
          </tr>
        </thead>
        <tbody>
          {d.matches.map((m) => (
            <Row key={m.id} m={m} names={names} showNet={showNet} />
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-[13px] text-faint">Team totals, this team first.</p>
    </div>
  );
}

function Row({ m, names, showNet }: { m: M; names: string[]; showNet: boolean }) {
  const date = fmtDate(m.week.date, { month: "short", day: "numeric" });
  const sub = [date, m.week.nine].filter(Boolean).join(" · ");
  const done = m.result !== null;
  return (
    <tr className="border-b border-rule align-middle">
      <td className="py-3">
        <div className="num text-[15px] font-bold">{m.week.label}</div>
        {sub && <div className="label mt-0.5 text-faint">{sub}</div>}
      </td>
      <td className="py-3">
        <span className="flex items-center gap-2.5">
          <span className="text-[14px] text-faint">vs</span>
          <Link href={`/teams/${m.opponent.id}`} className="name text-[18px] leading-tight hover:underline">
            {m.opponent.label}
          </Link>
        </span>
      </td>
      <td className="py-3 text-center">
        {done ? (
          <span className="inline-flex items-baseline gap-2">
            <span className={cn("num text-[15px] font-bold", RESULT_TONE[m.result!])}>{m.result}</span>
            <span className="num text-[17px] font-bold">
              {m.pointsFor}–{m.pointsAgainst}
            </span>
          </span>
        ) : (
          <StatusTag status={m.status} />
        )}
      </td>
      <td className="num py-3 text-right text-[15px]">{pair(m.gross, m.oppGross)}</td>
      {showNet && <td className="num py-3 text-right text-[15px] text-dim">{pair(m.net, m.oppNet)}</td>}
      {names.map((n) => {
        const s = m.scores.find((x) => x.name === n);
        return (
          <td key={n} className="num py-3 text-right text-[15px] text-dim">
            {s?.gross ?? "—"}
          </td>
        );
      })}
      <td className="py-3 text-right">
        <Link href={`/match/${m.id}`} aria-label={`Open ${m.week.label} match`} className="inline-flex size-9 items-center justify-center text-dim hover:text-ink">
          <ArrowRight className="size-4" />
        </Link>
      </td>
    </tr>
  );
}

function pair(a: number | null, b: number | null) {
  if (a === null && b === null) return <span className="text-faint">—</span>;
  return (
    <>
      <span className="font-bold text-ink">{a ?? "—"}</span>
      <span className="text-faint"> / {b ?? "—"}</span>
    </>
  );
}
