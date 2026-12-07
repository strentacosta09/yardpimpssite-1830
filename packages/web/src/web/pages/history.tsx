import { Trophy } from "lucide-react";
import { Link } from "wouter";
import { BracketView } from "../components/bracket";
import { Empty, ErrorBox, Loading, Page, PageHead, Reveal, SeasonSelect, SectionHead } from "../components/kit";
import { useSeasonParam } from "../hooks/use-season";
import { fmtHcp } from "../lib/format";
import type { Out } from "../lib/types";
import { cn } from "../lib/utils";
import { useChampions, useHistoryPlayers, useHistorySeason } from "../queries/history";

type Champ = Out["history"]["champions"][number];
type SeasonData = Out["history"]["season"];

export default function HistoryPage() {
  const champs = useChampions();
  const [sid, setSid] = useSeasonParam();
  const wall = (champs.data ?? []).filter((c) => c.status !== "setup");
  const selected = sid ?? wall.find((c) => c.status === "complete")?.id ?? wall[0]?.id ?? null;
  const q = useHistorySeason(selected);

  return (
    <Page>
      <PageHead
        kicker={wall.length ? `${wall[wall.length - 1].year}–${wall[0].year}` : "The archive"}
        title="History"
        sub="Every season since the league moved online, plus the paper years before it."
      />
      {champs.isLoading && <Loading />}
      {champs.error && <ErrorBox error={champs.error} retry={() => champs.refetch()} />}
      {champs.data && (
        <>
          <Reveal i={1} className="mb-16">
            <SectionHead label="Champions" title="The wall" />
            {wall.length === 0 ? <Empty>No seasons yet.</Empty> : <Wall rows={wall} selected={selected} onPick={setSid} />}
          </Reveal>

          <Reveal i={2} className="mb-16">
            <SectionHead
              label="Season by season"
              title={q.data ? `${q.data.season.year}` : "Season"}
              right={<SeasonSelect seasons={wall} value={selected} onChange={setSid} />}
            />
            {q.isLoading && <Loading />}
            {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
            {q.data && <SeasonDetail d={q.data} />}
          </Reveal>

          <Reveal i={3}>
            <Players />
          </Reveal>
        </>
      )}
    </Page>
  );
}

function Wall({ rows, selected, onPick }: { rows: Champ[]; selected: number | null; onPick: (id: number) => void }) {
  return (
    <div className="grid grid-cols-1 border-t border-l border-rule sm:grid-cols-2 lg:grid-cols-4">
      {rows.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={() => onPick(c.id)}
          className={cn(
            "relative border-r border-b border-rule p-5 text-left transition-colors hover:bg-white/[0.03]",
            c.reigning && "before:absolute before:inset-x-0 before:top-0 before:h-[3px] before:bg-gold",
            selected === c.id && "bg-white/[0.035] shadow-[inset_0_-2px_0_0_var(--color-ink)]",
          )}
        >
          <div className="flex items-baseline justify-between gap-3">
            <span className={cn("num text-[40px] font-extrabold leading-none", c.reigning && "text-gold")}>{c.year}</span>
            {c.reigning && <span className="label text-gold">Reigning</span>}
            {!c.reigning && c.status !== "complete" && <span className="label">In play</span>}
          </div>
          <div className="label mt-2">
            {c.detail === "summary" ? (c.course ? `${c.course} · records only` : "Records only") : (c.course ?? "Course unknown")}
          </div>
          <div className="mt-5 flex items-start gap-2">
            <Trophy className={cn("mt-1 size-4 shrink-0", c.champion ? "text-gold" : "text-faint")} />
            {c.champion ? (
              <div className="min-w-0">
                <div className="name text-[21px] leading-tight">{c.champion.label}</div>
              </div>
            ) : (
              <span className="name text-[21px] text-faint">TBD</span>
            )}
          </div>
          <div className="mt-3 flex items-baseline gap-2 border-t border-rule pt-3">
            <span className="label shrink-0 whitespace-nowrap">Runner-up</span>
            <span className={cn("name truncate text-[16px]", !c.runnerUp && "text-faint")}>
              {c.runnerUp?.label ?? (c.status === "complete" ? "Not recorded" : "TBD")}
            </span>
          </div>
        </button>
      ))}
    </div>
  );
}

/** Champion + runner-up line for years with no standings table to carry the trophy. */
function Honours({ d }: { d: SeasonData }) {
  const s = d.season;
  const rows = [
    { k: "Champions", t: s.champion, gold: true },
    { k: "Runners-up", t: s.runnerUp, gold: false },
  ];
  return (
    <div className="mb-10 grid max-w-2xl grid-cols-1 border-t border-l border-rule sm:grid-cols-2">
      {rows.map((r) => (
        <div key={r.k} className="border-r border-b border-rule p-5">
          <div className="label mb-2 flex items-center gap-2">
            {r.gold && <Trophy className={cn("size-3.5", r.t ? "text-gold" : "text-faint")} />}
            {r.k}
          </div>
          {r.t ? (
            <Link href={`/teams/${r.t.id}`} className={cn("name text-[24px] leading-tight underline-offset-4 hover:underline", r.gold && "text-gold")}>
              {r.t.label}
            </Link>
          ) : (
            <span className="name text-[24px] text-faint">Not recorded</span>
          )}
        </div>
      ))}
    </div>
  );
}

/** A summary year's roster, when one was entered (more teams than just the honours). */
function RecordTeams({ d }: { d: SeasonData }) {
  const s = d.season;
  const teams = [
    ...new Map(d.finals.filter((r) => r.teamId !== null).map((r) => [r.teamId!, { id: r.teamId!, label: r.teamLabel!, number: r.teamNumber! }])).values(),
  ].sort((a, b) => a.number - b.number);
  if (teams.length <= 2) return null;
  return (
    <div className="mb-10">
      <div className="label mb-3">Teams · {teams.length}</div>
      <div className="grid max-w-3xl grid-cols-1 border-t border-l border-rule sm:grid-cols-2">
        {teams.map((t) => (
          <Link key={t.id} href={`/teams/${t.id}`} className="flex items-baseline gap-3 border-r border-b border-rule px-4 py-3 hover:bg-white/[0.03]">
            <span className="num w-6 shrink-0 text-[15px] font-bold text-dim">{t.number}</span>
            <span className={cn("name min-w-0 flex-1 truncate text-[18px]", s.champion?.id === t.id && "text-gold")}>{t.label}</span>
            {s.champion?.id === t.id && <Trophy className="size-3.5 shrink-0 self-center text-gold" />}
            {s.runnerUp?.id === t.id && <span className="label shrink-0">Runner-up</span>}
          </Link>
        ))}
      </div>
    </div>
  );
}

function SeasonDetail({ d }: { d: SeasonData }) {
  const s = d.season;
  if (s.detail === "summary") {
    return (
      <div>
        <Honours d={d} />
        {s.notes && <p className="mb-6 max-w-2xl text-[15px] text-dim">{s.notes}</p>}
        <RecordTeams d={d} />
        {d.finals.some((r) => r.finalHcp !== null) && (
          <>
            <div className="label mb-3">Final handicaps</div>
            <FinalsTable rows={d.finals.filter((r) => r.finalHcp !== null)} />
          </>
        )}
        {d.bracket.length > 0 && (
          <div className="mt-12">
            <SectionHead label="Playoffs" />
            <BracketView rounds={d.bracket} championId={s.champion?.id} />
          </div>
        )}
      </div>
    );
  }
  const standings = d.standings ?? [];
  const regular = d.weeks.filter((w) => w.kind === "regular");
  return (
    <div>
      {s.notes && <p className="mb-6 max-w-2xl text-[15px] text-dim">{s.notes}</p>}
      <div className="mb-12">
        <div className="label mb-3">Final standings · {s.course ?? "course unknown"}</div>
        {standings.length === 0 ? (
          <Empty>No standings for this season.</Empty>
        ) : (
          <div className="-mx-5 overflow-x-auto px-5">
            <table className="w-full min-w-[520px] border-collapse">
              <thead>
                <tr className="border-b border-rule text-left">
                  <th className="label w-12 py-3 font-semibold">#</th>
                  <th className="label py-3 font-semibold">Team</th>
                  <th className="label w-16 py-3 text-right font-semibold">P</th>
                  <th className="label w-20 py-3 text-right font-semibold">PF</th>
                  <th className="label w-20 py-3 text-right font-semibold">PA</th>
                </tr>
              </thead>
              <tbody>
                {standings.map((r) => (
                  <tr key={r.teamId} className="border-b border-rule">
                    <td className="num py-3 text-[17px] font-bold">{r.rank}</td>
                    <td className="py-3">
                      <span className="flex items-center gap-2.5">
                        <Link href={`/teams/${r.teamId}`} className="name text-[18px] underline-offset-4 hover:underline">
                          {r.label}
                        </Link>
                        {s.champion?.id === r.teamId && <Trophy className="size-3.5 text-gold" />}
                      </span>
                    </td>
                    <td className="num py-3 text-right text-dim">{r.played}</td>
                    <td className="num py-3 text-right text-[17px] font-bold">{r.pointsFor}</td>
                    <td className="num py-3 text-right text-dim">{r.pointsAgainst}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="mb-12">
        <div className="label mb-3">Playoffs</div>
        {d.bracket.length ? <BracketView rounds={d.bracket} championId={s.champion?.id} /> : <Empty>Playoff results haven't been entered for {s.year}.</Empty>}
      </div>

      <div className="mb-12">
        <div className="label mb-3">Week by week</div>
        {regular.length === 0 ? (
          <Empty>No weeks on record.</Empty>
        ) : (
          <div className="grid grid-cols-1 border-t border-l border-rule sm:grid-cols-2 lg:grid-cols-3">
            {d.weeks.map((w) => (
              <div key={w.id} className="border-r border-b border-rule p-4">
                <div className="mb-2 flex items-baseline justify-between">
                  <span className="num text-[17px] font-bold">{w.label}</span>
                  <span className="label">
                    {w.status === "rainout"
                      ? "Rainout"
                      : w.status === "skipped"
                        ? "Skipped"
                        : w.status === "decided"
                          ? "Decided · no card entered"
                          : w.kind === "warmup"
                            ? "Warm-up"
                            : ""}
                  </span>
                </div>
                {w.matches.map((m) => {
                  const hw = (m.pointsHome ?? 0) >= (m.pointsAway ?? 0);
                  const aw = (m.pointsAway ?? 0) >= (m.pointsHome ?? 0);
                  return (
                    <Link key={m.id} href={`/match/${m.id}`} className="block border-t border-rule py-1.5 first:border-t-0 hover:bg-white/[0.03]">
                      <span className="flex items-center gap-2 text-[15px]">
                        <span className={cn("name min-w-0 flex-1 truncate", !hw && "text-dim")}>{m.home.label}</span>
                        <span className={cn("num w-6 text-right font-bold", !hw && "text-dim")}>{m.pointsHome ?? "–"}</span>
                      </span>
                      <span className="flex items-center gap-2 text-[15px]">
                        <span className={cn("name min-w-0 flex-1 truncate", !aw && "text-dim")}>{m.away.label}</span>
                        <span className={cn("num w-6 text-right font-bold", !aw && "text-dim")}>{m.pointsAway ?? "–"}</span>
                      </span>
                    </Link>
                  );
                })}
                {w.matches.length === 0 && <span className="text-[14px] text-faint">No matches</span>}
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <div className="label mb-3">Handicaps at season end</div>
        <FinalsTable rows={d.finals} />
      </div>
    </div>
  );
}

function FinalsTable({ rows }: { rows: SeasonData["finals"] }) {
  if (!rows.length) return <Empty>No handicaps on record.</Empty>;
  return (
    <div className="-mx-5 overflow-x-auto px-5">
      <table className="w-full min-w-[480px] border-collapse">
        <thead>
          <tr className="border-b border-rule text-left">
            <th className="label py-3 font-semibold">Player</th>
            <th className="label py-3 font-semibold">Partner</th>
            <th className="label w-28 py-3 text-right font-semibold">Prev. season hcp</th>
            <th className="label w-24 py-3 text-right font-semibold">Final</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.playerId} className="border-b border-rule">
              <td className="py-2.5">
                <Link href={`/history/players/${r.playerId}`} className="name text-[18px] underline-offset-4 hover:underline">
                  {r.name}
                </Link>
              </td>
              <td className="py-2.5">
                {r.teamId !== null && r.teamLabel ? (
                  <Link href={`/teams/${r.teamId}`} className="text-[15px] text-dim hover:text-ink">
                    {r.teamLabel
                      .split(" & ")
                      .filter((n) => n !== r.name)
                      .join(" & ") || "—"}
                  </Link>
                ) : (
                  <span className="text-faint">—</span>
                )}
              </td>
              <td className="num py-2.5 text-right text-dim">{r.seed ?? "—"}</td>
              <td className="num py-2.5 text-right text-[17px] font-bold">{fmtHcp(r.finalHcp, 2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Players() {
  const q = useHistoryPlayers();
  const rows = (q.data ?? []).filter((p) => p.seasons > 0).sort((a, b) => b.seasons - a.seasons || a.name.localeCompare(b.name));
  return (
    <div>
      <SectionHead label="Careers" title="Everyone who's played" />
      {q.isLoading && <Loading />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
      {q.data && rows.length === 0 && <Empty>No players yet.</Empty>}
      {rows.length > 0 && (
        <div className="grid grid-cols-2 border-t border-l border-rule sm:grid-cols-3 lg:grid-cols-4">
          {rows.map((p) => (
            <Link
              key={p.id}
              href={`/history/players/${p.id}`}
              className="flex min-h-[56px] items-center justify-between gap-3 border-r border-b border-rule px-4 py-3 hover:bg-white/[0.03]"
            >
              <span className="name truncate text-[19px]">{p.name}</span>
              <span className="label shrink-0">
                {p.seasons} season{p.seasons === 1 ? "" : "s"}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
