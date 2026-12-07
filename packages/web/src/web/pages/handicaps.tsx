import { Link } from "wouter";
import { Empty, ErrorBox, Loading, Page, PageHead, Reveal, SeasonSelect, SectionHead, Sparkline } from "../components/kit";
import { useSeasonParam } from "../hooks/use-season";
import { fmtHcp } from "../lib/format";
import type { Out } from "../lib/types";
import { cn } from "../lib/utils";
import { useHandicaps, useSeasons } from "../queries/league";
import { useStoredToggle } from "../queries/prefs";

type Player = Out["league"]["handicaps"]["players"][number];

/** Running handicap after each round: average of seed (if any) and the differentials so far. */
function trend(p: Player) {
  const vals: number[] = [];
  const base = p.seed !== null ? [p.seed] : [];
  const acc = [...base];
  if (base.length) vals.push(p.seed as number);
  for (const d of p.diffs) {
    if (!d.counts) continue;
    acc.push(d.value);
    vals.push(acc.reduce((a, b) => a + b, 0) / acc.length);
  }
  return vals;
}

export default function HandicapsPage() {
  const [sid, setSid] = useSeasonParam();
  const seasons = useSeasons();
  const q = useHandicaps(sid);
  const d = q.data;
  const [byTeam, setByTeam] = useStoredToggle("handicaps_by_team", false);
  const players = d ? [...d.players].sort((a, b) => (a.current ?? 99) - (b.current ?? 99)) : [];
  const summary = d?.season.detail === "summary";
  const teams = [...(d?.teams ?? [])].sort((a, b) => a.label.localeCompare(b.label));
  const grouped = byTeam && teams.length > 0;
  const groups = grouped
    ? [
        ...teams.map((team) => ({ team, players: players.filter((p) => p.teamId === team.teamId) })),
        { team: null, players: players.filter((p) => !teams.some((t) => t.teamId === p.teamId)) },
      ].filter((g) => g.players.length)
    : [{ team: null, players }];
  const toggle = teams.length > 0 && players.length > 0 && (
    <div role="group" aria-label="Handicap view" className="flex flex-wrap gap-1.5">
      {([false, true] as const).map((on) => (
        <button
          type="button"
          key={String(on)}
          aria-pressed={grouped === on}
          className={cn("btn btn-sm", grouped === on && "btn-solid")}
          onClick={() => setByTeam(on)}
        >
          {on ? "Group by team" : "Individual"}
        </button>
      ))}
    </div>
  );

  return (
    <Page>
      <PageHead
        kicker={d ? `${d.season.year}${d.season.course ? ` · ${d.season.course}` : ""}` : "Handicaps"}
        title="Handicaps"
        sub={
          d?.season.lockPlayoffHcps
            ? "Average of the previous season handicap and every differential this season, warm-ups included. Locked at the end of the regular season — playoff rounds don't count."
            : "Average of the previous season handicap and every differential this season, warm-ups included."
        }
        right={
          seasons.data && (
            <SeasonSelect seasons={seasons.data.filter((s) => s.detail !== "summary" || s.hasFinals)} value={d?.season.id ?? sid} onChange={setSid} />
          )
        }
      />
      {q.isLoading && <Loading />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
      {d && (
        <Reveal i={1}>
          {d.teams.length > 0 && (
            <div className="mb-14">
              <SectionHead label="Team handicaps" right={<span className="label text-faint">floor((A + B) × 0.85)</span>} />
              <div className="grid grid-cols-2 gap-px bg-rule sm:grid-cols-3 lg:grid-cols-6">
                {[...d.teams]
                  .sort((a, b) => a.label.localeCompare(b.label))
                  .map((t) => (
                    <Link key={t.teamId} href={`/teams/${t.teamId}`} className="group block bg-bg p-4 hover:bg-white/[0.03]">
                      <div className="num text-[40px] font-bold leading-none">{t.hcp ?? "—"}</div>
                      <div className="name mt-3 text-[16px] leading-snug group-hover:underline">{t.label}</div>
                    </Link>
                  ))}
              </div>
            </div>
          )}

          <SectionHead label={summary ? "Final handicaps" : "Players"} title={summary ? "Season summary" : "Differentials by week"} right={toggle} />
          {players.length === 0 && <Empty>No handicaps for this season yet.</Empty>}
          {players.length > 0 && summary && (
            <div className="max-w-[520px]">
              {groups.map(({ team, players }) => (
                <div key={team?.teamId ?? "individual"}>
                  {team && (
                    <div className="mt-3 border-t border-rule py-2">
                      <TeamGroup team={team} />
                    </div>
                  )}
                  {players.map((p) => (
                    <div key={p.playerId} className="flex items-baseline justify-between border-t border-rule py-2.5">
                      <Link href={`/history/players/${p.playerId}`} className="name text-[18px] hover:underline">
                        {p.name}
                      </Link>
                      <span className="num text-[20px] font-bold">{fmtHcp(p.current, 2)}</span>
                    </div>
                  ))}
                </div>
              ))}
              <p className="mt-4 text-[13px] text-faint">No sheet survives for this year — finals come from the next year's previous season handicaps.</p>
            </div>
          )}
          {players.length > 0 && !summary && (
            <>
              <div className="-mx-5 overflow-x-auto px-5">
                <table className="w-full min-w-[900px] border-collapse">
                  <thead>
                    <tr className="border-b border-rule">
                      <th className="label sticky left-0 z-10 bg-bg py-2 pr-3 text-left font-semibold">Player</th>
                      <th className="label px-1.5 py-2 text-right font-semibold leading-tight" title="Previous season handicap">
                        Prev.
                        <br />
                        season
                      </th>
                      {d.weeks.map((w) => (
                        <th key={w.id} className={cn("label px-1.5 py-2 text-right font-semibold", w.kind === "warmup" && "text-faint")} title={w.label}>
                          {shortWeek(w.label, w.kind)}
                        </th>
                      ))}
                      <th className="label px-2 py-2 text-center font-semibold">Trend</th>
                      <th className="label py-2 pl-2 text-right font-semibold text-ink">Now</th>
                    </tr>
                  </thead>
                  {groups.map(({ team, players }) => (
                    <tbody key={team?.teamId ?? "individual"}>
                      {team && (
                        <tr className="border-y border-rule bg-panel">
                          <th scope="rowgroup" className="sticky left-0 z-10 whitespace-nowrap bg-panel py-2 pr-3 text-left font-normal">
                            <TeamGroup team={team} />
                          </th>
                          <td colSpan={d.weeks.length + 3} />
                        </tr>
                      )}
                      {players.map((p) => {
                        const byWeek = new Map(p.diffs.map((x) => [x.weekId, x]));
                        return (
                          <tr key={p.playerId} className="border-b border-rule">
                            <td className="sticky left-0 z-10 bg-bg py-2.5 pr-3">
                              <div className="flex items-center gap-2.5">
                                <Link href={`/history/players/${p.playerId}`} className="name truncate text-[17px] hover:underline">
                                  {p.name}
                                </Link>
                              </div>
                            </td>
                            <td className="num px-1.5 text-right text-[14px] text-dim" title="Previous season handicap">
                              {p.seed ?? "—"}
                            </td>
                            {d.weeks.map((w) => {
                              const x = byWeek.get(w.id);
                              return (
                                <td
                                  key={w.id}
                                  className="num px-1.5 text-right text-[14px] tabular-nums"
                                  title={
                                    x
                                      ? `${x.label}: ${x.gross} gross · (${x.gross} − ${x.rating}) × ${x.multiplier} / ${x.slope}${x.note ? ` · ${x.note}` : ""}${x.counts ? "" : " · not counted — handicaps locked for the playoffs"}`
                                      : undefined
                                  }
                                >
                                  {x ? (
                                    <span className={cn(x.source !== "calculated" && "text-gold", !x.counts && "text-faint line-through")}>
                                      {x.value.toFixed(1)}
                                    </span>
                                  ) : (
                                    <span className="text-faint">·</span>
                                  )}
                                </td>
                              );
                            })}
                            <td className="px-2 text-center text-dim">
                              <Sparkline values={trend(p)} width={80} height={22} className="inline-block" />
                            </td>
                            <td className="num pl-2 text-right text-[20px] font-bold">{fmtHcp(p.current, 2)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  ))}
                </table>
              </div>
              <p className="mt-4 text-[13px] text-faint">
                Differential = (9-hole gross − rating) × {d.season.year <= 2021 ? "110.5" : "113"} / slope. Hover a number for the round. Matches use the
                handicap frozen when they start. Next year's previous season handicap is this year's final, rounded.
                {d.season.lockPlayoffHcps &&
                  " Struck-through playoff rounds are on record but don't count — handicaps were locked at the end of the regular season."}
              </p>
            </>
          )}
        </Reveal>
      )}
    </Page>
  );
}

function TeamGroup({ team }: { team: Out["league"]["handicaps"]["teams"][number] }) {
  return (
    <div className="space-y-0.5">
      <Link href={`/teams/${team.teamId}`} className="name text-[16px] hover:underline">
        {team.label}
      </Link>
      <div className="label text-[10px]">Team hcp {team.hcp ?? "—"}</div>
    </div>
  );
}

function shortWeek(label: string, kind: string) {
  const n = label.match(/\d+/)?.[0];
  if (kind === "warmup") return `W${n ?? ""}`;
  if (kind === "playoff") {
    // "Semi Final · Wk 1" → SF1, "Championship" → CH, "Quarter Final" → QF
    const [name, wk] = label.split("·");
    const words = name.trim().split(/\s+/);
    const abbr =
      words.length > 1
        ? words
            .map((x) => x[0])
            .join("")
            .toUpperCase()
        : name.trim().slice(0, 2).toUpperCase();
    return `${abbr}${wk?.match(/\d+/)?.[0] ?? ""}`;
  }
  return n ?? label.slice(0, 3);
}
