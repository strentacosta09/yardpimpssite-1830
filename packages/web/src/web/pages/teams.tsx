import { ArrowRight } from "lucide-react";
import { Link } from "wouter";
import { Empty, ErrorBox, Loading, Page, PageHead, Reveal, SeasonSelect } from "../components/kit";
import { useSeasonParam } from "../hooks/use-season";
import { fmtHcp } from "../lib/format";
import { useSeasons, useTeams } from "../queries/league";

export default function TeamsPage() {
  const [sid, setSid] = useSeasonParam();
  const seasons = useSeasons();
  const q = useTeams(sid);
  const d = q.data;
  const teams = d ? [...d.teams].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.label.localeCompare(b.label)) : [];
  return (
    <Page>
      <PageHead
        kicker={d ? `${d.season.year}${d.season.course ? ` · ${d.season.course}` : ""}` : "Teams"}
        title="Teams"
        right={seasons.data && <SeasonSelect seasons={seasons.data.filter((s) => s.detail !== "summary")} value={d?.season.id ?? sid} onChange={setSid} />}
      />
      {q.isLoading && <Loading />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
      {d && teams.length === 0 && <Empty>No teams set up for this season yet.</Empty>}
      {d && teams.length > 0 && (
        <Reveal i={1} className="grid gap-px bg-rule md:grid-cols-2">
          {teams.map((t) => (
            <section key={t.id} className="bg-bg p-5 md:p-7">
              <div className="mb-5 flex items-start justify-between gap-4">
                <Link href={`/teams/${t.id}`} className="btn btn-sm">
                  Matches &amp; scores <ArrowRight className="size-3.5" />
                </Link>
                <div className="flex gap-6 text-right">
                  <div>
                    <div className="num text-[28px] font-bold leading-none">{t.rank ?? "—"}</div>
                    <div className="label mt-1.5">Place</div>
                  </div>
                  <div>
                    <div className="num text-[28px] font-bold leading-none">{t.pointsFor ?? 0}</div>
                    <div className="label mt-1.5">Points</div>
                  </div>
                  <div>
                    <div className="num text-[28px] font-bold leading-none">{t.hcp ?? "—"}</div>
                    <div className="label mt-1.5">Team hcp</div>
                  </div>
                </div>
              </div>
              <div>
                {t.players.map((p) => (
                  <div key={p.playerId} className="border-t border-rule py-3.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <Link href={`/history/players/${p.playerId}`} className="name text-[26px] leading-tight hover:underline">
                        {p.name}
                      </Link>
                      <span className="num text-[22px] font-bold">{fmtHcp(p.current, 1)}</span>
                    </div>
                    <div className="label mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                      <span>Prev. season hcp {p.seed ?? "—"}</span>
                      <span>{p.rounds} rounds</span>
                      <span>Avg {p.avg !== null ? p.avg.toFixed(1) : "—"}</span>
                      <span>Best {p.best ?? "—"}</span>
                    </div>
                  </div>
                ))}
              </div>
              {t.pointsAgainst !== null && t.pointsAgainst !== undefined && <div className="label mt-3 text-faint">{t.pointsAgainst} points against</div>}
            </section>
          ))}
        </Reveal>
      )}
    </Page>
  );
}
