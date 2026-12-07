import { ArrowRight, Dumbbell, Flag } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, Redirect } from "wouter";
import { Empty, ErrorBox, FormError, Loading, Page, PageHead, Reveal, SectionHead, Spin } from "../components/kit";
import { CardEntry } from "../components/play/card-entry";
import { ReviewSign } from "../components/play/review-sign";
import { ResetMatch } from "../components/play/reset-match";
import { StrokePicker } from "../components/play/stroke-picker";
import { StrokesPreview } from "../components/strokes-preview";
import { fmtDate, fmtHcp } from "../lib/format";
import type { MatchView } from "../lib/types";
import { useMe } from "../queries/auth";
import { useMatch, useMatchActions, useMyMatch } from "../queries/matches";

export default function PlayPage() {
  const me = useMe();
  const kind = me.data?.kind;
  const mine = useMyMatch(kind === "player");

  if (me.isLoading) {
    return (
      <Page>
        <Loading />
      </Page>
    );
  }
  if (!kind || kind === "public") return <Redirect to="/login?next=/play" />;

  if (kind === "admin") {
    return (
      <Page>
        <PageHead kicker="Match night" title="Score a match" />
        <Reveal>
          <Empty>
            The commissioner doesn't keep a card of their own. To score or override a match, open it from the{" "}
            <Link href="/admin?tab=signoff" className="underline underline-offset-4">
              admin Sign-off tab
            </Link>{" "}
            (or any match on the{" "}
            <Link href="/schedule" className="underline underline-offset-4">
              schedule
            </Link>
            ) and use the Commissioner panel at the bottom: start the match, pick stroke holes, enter either team's card, settle differences, sign off, or
            correct a score.
          </Empty>
        </Reveal>
      </Page>
    );
  }

  return (
    <Page>
      {mine.isLoading && <Loading label="Finding your match" />}
      {mine.error && <ErrorBox error={mine.error} retry={() => mine.refetch()} />}
      {mine.data && mine.data.matchId === null && (
        <>
          <PageHead kicker="Match night" title="Nothing to score" />
          <Reveal>
            <Empty>{mine.data.reason}</Empty>
          </Reveal>
          <Reveal i={1} className="mt-6">
            <Link href="/practice" className="btn btn-solid min-h-[52px] px-6">
              <Dumbbell className="size-4" /> Practice a card <ArrowRight className="size-4" />
            </Link>
          </Reveal>
        </>
      )}
      {mine.data?.matchId != null && <Play id={mine.data.matchId} />}
    </Page>
  );
}

function Play({ id }: { id: number }) {
  const q = useMatch(id);
  const a = useMatchActions(id);
  const m = q.data;
  if (q.isLoading) return <Loading label="Loading match" />;
  if (q.error) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!m) return null;

  return (
    <>
      <Head m={m} />
      <Reveal i={1}>
        <Stage m={m} a={a} />
      </Reveal>
    </>
  );
}

function Head({ m }: { m: MatchView }) {
  const mySide = m.viewerTeamId === m.away.id ? "away" : "home";
  const other = mySide === "home" ? "away" : "home";
  return (
    <PageHead
      kicker={[m.season.year, m.week.label, fmtDate(m.week.date), m.nine ? `${m.nine.name} nine` : null].filter(Boolean).join(" · ")}
      title={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{m[mySide].label}</span>
          <span className="text-faint">v</span>
          <span>{m[other].label}</span>
        </span>
      }
      sub={
        m.home.teamHcp !== null && m.away.teamHcp !== null ? (
          <>
            Team hcp {fmtHcp(m[mySide].teamHcp)} v {fmtHcp(m[other].teamHcp)}
            {m.strokes ? ` · ${m.receivingTeamId === m.home.id ? m.home.label : m.away.label} get ${m.strokes}` : " · Even match, no strokes"}
          </>
        ) : (
          `${m[mySide].players.map((p) => p.name).join(" & ")} v ${m[other].players.map((p) => p.name).join(" & ")}`
        )
      }
      right={
        <Link href={`/match/${m.id}`} className="btn btn-sm">
          Match page
        </Link>
      }
    />
  );
}

function Stage({ m, a }: { m: MatchView; a: ReturnType<typeof useMatchActions> }) {
  const [view, setView] = useState<"card" | "review">(m.live?.bothComplete ? "review" : "card");
  const [fixHole, setFixHole] = useState<number | undefined>(undefined);
  const [cardKey, setCardKey] = useState(0);
  const wasComplete = useRef(!!m.live?.bothComplete);
  const complete = !!m.live?.bothComplete;

  // Move to review the moment the second card is finished.
  useEffect(() => {
    if (complete && !wasComplete.current) {
      setView("review");
    }
    wasComplete.current = complete;
  }, [complete]);

  if (m.status === "signed") {
    return (
      <div className="border border-rule p-6">
        <SectionHead label="Signed" title="Card's in. Good night." />
        <p className="mb-5 text-[15px] text-dim">Both teams signed. The result is official and on the standings.</p>
        <Link href={`/match/${m.id}`} className="btn btn-solid">
          See the result <ArrowRight className="size-4" />
        </Link>
      </div>
    );
  }

  if (m.status === "scheduled") {
    return (
      <div className="border border-rule p-6">
        <SectionHead label="Not started" title="Ready to tee off?" />
        <StrokesPreview m={m} className="mb-5" />
        <p className="mb-5 max-w-xl text-[15px] text-dim">
          Starting locks tonight's handicaps and strokes. Either team can start it — both of you keep a card on your own phone.
        </p>
        <FormError error={a.start.error} />
        <button type="button" className="btn btn-solid min-h-[56px] px-8" disabled={a.start.isPending} onClick={() => a.start.mutate({ id: m.id })}>
          <Spin on={a.start.isPending} /> <Flag className="size-4" /> Start the match
        </button>
      </div>
    );
  }

  if (!m.live) return <Empty>This match can't be scored from here.</Empty>;

  if (!m.strokesPicked) {
    if (m.viewerTeamId === m.receivingTeamId)
      return (
        <div>
          <StrokePicker m={m} a={a} />
          <ResetMatch m={m} a={a} className="mt-8" />
        </div>
      );
    const rec = m.receivingTeamId === m.home.id ? m.home : m.away;
    return (
      <div className="border border-rule p-6">
        <SectionHead label="Hang on" title={`Waiting for ${rec.label} to pick stroke holes`} />
        <p className="text-[15px] text-dim">
          They get {m.strokes} stroke{m.strokes === 1 ? "" : "s"}. Scoring opens as soon as they pick — this page updates on its own.
        </p>
        <ResetMatch m={m} a={a} className="mt-6" />
      </div>
    );
  }

  if (view === "review") {
    return (
      <ReviewSign
        m={m}
        a={a}
        onFix={(h) => {
          setFixHole(h);
          setCardKey((k) => k + 1);
          setView("card");
        }}
      />
    );
  }
  return <CardEntry key={cardKey} m={m} a={a} startHole={fixHole} onReview={() => setView("review")} />;
}
