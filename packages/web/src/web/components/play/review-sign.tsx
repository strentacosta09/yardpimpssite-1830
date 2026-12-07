import { ArrowLeft, Check, Handshake, PenLine, ShieldCheck } from "lucide-react";
import { useState } from "react";
import type { MatchView } from "../../lib/types";
import { cn } from "../../lib/utils";
import type { PlayActions } from "../../queries/matches";
import { Scorecard, Tally } from "../scorecard";
import { Field, FormError, SectionHead, Spin } from "../kit";

type Actions = PlayActions;
type Side = "home" | "away";

/** Practice round extras: the opponents can fix their own card, and who may sign for each side. */
export interface PracticeSign {
  /** PIN to show under a team's sign box (the bots' 0000) */
  pinHint: Partial<Record<Side, string>>;
  /** player ids allowed to sign per side */
  signers: Partial<Record<Side, number[]>>;
  theyFix: (participant: string, hole: number) => void;
  /** cell currently being fixed by them ("p12#4"), if any */
  fixing: string | null;
}

/** After both cards are in: settle differences, show the tally, and collect a PIN from each team. */
export function ReviewSign({ m, a, onFix, practice }: { m: MatchView; a: Actions; onFix: (hole: number) => void; practice?: PracticeSign }) {
  const live = m.live!;
  const signedTeams = new Set(m.signoffs.map((s) => s.teamId));
  const mySide: Side = m.viewerTeamId === m.away.id ? "away" : "home";
  const grid = (mySide === "home" ? live.homeCard : live.awayCard) ?? {};
  const diffs = new Set(live.differences.map((d) => `${d.participant}#${d.hole}`));

  return (
    <div>
      <button type="button" className="btn btn-sm mb-6" onClick={() => onFix(1)}>
        <ArrowLeft className="size-3.5" /> Back to the card
      </button>

      {!live.bothComplete && (
        <div className="mb-8 border border-rule p-4 text-[15px] text-dim">
          Waiting on the other card: {m[mySide === "home" ? "away" : "home"].label} have {mySide === "home" ? live.awayFilled : live.homeFilled} of{" "}
          {live.expected} scores in. This page updates on its own.
        </div>
      )}

      {live.bothComplete && live.differences.length > 0 && (
        <div className="mb-10">
          <SectionHead label="Cards don't match" title={`${live.differences.length} difference${live.differences.length === 1 ? "" : "s"} to settle`} />
          <p className="mb-4 text-[15px] text-dim">
            {practice
              ? "Agree on the right score, then whichever card is wrong fixes it. If yours is wrong, tap Fix and change it. If theirs is wrong, tap They fix theirs — on a real night you'd ask them to change it on their phone."
              : "Agree on the right score, then whichever card is wrong fixes it — tap Fix to change yours, or ask them to change theirs."}{" "}
            Red scores stay red until the two cards match. Both cards have to match before anyone can sign.
          </p>
          <div>
            {live.differences.map((d) => {
              const mine = mySide === "home" ? d.home : d.away;
              const theirs = mySide === "home" ? d.away : d.home;
              return (
                <div key={`${d.participant}#${d.hole}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule py-3">
                  <span className="num w-16 text-[17px] font-bold">Hole {d.hole}</span>
                  <span className="name min-w-24 flex-1 text-[20px]">{d.name}</span>
                  <span className="label flex items-center gap-1.5 text-ink">
                    Your card <span className="num border border-red bg-red/25 px-2 py-0.5 text-[17px] text-red">{mine ?? "—"}</span>
                  </span>
                  <span className="label flex items-center gap-1.5">
                    Their card <span className="num text-[17px] text-ink">{theirs ?? "—"}</span>
                  </span>
                  <button type="button" className="btn btn-sm min-h-11" onClick={() => onFix(d.hole)}>
                    <PenLine className="size-3.5" /> Fix
                  </button>
                  {practice && (
                    <button
                      type="button"
                      className="btn btn-sm min-h-11"
                      disabled={practice.fixing !== null}
                      onClick={() => practice.theyFix(d.participant, d.hole)}
                    >
                      <Spin on={practice.fixing === `${d.participant}#${d.hole}`} /> <Handshake className="size-3.5" /> They fix theirs
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="mb-10">
        <SectionHead label={live.ready ? "Cards agree" : "Your card so far"} title={live.ready ? "Final tally" : undefined} />
        <Scorecard m={m} grid={grid} points={live.provisional.holes} diffs={diffs} />
        {live.result && <Tally m={m} r={live.result} />}
      </div>

      {live.ready && (
        <div>
          <SectionHead label="Sign the card" title="One player from each team" />
          <p className="mb-5 text-[15px] text-dim">
            {practice
              ? "Signing says the card is right. Your side signs with your real PIN — same lockout as match night. The practice opponents sign with 0000. Nothing here counts."
              : "Signing says the card is right. Once both teams sign, the result is final and goes public. Only the commissioner can change it after that."}
          </p>
          <div className="grid gap-6 md:grid-cols-2">
            {(["home", "away"] as const).map((side) =>
              signedTeams.has(m[side].id) ? <SignedBox key={side} m={m} side={side} /> : <SignBox key={side} m={m} a={a} side={side} practice={practice} />,
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SignedBox({ m, side }: { m: MatchView; side: Side }) {
  const so = m.signoffs.find((s) => s.teamId === m[side].id);
  return (
    <div className="border border-rule p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className="label text-ink">{m[side].label}</span>
      </div>
      <div className="flex items-center gap-2 text-[15px]">
        {so?.byCommissioner ? <ShieldCheck className="size-4 text-gold" /> : <Check className="size-4 text-live" />}
        {so?.byCommissioner ? (
          "Signed by the commissioner"
        ) : (
          <>
            Signed by <span className="name text-[18px]">{so?.name}</span>
          </>
        )}
      </div>
    </div>
  );
}

function SignBox({ m, a, side, practice }: { m: MatchView; a: Actions; side: Side; practice?: PracticeSign }) {
  const team = m[side];
  const allowed = practice?.signers[side];
  const signers = team.players.filter((p) => !p.isSub && p.playerId !== null && (!allowed || allowed.includes(p.playerId)));
  const hint = practice?.pinHint[side];
  const [playerId, setPlayerId] = useState<number | null>(signers.length === 1 ? signers[0].playerId : null);
  const [pin, setPin] = useState("");
  const pending = a.sign.isPending && a.sign.variables?.teamId === team.id;
  const error = a.sign.isError && a.sign.variables?.teamId === team.id ? a.sign.error : null;

  return (
    <form
      className="border border-rule p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!playerId || !pin) return;
        a.sign.mutate({ id: m.id, teamId: team.id, playerId, pin }, { onSuccess: () => setPin("") });
      }}
    >
      <div className="mb-4 flex items-center gap-2">
        <span className="label text-ink">{team.label}</span>
      </div>
      {signers.length === 0 ? (
        <p className="text-[15px] text-dim">Both players are subs tonight, so the commissioner signs for this team.</p>
      ) : (
        <>
          <Field label="Who's signing">
            <div className="flex gap-2">
              {signers.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setPlayerId(p.playerId)}
                  className={cn(
                    "name min-h-11 flex-1 border px-3 text-[18px]",
                    playerId === p.playerId ? "border-white bg-white/10 text-ink" : "border-rule text-dim",
                  )}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </Field>
          <Field label="PIN" className="mt-4">
            <input
              className="num min-h-11 w-full text-[20px] tracking-[0.3em]"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={12}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              placeholder="••••"
            />
          </Field>
          {hint && (
            <p className="label mt-2 text-gold">
              Practice PIN: <span className="num text-[15px] text-ink">{hint}</span>
            </p>
          )}
          {error && (
            <div className="mt-3">
              <FormError error={error} />
            </div>
          )}
          <button type="submit" className="btn btn-solid mt-4 min-h-[52px] w-full" disabled={!playerId || !pin || pending}>
            <Spin on={pending} /> Sign for {team.label}
          </button>
        </>
      )}
    </form>
  );
}
