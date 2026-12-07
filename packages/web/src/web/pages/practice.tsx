import { ArrowRight, Dumbbell, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, Redirect } from "wouter";
import { Empty, ErrorBox, FormError, Loading, Page, PageHead, Reveal, SectionHead, Spin } from "../components/kit";
import { CardEntry } from "../components/play/card-entry";
import { ReviewSign } from "../components/play/review-sign";
import { StrokePicker } from "../components/play/stroke-picker";
import { Scorecard, Tally } from "../components/scorecard";
import { fmtHcp } from "../lib/format";
import type { MatchView } from "../lib/types";
import { cn } from "../lib/utils";
import { useMe } from "../queries/auth";
import { usePractice, usePracticeActions } from "../queries/practice";

type Actions = ReturnType<typeof usePracticeActions>;

const SCENARIOS = [
  { id: "us", title: "We get strokes", sub: "You pick which holes your team takes its strokes on." },
  { id: "them", title: "They get strokes", sub: "The practice opponents take strokes on the hardest holes." },
  { id: "even", title: "Even match", sub: "No strokes either way. Straight to the card." },
] as const;

const STEPS = ["Start", "Strokes", "Card", "Settle", "Sign"] as const;

export default function PracticePage() {
  const me = useMe();
  const kind = me.data?.kind;
  const q = usePractice(kind === "player");
  const a = usePracticeActions();

  if (me.isLoading) {
    return (
      <Page>
        <Loading />
      </Page>
    );
  }
  if (!kind || kind === "public") return <Redirect to="/login?next=/practice" />;
  if (kind === "admin") {
    return (
      <Page>
        <PageHead kicker="Practice" title="Practice a card" />
        <Reveal>
          <Empty>Practice rounds belong to players. Sign in as a player to practise keeping and signing a card.</Empty>
        </Reveal>
      </Page>
    );
  }
  const myId = me.data?.kind === "player" ? me.data.playerId : 0;
  const m = q.data?.round ?? null;

  return (
    <Page>
      {q.isLoading && <Loading label="Loading practice" />}
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
      {q.data && (
        <>
          {m ? <Head m={m} a={a} /> : <PageHead kicker="Practice" title="Practice a card" />}
          <Reveal i={1}>
            <Banner m={m} />
          </Reveal>
          <Reveal i={2}>{m ? <Stage m={m} a={a} myId={myId} botPin={q.data.botPin} /> : <Start a={a} />}</Reveal>
        </>
      )}
    </Page>
  );
}

function stepOf(m: MatchView | null) {
  if (!m) return 0;
  if (m.status === "signed") return 5;
  if (!m.strokesPicked) return 1;
  if (!m.live?.bothComplete) return 2;
  return m.live.differences.length ? 3 : 4;
}

function Banner({ m }: { m: MatchView | null }) {
  const at = stepOf(m);
  return (
    <div className="mb-8 border border-dashed border-white/40 px-5 py-4">
      <div className="label flex items-center gap-2 text-ink">
        <Dumbbell className="size-4" /> Practice — nothing counts
      </div>
      <p className="mt-1.5 text-[14px] text-dim">
        Nothing here touches standings, handicaps, side bets or history. The other card has two mistakes on it — find them, settle them, sign.
      </p>
      <ol className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
        {STEPS.map((s, i) => (
          <li key={s} className={cn("label", i < at ? "text-faint line-through" : i === at ? "text-ink" : "text-faint")}>
            {i + 1}. {s}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Head({ m, a }: { m: MatchView; a: Actions }) {
  return (
    <PageHead
      kicker={["Practice round", m.nine ? `${m.nine.name} nine` : null].filter(Boolean).join(" · ")}
      title={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{m.home.label}</span>
          <span className="text-faint">v</span>
          <span>{m.away.label}</span>
        </span>
      }
      sub={
        <>
          Team hcp {fmtHcp(m.home.teamHcp)} v {fmtHcp(m.away.teamHcp)}
          {m.strokes ? ` · ${m.receivingTeamId === m.home.id ? "You" : m.away.label} get ${m.strokes}` : " · Even match, no strokes"}
        </>
      }
      right={m.status === "signed" ? undefined : <StartOver a={a} />}
    />
  );
}

function StartOver({ a }: { a: Actions }) {
  const [ask, setAsk] = useState(false);
  if (!ask) {
    return (
      <button type="button" className="btn btn-sm" onClick={() => setAsk(true)}>
        <RotateCcw className="size-3.5" /> Start over
      </button>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="label">Throw this card away?</span>
      <button
        type="button"
        className="btn btn-sm btn-solid"
        disabled={a.reset.isPending}
        onClick={() => a.reset.mutate({ id: 0 }, { onSuccess: () => setAsk(false) })}
      >
        <Spin on={a.reset.isPending} /> Yes, start over
      </button>
      <button type="button" className="btn btn-sm" onClick={() => setAsk(false)}>
        Keep going
      </button>
    </span>
  );
}

function Start({ a }: { a: Actions }) {
  const pending = a.start.isPending ? a.start.variables?.scenario : null;
  return (
    <div className="border border-rule p-6">
      <SectionHead label="Start" title="Pick a situation to practise" />
      <p className="mb-5 max-w-xl text-[15px] text-dim">
        You keep your team's card hole by hole, just like match night. The other team's card fills in by itself as you go — with two deliberate mismatches.
      </p>
      <FormError error={a.start.error} />
      <div className="grid gap-3 sm:grid-cols-3">
        {SCENARIOS.map((s) => (
          <button
            key={s.id}
            type="button"
            disabled={a.start.isPending}
            onClick={() => a.start.mutate({ scenario: s.id })}
            className="group flex min-h-[120px] flex-col items-start justify-between gap-3 border border-rule px-5 py-4 text-left transition-colors hover:bg-white/[0.05] disabled:opacity-60"
          >
            <span>
              <span className="name block text-[19px]">{s.title}</span>
              <span className="mt-1 block text-[14px] text-dim">{s.sub}</span>
            </span>
            <span className="label flex items-center gap-2 text-ink">
              <Spin on={pending === s.id} /> Tee off <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Stage({ m, a, myId, botPin }: { m: MatchView; a: Actions; myId: number; botPin: string }) {
  const [view, setView] = useState<"card" | "review">(m.live?.bothComplete ? "review" : "card");
  const [fixHole, setFixHole] = useState<number | undefined>(undefined);
  const [cardKey, setCardKey] = useState(0);
  const wasComplete = useRef(!!m.live?.bothComplete);
  const complete = !!m.live?.bothComplete;

  // Move to review the moment both cards are finished.
  useEffect(() => {
    if (complete && !wasComplete.current) {
      setView("review");
    }
    wasComplete.current = complete;
  }, [complete]);

  if (m.status === "signed") return <Done m={m} a={a} />;
  if (!m.live) return <Empty>This practice round can't be scored. Start over to try again.</Empty>;

  if (!m.strokesPicked) return <StrokePicker m={m} a={a.play} />;

  if (view === "review") {
    const v = a.theyFix.variables;
    return (
      <>
        <FormError error={a.theyFix.error} />
        <ReviewSign
          m={m}
          a={a.play}
          onFix={(h) => {
            setFixHole(h);
            setCardKey((k) => k + 1);
            setView("card");
          }}
          practice={{
            pinHint: { away: botPin },
            signers: { home: [myId], away: m.away.players.flatMap((p) => (p.playerId === null ? [] : [p.playerId])) },
            theyFix: (participant, hole) => a.theyFix.mutate({ participant, hole }),
            fixing: a.theyFix.isPending && v ? `${v.participant}#${v.hole}` : null,
          }}
        />
      </>
    );
  }
  return <CardEntry key={cardKey} m={m} a={a.play} startHole={fixHole} noReset onReview={() => setView("review")} />;
}

function Done({ m, a }: { m: MatchView; a: Actions }) {
  const r = m.official?.result;
  const won = r ? (r.pointsHome > r.pointsAway ? "You'd have won it" : r.pointsHome < r.pointsAway ? "You'd have lost it" : "A tie") : null;
  return (
    <div>
      <div className="mb-8 border border-rule p-6">
        <SectionHead label="Signed" title="Card settled and signed." />
        <p className="mb-5 max-w-xl text-[15px] text-dim">
          That's the whole routine. {won && r ? `${won}, ${r.pointsHome}–${r.pointsAway}. ` : ""}None of it counted — run it again any time.
        </p>
        <FormError error={a.reset.error} />
        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn btn-solid min-h-[52px] px-6" disabled={a.reset.isPending} onClick={() => a.reset.mutate({ id: 0 })}>
            <Spin on={a.reset.isPending} /> <RotateCcw className="size-4" /> Play another
          </button>
          <Link href="/" className="btn min-h-[52px] px-6">
            Back home
          </Link>
        </div>
      </div>
      {m.official && (
        <>
          <SectionHead label="Practice card" title="How it finished" />
          <Scorecard m={m} grid={m.official.grid} points={m.official.result.holes} />
          <Tally m={m} r={m.official.result} />
        </>
      )}
    </div>
  );
}
