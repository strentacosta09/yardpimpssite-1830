import { ArrowRight, Check, PencilLine } from "lucide-react";
import { Link } from "wouter";
import { fmtDate, fmtDateTime, MATCH_STATUS } from "../../lib/format";
import { cn } from "../../lib/utils";
import { useCorrections, useSignoffQueue, useUpcomingMatches } from "../../queries/admin";
import { Empty, ErrorBox, Loading } from "../kit";
import { Note, Panel } from "./shared";

export function SignoffTab() {
  return (
    <div>
      <Note className="mb-6">
        Every match has a <b className="text-ink">Commissioner</b> panel at the bottom of its page. From there you can start it, pick stroke holes, enter or
        override any score on either card, settle differences, sign off for one or both teams, and correct one hole or the whole card after it's official.
      </Note>
      <Queue />
      <Upcoming />
      <Corrections />
    </div>
  );
}

function Queue() {
  const q = useSignoffQueue();
  return (
    <Panel
      title="Live and waiting for sign-off"
      right={
        q.data ? (
          <span className="label">
            {q.data.length} match{q.data.length === 1 ? "" : "es"}
          </span>
        ) : null
      }
    >
      {q.isLoading && <Loading label="Loading queue" />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
      {q.data && !q.data.length && <Empty>Nothing live right now. Matches show up here once they're started.</Empty>}
      {q.data && q.data.length > 0 && (
        <div className="border-t border-rule">
          {q.data.map((m) => {
            const homeSigned = m.signedTeams.includes(m.home.id);
            const awaySigned = m.signedTeams.includes(m.away.id);
            return (
              <Link
                key={m.id}
                href={`/match/${m.id}#commissioner`}
                className="flex min-h-[60px] flex-wrap items-center gap-x-6 gap-y-2 border-b border-rule px-2 py-3 hover:bg-panel/50"
              >
                <span className="w-32 shrink-0">
                  <span className="num block text-[13px] text-dim">
                    {m.year} · {m.week}
                  </span>
                  <span className="label text-faint">{fmtDate(m.date)}</span>
                </span>
                <span className="min-w-[220px] flex-1">
                  <span className="name block text-[16px]">
                    {m.home.label} <span className="text-faint">vs</span> {m.away.label}
                  </span>
                  <span className="label text-live">{MATCH_STATUS[m.status] ?? m.status}</span>
                </span>
                <span className="num w-40 text-[13px] text-dim">
                  Cards {m.homeFilled}/{m.expected} · {m.awayFilled}/{m.expected}
                </span>
                <span className={cn("label w-28", m.differences ? "text-red" : "text-faint")}>
                  {m.differences ? `${m.differences} difference${m.differences === 1 ? "" : "s"}` : "No differences"}
                </span>
                <span className="flex w-48 flex-col gap-1">
                  <SignMark on={homeSigned} label={m.home.label} />
                  <SignMark on={awaySigned} label={m.away.label} />
                </span>
                <ArrowRight className="size-4 text-dim" />
              </Link>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

function SignMark({ on, label }: { on: boolean; label: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[13px]", on ? "text-live" : "text-faint")}>
      {on ? <Check className="size-3.5" /> : <span className="inline-block size-3.5 border border-rule" />}
      <span className="truncate">{label}</span>
    </span>
  );
}

function Upcoming() {
  const q = useUpcomingMatches();
  return (
    <Panel title="Score a match yourself">
      <Note className="mb-4">
        Scheduled matches in the next open week of each running season. Open one to start it and enter the whole card for both teams — useful when a team can't
        score on a phone.
      </Note>
      {q.isLoading && <Loading label="Loading matches" />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
      {q.data && !q.data.length && <Empty>No scheduled matches in an active season. Set a season to Active on the Season tab first.</Empty>}
      {q.data && q.data.length > 0 && (
        <div className="border-t border-rule">
          {q.data.map((m) => (
            <Link
              key={m.id}
              href={`/match/${m.id}#commissioner`}
              className="flex min-h-[56px] flex-wrap items-center gap-x-6 gap-y-1 border-b border-rule px-2 py-2 hover:bg-panel/50"
            >
              <span className="num w-32 shrink-0 text-[13px] text-dim">
                {m.year} · {m.week}
              </span>
              <span className="label w-28 text-faint">{fmtDate(m.date)}</span>
              <span className="name min-w-[220px] flex-1 text-[16px]">
                {m.home} <span className="text-faint">vs</span> {m.away}
              </span>
              {!m.hasNine && <span className="label text-red">No nine set for this week</span>}
              <span className="label inline-flex items-center gap-1.5 text-ink">
                <PencilLine className="size-3.5" /> Score it
              </span>
            </Link>
          ))}
        </div>
      )}
    </Panel>
  );
}

function Corrections() {
  const q = useCorrections();
  return (
    <Panel title="Corrections log">
      {q.isLoading && <Loading label="Loading corrections" />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
      {q.data && !q.data.length && <Empty>No scores have been corrected after sign-off.</Empty>}
      {q.data && q.data.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[14px]">
            <thead>
              <tr className="border-b border-rule">
                <th className="label py-2 pr-4 font-semibold">When</th>
                <th className="label py-2 pr-4 font-semibold">Match</th>
                <th className="label py-2 pr-4 font-semibold">Player</th>
                <th className="label py-2 pr-4 text-right font-semibold">Hole</th>
                <th className="label py-2 pr-4 text-right font-semibold">Change</th>
                <th className="label py-2 font-semibold">Reason</th>
              </tr>
            </thead>
            <tbody>
              {q.data.map((c) => (
                <tr key={c.id} className="border-b border-rule/60">
                  <td className="num py-2.5 pr-4 text-dim">{fmtDateTime(c.at)}</td>
                  <td className="py-2.5 pr-4">
                    <Link href={`/match/${c.matchId}`} className="underline-offset-4 hover:underline">
                      {c.year} {c.week} · {c.match}
                    </Link>
                  </td>
                  <td className="name py-2.5 pr-4">{c.player}</td>
                  <td className="num py-2.5 pr-4 text-right">{c.hole}</td>
                  <td className="num py-2.5 pr-4 text-right">
                    {c.kind === "strokes" && <span className="label mr-1.5 text-dim">strokes</span>}
                    <span className="text-dim line-through">{c.oldGross ?? "–"}</span> <span className="text-gold">{c.newGross ?? "–"}</span>
                  </td>
                  <td className="py-2.5 text-dim">{c.reason || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
