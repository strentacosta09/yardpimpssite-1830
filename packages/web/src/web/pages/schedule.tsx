import { CloudRain, Gavel, Trophy } from "lucide-react";
import { Link } from "wouter";
import { BracketView } from "../components/bracket";
import { Empty, ErrorBox, Loading, Page, PageHead, Reveal, SeasonSelect, SectionHead, StatusTag } from "../components/kit";
import { useSeasonParam } from "../hooks/use-season";
import { fmtDate, isLiveStatus } from "../lib/format";
import type { Out } from "../lib/types";
import { cn } from "../lib/utils";
import { useSchedule, useSeasons } from "../queries/league";

type Week = Out["league"]["schedule"]["weeks"][number];

export default function SchedulePage() {
  const [sid, setSid] = useSeasonParam();
  const seasons = useSeasons();
  const sched = useSchedule(sid);
  const d = sched.data;
  const groups: { key: string; label: string; weeks: Week[] }[] = [];
  if (d) {
    const warm = d.weeks.filter((w) => w.kind === "warmup");
    const playoff = d.weeks.filter((w) => w.kind === "playoff");
    const reg = d.weeks.filter((w) => w.kind === "regular" || w.kind === "off");
    if (warm.length) groups.push({ key: "w", label: "Warm-up", weeks: warm });
    groups.push({ key: "r", label: "Regular season", weeks: reg });
    if (playoff.length) groups.push({ key: "p", label: "Playoffs", weeks: playoff });
  }
  return (
    <Page>
      <PageHead
        kicker={d ? `${d.season.year}${d.season.course ? ` · ${d.season.course}` : ""}` : "Schedule"}
        title="Schedule"
        right={seasons.data && <SeasonSelect seasons={seasons.data.filter((s) => s.detail !== "summary")} value={d?.season.id ?? sid} onChange={setSid} />}
      />
      {sched.isLoading && <Loading />}
      {sched.error && <ErrorBox error={sched.error} retry={() => sched.refetch()} />}
      {d && d.weeks.length === 0 && <Empty>No schedule for this season yet.</Empty>}
      {d &&
        groups.map((g, gi) => (
          <Reveal key={g.key} i={gi + 1} className="mb-14">
            <SectionHead label={g.label} />
            <div>
              {g.weeks.map((w) => (
                <WeekRow key={w.id} w={w} />
              ))}
            </div>
          </Reveal>
        ))}
      {d && d.bracket.length > 0 && (
        <Reveal i={groups.length + 1}>
          <SectionHead label="Bracket" title="Playoff rounds" />
          <BracketView rounds={d.bracket} championId={d.championTeamId} />
        </Reveal>
      )}
    </Page>
  );
}

function WeekRow({ w }: { w: Week }) {
  const off = w.kind === "off";
  const skipped = w.status === "skipped";
  const live = w.status === "live";
  const head = off ? "—" : w.kind === "warmup" ? `W${w.number}` : w.kind === "playoff" ? "P" : String(w.number);
  return (
    <div className={cn("grid grid-cols-[64px_1fr] gap-4 border-b border-rule py-4 md:grid-cols-[88px_200px_1fr]", (off || skipped) && "text-dim")}>
      <div className="num text-[34px] font-bold leading-none tracking-tight md:text-[44px]">{head}</div>
      <div className="min-w-0">
        <div className="flex items-center gap-2 font-display text-[15px] font-semibold">
          {live && <span className="live-dot" />}
          {w.label}
        </div>
        <div className="label mt-1.5">{[fmtDate(w.date), w.nine].filter(Boolean).join(" · ") || "Date not recorded"}</div>
        {(off || skipped || w.status === "rainout") && (
          <div className="label mt-2 inline-flex items-center gap-1.5 border border-rule px-2 py-1 text-ink">
            <CloudRain className="size-3" />
            {skipped ? "Rained out · skipped" : "Rainout · pushed back a week"}
          </div>
        )}
        {w.status === "decided" && (
          <div className="label mt-2 inline-flex items-center gap-1.5 border border-rule px-2 py-1 text-ink">
            <Gavel className="size-3" />
            Decided by the commissioner · no card entered
          </div>
        )}
      </div>
      <div className="col-span-2 md:col-span-1">
        {w.matches.length > 0 ? (
          <div className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
            {w.matches.map((m) => {
              const signed = m.status === "signed" && m.pointsHome !== null && m.pointsAway !== null;
              const won = m.status === "decided" ? m.winnerTeamId : null;
              return (
                <Link
                  key={m.id}
                  href={`/match/${m.id}`}
                  className={cn("block border border-rule px-3 py-2.5 transition-colors hover:bg-white/[0.04]", isLiveStatus(m.status) && "border-white/40")}
                >
                  <MatchLine
                    label={m.home.label}
                    pts={signed ? m.pointsHome : null}
                    lose={(signed && m.pointsHome! < m.pointsAway!) || (!!won && won !== m.home.id)}
                    won={!!won && won === m.home.id}
                  />
                  <MatchLine
                    label={m.away.label}
                    pts={signed ? m.pointsAway : null}
                    lose={(signed && m.pointsAway! < m.pointsHome!) || (!!won && won !== m.away.id)}
                    won={!!won && won === m.away.id}
                  />
                  {!signed && (
                    <div className="mt-1.5">
                      <StatusTag status={m.status} />
                    </div>
                  )}
                </Link>
              );
            })}
          </div>
        ) : (
          !off && !skipped && <div className="label py-3 text-faint">{w.kind === "playoff" ? "Pairings after the regular season" : "Matchups TBD"}</div>
        )}
      </div>
    </div>
  );
}

function MatchLine({ label, pts, lose, won }: { label: string; pts: number | null; lose: boolean; won?: boolean }) {
  return (
    <div className="flex min-h-[26px] items-center gap-2.5">
      <span className={cn("name min-w-0 flex-1 truncate text-[16px] leading-tight", lose && "text-dim")}>{label}</span>
      {won && <Trophy className="size-3.5 shrink-0 text-gold" aria-label="Winner" />}
      {pts !== null && <span className={cn("num text-[16px] font-bold", lose ? "text-dim" : "text-ink")}>{pts}</span>}
    </div>
  );
}
