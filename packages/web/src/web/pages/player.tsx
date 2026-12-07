import { ArrowLeft, ArrowRight, Trophy } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "wouter";
import { Empty, ErrorBox, Loading, Page, PageHead, Reveal, SectionHead, Stat } from "../components/kit";
import { fmtHcp } from "../lib/format";
import type { Out } from "../lib/types";
import { cn } from "../lib/utils";
import { useHistoryPlayer } from "../queries/history";

type Career = Out["history"]["player"];

export default function PlayerPage() {
  const { id } = useParams<{ id: string }>();
  const pid = Number(id);
  const q = useHistoryPlayer(pid);
  const d = q.data;

  return (
    <Page>
      <Link href="/teams" className="btn btn-sm mb-8">
        <ArrowLeft className="size-3.5" /> Teams
      </Link>
      {q.isLoading && <Loading label="Loading career" />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
      {d && (
        <>
          <PageHead
            kicker={d.seasons.length ? `${d.seasons[0].year}–${d.seasons[d.seasons.length - 1].year} · ${d.seasons.length} season${d.seasons.length === 1 ? "" : "s"}` : "Career"}
            title={d.player.name}
            sub={d.player.aliases.length ? `Also on the sheets as ${d.player.aliases.join(", ")}` : undefined}
          />
          {d.thisSeason && (
            <Reveal i={1} className="mb-16">
              <ThisSeason s={d.thisSeason} />
            </Reveal>
          )}

          <Reveal i={2} className="mb-8 flex flex-wrap items-end justify-between gap-4 border-t border-ink pt-6">
            <div>
              <div className="label">Career</div>
              <h2 className="name mt-1 text-[34px] leading-tight md:text-[40px]">All seasons</h2>
            </div>
            <Link href="/history" className="btn btn-sm">
              <ArrowLeft className="size-3.5" /> History
            </Link>
          </Reveal>

          <Reveal i={2} className="mb-14">
            <div className="grid grid-cols-2 gap-px bg-rule md:grid-cols-4">
              <Stat className="bg-bg p-5" value={d.titles.length} label={d.titles.length === 1 ? "Title" : "Titles"} />
              <Stat className="bg-bg p-5" value={d.rounds} label="Rounds played" />
              <Stat className="bg-bg p-5" value={d.avg !== null ? d.avg.toFixed(1) : "—"} label="Avg 9-hole gross" />
              <Stat
                className="bg-bg p-5"
                value={d.best?.gross ?? "—"}
                label={d.best ? `Best · ${d.best.year}${d.best.course ? `, ${d.best.course}` : ""}${d.best.nine ? ` ${d.best.nine}` : ""}` : "Best round"}
              />
            </div>
          </Reveal>

          <Reveal i={3} className="mb-14">
            <SectionHead label="Handicap by year" title="The line" />
            {d.hcpByYear.length < 2 ? <Empty>Not enough seasons for a chart yet.</Empty> : <HcpChart points={d.hcpByYear} />}
          </Reveal>

          <Reveal i={3} className="mb-14">
            <SectionHead label="Seasons" />
            <Seasons d={d} />
          </Reveal>

          <Reveal i={4}>
            <div className="grid gap-10 md:grid-cols-2">
              <div>
                <SectionHead label="Partners" />
                {d.partners.length === 0 ? (
                  <Empty>No partners on record.</Empty>
                ) : (
                  d.partners.map((p) => {
                    const years = d.seasons.filter((s) => s.partner?.id === p.id).map((s) => s.year);
                    return (
                      <Link key={p.id} href={`/history/players/${p.id}`} className="flex min-h-[48px] items-center justify-between border-t border-rule py-2 hover:text-ink">
                        <span className="name text-[20px]">{p.name}</span>
                        <span className="label">{years.join(", ")}</span>
                      </Link>
                    );
                  })
                )}
              </div>
              <div>
                <SectionHead label="Titles" />
                {d.titles.length === 0 && d.runnerUps.length === 0 ? (
                  <Empty>No titles entered yet.</Empty>
                ) : (
                  <>
                    {d.titles.map((t) => (
                      <div key={t.year} className="flex items-center gap-3 border-t border-rule py-3">
                        <Trophy className="size-4 text-gold" />
                        <span className="num text-[20px] font-bold text-gold">{t.year}</span>
                        <span className="text-[15px] text-dim">Champion{t.partner ? ` with ${t.partner}` : ""}</span>
                      </div>
                    ))}
                    {d.runnerUps.map((y) => (
                      <div key={y} className="flex items-center gap-3 border-t border-rule py-3">
                        <span className="size-4" />
                        <span className="num text-[20px] font-bold">{y}</span>
                        <span className="text-[15px] text-dim">Runner-up</span>
                      </div>
                    ))}
                  </>
                )}
              </div>
            </div>
          </Reveal>
        </>
      )}
    </Page>
  );
}

function Seasons({ d }: { d: Career }) {
  if (!d.seasons.length) return <Empty>No seasons on record.</Empty>;
  return (
    <div className="-mx-5 overflow-x-auto px-5">
      <table className="w-full min-w-[620px] border-collapse">
        <thead>
          <tr className="border-b border-rule text-left">
            <th className="label w-20 py-3 font-semibold">Year</th>
            <th className="label py-3 font-semibold">Team</th>
            <th className="label py-3 font-semibold">Course</th>
            <th className="label w-16 py-3 text-right font-semibold">Rds</th>
            <th className="label w-16 py-3 text-right font-semibold">Avg</th>
            <th className="label w-20 py-3 text-right font-semibold">Hcp</th>
          </tr>
        </thead>
        <tbody>
          {d.seasons.map((s) => (
            <tr key={s.seasonId} className="border-b border-rule">
              <td className="py-3">
                <Link href={`/history?season=${s.seasonId}`} className={cn("num text-[18px] font-bold hover:underline", s.champion && "text-gold")}>
                  {s.year}
                </Link>
              </td>
              <td className="py-3">
                <span className="flex items-center gap-2.5">
                  <Link href={`/teams/${s.teamId}`} className="text-[15px] text-dim hover:text-ink">
                    with <span className="name text-[18px] text-ink underline-offset-4 hover:underline">{s.partner?.name ?? "—"}</span>
                  </Link>
                  {s.champion && <Trophy className="size-3.5 text-gold" />}
                  {s.runnerUp && <span className="label">Runner-up</span>}
                </span>
              </td>
              <td className="py-3 text-[15px] text-dim">{s.course ?? "—"}</td>
              <td className="num py-3 text-right text-dim">{s.rounds}</td>
              <td className="num py-3 text-right text-dim">{s.avg !== null ? s.avg.toFixed(1) : "—"}</td>
              <td className="num py-3 text-right text-[17px] font-bold">
                {fmtHcp(s.hcp, 2)}
                {s.hcpLive && <span className="label ml-1 text-live">now</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Season = NonNullable<Career["thisSeason"]>;

function ThisSeason({ s }: { s: Season }) {
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-t border-ink pt-6">
        <div>
          <div className="label flex items-center gap-2">
            {s.current && <span className="live-dot" />}
            {s.current ? "Current season" : "Latest season"}
            {s.course && <span className="text-faint">· {s.course}</span>}
          </div>
          <h2 className="name mt-1 text-[34px] leading-tight md:text-[40px]">{s.year} season</h2>
        </div>
        {s.teamId && (
          <Link href={`/teams/${s.teamId}`} className="btn btn-sm">
            {s.partner ? <>With {s.partner.name}</> : "Team"} · matches <ArrowRight className="size-3.5" />
          </Link>
        )}
      </div>
      <div className="grid grid-cols-2 gap-px bg-rule md:grid-cols-4">
        <Stat className="bg-bg p-5" value={s.avg !== null ? s.avg.toFixed(1) : "—"} label="Average gross" />
        <Stat className="bg-bg p-5" value={s.best ?? "—"} label="Best round" />
        <Stat className="bg-bg p-5" value={fmtHcp(s.hcp, 1)} label={s.current && s.status !== "complete" ? "Current handicap" : s.current ? "Current handicap (final)" : "Final handicap"} />
        <Stat className="bg-bg p-5" value={s.prevHcp ?? "—"} label="Previous season handicap" />
      </div>
      <div className="mt-8">
        <div className="label mb-3">Score by round · {s.rounds.length} played</div>
        {s.rounds.length === 0 ? <Empty>No rounds yet this season.</Empty> : <RoundChart rounds={s.rounds} avg={s.avg} />}
      </div>
    </>
  );
}

const shortWeek = (r: Season["rounds"][number]) => r.label.replace(/^Week\s*/i, "").replace(/^Warm-?up\s*/i, "WU").replace(/^Playoff\s*/i, "P");

/** Gross per round, in play order, with the season average as a dashed line. */
function useNarrow() {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 640px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 640px)");
    const on = () => {
      setNarrow(mq.matches);
    };
    mq.addEventListener("change", on);
    return () => {
      mq.removeEventListener("change", on);
    };
  }, []);
  return narrow;
}

function RoundChart({ rounds, avg }: { rounds: Season["rounds"]; avg: number | null }) {
  const narrow = useNarrow();
  const W = narrow ? 400 : 760;
  const H = narrow ? 260 : 240;
  const pad = { l: 36, r: 16, t: 24, b: 34 };
  const ys = rounds.map((r) => r.gross);
  const lo = Math.floor(Math.min(...ys)) - 2;
  const hi = Math.ceil(Math.max(...ys)) + 2;
  const inset = narrow ? 12 : 24;
  const n = rounds.length;
  const x = (i: number) => (n === 1 ? W / 2 : pad.l + inset + (i / (n - 1)) * (W - pad.l - pad.r - inset * 2));
  const y = (g: number) => pad.t + ((hi - g) / Math.max(1, hi - lo)) * (H - pad.t - pad.b);
  const step = Math.max(1, Math.ceil((hi - lo) / 5));
  const ticks = Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  const best = Math.min(...ys);

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Gross score by round">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="currentColor" strokeOpacity={0.08} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="num fill-current text-[11px] opacity-40">
              {t}
            </text>
          </g>
        ))}
        {avg !== null && (
          <g>
            <line x1={pad.l} x2={W - pad.r} y1={y(avg)} y2={y(avg)} stroke="currentColor" strokeOpacity={0.35} strokeDasharray="4 4" />
            <text x={W - pad.r} y={y(avg) - 6} textAnchor="end" className="label fill-current text-[10px] opacity-60">
              Avg {avg.toFixed(1)}
            </text>
          </g>
        )}
        {rounds.map((r, i) => (
          <text key={r.weekId} x={x(i)} y={H - 10} textAnchor="middle" className="num fill-current text-[12px] opacity-50">
            {shortWeek(r)}
          </text>
        ))}
        {n > 1 && <polyline points={rounds.map((r, i) => `${x(i)},${y(r.gross)}`).join(" ")} fill="none" stroke="currentColor" strokeWidth={1.75} />}
        {rounds.map((r, i) => (
          <g key={r.weekId}>
            <title>{`${r.label}${r.nine ? ` · ${r.nine}` : ""}: ${r.gross}`}</title>
            <circle cx={x(i)} cy={y(r.gross)} r={4.5} className={r.gross === best ? "fill-gold" : "fill-bg"} stroke="currentColor" strokeWidth={1.75} strokeDasharray={r.kind === "warmup" ? "2 2" : undefined} />
            <text x={x(i)} y={y(r.gross) - 11} textAnchor="middle" className={cn("num fill-current text-[12px] font-bold", r.gross === best && "fill-gold")}>
              {r.gross}
            </text>
          </g>
        ))}
      </svg>
      <p className="mt-2 text-[13px] text-faint">9-hole gross each week. Gold marks the best round{rounds.some((r) => r.kind === "warmup") ? "; dashed rings are warm-ups" : ""}.</p>
    </div>
  );
}

/** Handicap by year: lower is better, so the axis runs low at the top. */
function HcpChart({ points }: { points: Career["hcpByYear"] }) {
  const W = 760;
  const H = 240;
  const pad = { l: 36, r: 16, t: 20, b: 32 };
  const ys = points.map((p) => p.hcp);
  const lo = Math.min(...ys) >= 0 ? Math.max(0, Math.floor(Math.min(...ys)) - 1) : Math.floor(Math.min(...ys)) - 1;
  const hi = Math.ceil(Math.max(...ys)) + 1;
  const y0 = points[0].year;
  const y1 = points[points.length - 1].year;
  const inset = 28;
  const x = (yr: number) => pad.l + inset + ((yr - y0) / Math.max(1, y1 - y0)) * (W - pad.l - pad.r - inset * 2);
  const y = (h: number) => pad.t + ((h - lo) / Math.max(1, hi - lo)) * (H - pad.t - pad.b);
  const step = Math.max(1, Math.ceil((hi - lo) / 5));
  const ticks = Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  const years = Array.from({ length: y1 - y0 + 1 }, (_, i) => y0 + i);

  return (
    <div className="-mx-5 overflow-x-auto px-5">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[520px]" role="img" aria-label="Handicap by year">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="currentColor" strokeOpacity={0.08} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="num fill-current text-[11px] opacity-40">
              {Math.round(t)}
            </text>
          </g>
        ))}
        {years.map((yr) => (
          <text key={yr} x={x(yr)} y={H - 8} textAnchor="middle" className="num fill-current text-[12px] opacity-50">
            {yr}
          </text>
        ))}
        <polyline points={points.map((p) => `${x(p.year)},${y(p.hcp)}`).join(" ")} fill="none" stroke="currentColor" strokeWidth={1.75} />
        {points.map((p) => (
          <g key={p.year}>
            <circle cx={x(p.year)} cy={y(p.hcp)} r={4.5} className={p.live ? "fill-live" : "fill-bg"} stroke="currentColor" strokeWidth={1.75} strokeDasharray={p.summary ? "2 2" : undefined} />
            <text x={x(p.year)} y={y(p.hcp) - 11} textAnchor="middle" className="num fill-current text-[12px] font-bold">
              {p.hcp % 1 === 0 ? p.hcp : p.hcp.toFixed(1)}
            </text>
          </g>
        ))}
      </svg>
      <p className="mt-2 text-[13px] text-faint">Final handicap each year. Lower is better, so it sits higher on the chart. Dashed rings are summary years.</p>
    </div>
  );
}
