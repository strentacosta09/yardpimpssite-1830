import { BracketView } from "../components/bracket";
import { Link } from "wouter";
import { Empty, ErrorBox, Loading, Page, PageHead, Reveal, SeasonSelect, SectionHead } from "../components/kit";
import { useSeasonParam } from "../hooks/use-season";
import type { Out } from "../lib/types";
import { cn } from "../lib/utils";
import { useSeasons, useStandings } from "../queries/league";

type Row = Out["league"]["standings"]["rows"][number];

export default function StandingsPage() {
  const [sid, setSid] = useSeasonParam();
  const seasons = useSeasons();
  const q = useStandings(sid);
  const d = q.data;
  const leader = d?.rows[0]?.pointsFor ?? 0;
  return (
    <Page>
      <PageHead
        kicker={d ? `${d.season.year} · Regular season` : "Standings"}
        title="Standings"
        sub={d ? `Top ${d.playoffLine} make the playoffs. Ties: head-to-head points, then combined net.` : undefined}
        right={seasons.data && <SeasonSelect seasons={seasons.data.filter((s) => s.detail !== "summary")} value={d?.season.id ?? sid} onChange={setSid} />}
      />
      {q.isLoading && <Loading />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
      {d && d.rows.length === 0 && <Empty>No teams set for this season yet.</Empty>}
      {d && d.rows.length > 0 && (
        <>
          <Reveal i={1} className="mb-16">
            <div className="-mx-5 overflow-x-auto px-5">
              <table className="w-full min-w-[560px] border-collapse">
                <thead>
                  <tr className="border-b border-rule text-left">
                    <th className="label w-14 py-3 font-semibold">#</th>
                    <th className="label py-3 font-semibold">Team</th>
                    <th className="label w-16 py-3 text-right font-semibold">P</th>
                    <th className="label w-20 py-3 text-right font-semibold">PF</th>
                    <th className="label w-20 py-3 text-right font-semibold">PA</th>
                    <th className="label w-20 py-3 text-right font-semibold">Back</th>
                  </tr>
                </thead>
                <tbody>
                  {d.rows.map((r, i) => (
                    <StandingRow key={r.teamId} r={r} line={i === d.playoffLine - 1 && d.rows.length > d.playoffLine} back={leader - r.pointsFor} />
                  ))}
                </tbody>
              </table>
            </div>
            {d.rows.length > d.playoffLine && (
              <div className="mt-3 flex items-center gap-3">
                <span className="h-px w-8 bg-gold" />
                <span className="label">Playoff line</span>
              </div>
            )}
          </Reveal>

          <Reveal i={2} className="mb-16">
            <SectionHead label="Week by week" title="Points per match" />
            {d.weeks.length === 0 ? (
              <Empty>No regular-season weeks yet.</Empty>
            ) : (
              <div className="-mx-5 overflow-x-auto px-5">
                <table className="border-collapse">
                  <thead>
                    <tr className="border-b border-rule">
                      <th className="label sticky left-0 z-10 min-w-[150px] bg-bg py-3 pr-4 text-left font-semibold md:min-w-[190px]">Team</th>
                      {d.weeks.map((w) => (
                        <th key={w.id} className="label min-w-[46px] px-1 py-3 text-center font-semibold">
                          {w.number || "—"}
                        </th>
                      ))}
                      <th className="label min-w-[56px] py-3 pl-3 text-right font-semibold">Tot</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.rows.map((r) => (
                      <tr key={r.teamId} className="border-b border-rule">
                        <td className="sticky left-0 z-10 bg-bg py-2.5 pr-4">
                          <Link href={`/teams/${r.teamId}`} className="name block max-w-[190px] truncate text-[16px] leading-tight hover:underline">
                            {r.label}
                          </Link>
                        </td>
                        {r.byWeek.map((w) => (
                          <td key={w.weekId} className="num px-1 py-2.5 text-center text-[15px]">
                            {w.points === null ? (
                              <span className="text-faint">·</span>
                            ) : (
                              <span
                                className={cn(w.points >= 14 ? "font-bold text-ink" : w.points <= 8 ? "text-dim" : "")}
                                title={w.opp ? `vs ${w.opp}` : undefined}
                              >
                                {fmtPts(w.points)}
                              </span>
                            )}
                          </td>
                        ))}
                        <td className="num py-2.5 pl-3 text-right text-[16px] font-bold">{fmtPts(r.pointsFor)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="label mt-3 text-faint">
              22 points a match: 2 per hole, plus 2 match bonus and 2 medal bonus (lower team gross). Hover a score for the opponent.
            </div>
          </Reveal>

          <Reveal i={3}>
            <SectionHead label="Playoffs" title="Bracket" />
            <BracketView rounds={d.bracket} championId={d.championTeamId} />
          </Reveal>
        </>
      )}
    </Page>
  );
}

const fmtPts = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function StandingRow({ r, line, back }: { r: Row; line: boolean; back: number }) {
  return (
    <tr className={cn("border-b border-rule", line && "border-b-gold")} style={line ? { borderBottomColor: "var(--color-gold)" } : undefined}>
      <td className="num py-4 text-[28px] font-bold leading-none md:text-[34px]">{r.rank}</td>
      <td className="py-4">
        <div className="min-w-0">
          <Link href={`/teams/${r.teamId}`} className="name text-[19px] leading-tight hover:underline">
            {r.players.map((p, i) => (
              <span key={p}>
                {i > 0 && <span className="text-faint"> & </span>}
                {p}
              </span>
            ))}
            {r.players.length === 0 && r.label}
          </Link>
          {r.tiebreak && <div className="label mt-1 text-gold">{r.tiebreak}</div>}
        </div>
      </td>
      <td className="num py-4 text-right text-[16px] text-dim">{r.played}</td>
      <td className="num py-4 text-right text-[22px] font-bold">{fmtPts(r.pointsFor)}</td>
      <td className="num py-4 text-right text-[16px] text-dim">{fmtPts(r.pointsAgainst)}</td>
      <td className="num py-4 text-right text-[16px] text-dim">{back > 0 ? fmtPts(back) : "—"}</td>
    </tr>
  );
}
