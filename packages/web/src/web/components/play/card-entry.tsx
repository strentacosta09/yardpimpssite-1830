import { ChevronLeft, ChevronRight, CloudOff, Minus, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MatchView } from "../../lib/types";
import { cn } from "../../lib/utils";
import type { PlayActions } from "../../queries/matches";
import { FormError } from "../kit";
import { ResetMatch } from "./reset-match";

type Actions = PlayActions;
type Grid = Record<string, (number | null)[]>;

/** Your team's card: one hole per screen, all four players, big steppers. Saves shortly after each tap. */
export function CardEntry({
  m,
  a,
  onReview,
  startHole,
  noReset,
}: {
  m: MatchView;
  a: Actions;
  onReview: () => void;
  startHole?: number;
  /** hide "Reset the match" (the practice round has its own Start over) */
  noReset?: boolean;
}) {
  const live = m.live!;
  const mySide: "home" | "away" = m.viewerTeamId === m.away.id ? "away" : "home";
  const otherSide: "home" | "away" = mySide === "home" ? "away" : "home";
  const card = mySide === "home" ? live.homeCard : live.awayCard;
  const server: Grid = useMemo(() => card ?? {}, [card]);
  const players = [
    ...m[mySide].players.map((p) => ({ ...p, side: mySide as "home" | "away" })),
    ...m[otherSide].players.map((p) => ({ ...p, side: otherSide as "home" | "away" })),
  ];

  const [hole, setHole] = useState(
    () =>
      startHole ??
      firstOpen(
        server,
        players.map((p) => p.key),
      ),
  );
  const [local, setLocal] = useState<Record<string, number | null>>({});
  const pending = useRef<Record<string, number | null>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { mutate } = a.score;
  const cardTeamId = m[mySide].id;

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const entries = Object.entries(pending.current).map(([k, gross]) => {
      const [participant, h] = k.split("#");
      return { participant, hole: Number(h), gross };
    });
    pending.current = {};
    if (entries.length) mutate({ id: m.id, cardTeamId, entries });
  }, [mutate, m.id, cardTeamId]);

  // Drop local overrides the server has caught up with.
  useEffect(() => {
    setLocal((cur) => {
      const next = { ...cur };
      let changed = false;
      for (const [k, v] of Object.entries(cur)) {
        const [p, h] = k.split("#");
        if ((server[p]?.[Number(h) - 1] ?? null) === v && !(k in pending.current)) {
          delete next[k];
          changed = true;
        }
      }
      return changed ? next : cur;
    });
  }, [server]);

  useEffect(() => {
    return () => {
      flush();
    };
  }, [flush]);

  const val = (key: string, h: number) => {
    const k = `${key}#${h}`;
    return k in local ? local[k] : (server[key]?.[h - 1] ?? null);
  };
  const set = (key: string, h: number, v: number | null) => {
    const k = `${key}#${h}`;
    setLocal((c) => ({ ...c, [k]: v }));
    pending.current[k] = v;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 600);
  };
  const retry = () => {
    for (const [k, v] of Object.entries(local)) pending.current[k] = v;
    flush();
  };
  const go = (h: number) => {
    flush();
    setHole(Math.min(9, Math.max(1, h)));
  };

  const info = m.holes.find((x) => x.number === hole);
  const par = info?.par ?? 4;
  const filled = (h: number) => players.every((p) => val(p.key, h) !== null);
  const allFilled = HOLES.every(filled);
  const myStrokesHere = m.receivingTeamId ? m.strokeHoles[hole - 1] : 0;
  const receivingSide = m.receivingTeamId === m.home.id ? "home" : m.receivingTeamId === m.away.id ? "away" : null;
  const otherFilled = mySide === "home" ? live.awayFilled : live.homeFilled;
  const otherCard: Grid = (mySide === "home" ? live.awayCard : live.homeCard) ?? {};

  /** Hole points from this card as it stands (all four scores needed). Provisional until both cards match and are signed. */
  const holePts = (h: number) => {
    const tot = (side: "home" | "away") => {
      const vs = m[side].players.map((p) => val(p.key, h));
      if (vs.some((v) => v === null)) return null;
      return vs.reduce<number>((acc, v) => acc + (v ?? 0), 0) - (receivingSide === side ? (m.strokeHoles[h - 1] ?? 0) : 0);
    };
    const us = tot(mySide);
    const them = tot(otherSide);
    if (us === null || them === null) return null;
    return { us: us < them ? 2 : us > them ? 0 : 1, them: us > them ? 2 : us < them ? 0 : 1, usNet: us, themNet: them };
  };
  const ptsByHole = HOLES.map(holePts);
  const scored = ptsByHole.filter((x) => x !== null);
  const usTotal = scored.reduce((acc, x) => acc + x.us, 0);
  const themTotal = scored.reduce((acc, x) => acc + x.them, 0);

  /** Once both cards are in, a score that disagrees with their card stays red until it matches. */
  const theirs = (key: string, h: number) => otherCard[key]?.[h - 1] ?? null;
  const differs = (key: string, h: number) => {
    if (!live.bothComplete) return false;
    const mine = val(key, h);
    const other = theirs(key, h);
    return mine !== null && other !== null && mine !== other;
  };
  const holeDiffers = (h: number) => players.some((p) => differs(p.key, h));
  const diffCount = HOLES.reduce((acc, h) => acc + players.filter((p) => differs(p.key, h)).length, 0);
  const here = ptsByHole[hole - 1];
  const untouched = live.homeFilled + live.awayFilled === 0 && HOLES.every((h) => players.every((p) => val(p.key, h) === null));

  const touch = useRef<number | null>(null);

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="label text-ink">Your card</span>
        </div>
        <div className="label flex items-center gap-2">
          their card {otherFilled}/{live.expected}
        </div>
      </div>

      <div className="mb-3 grid grid-cols-9 gap-1">
        {HOLES.map((h) => {
          const p = ptsByHole[h - 1];
          const bad = holeDiffers(h);
          return (
            <button
              key={h}
              type="button"
              onClick={() => go(h)}
              aria-label={`Hole ${h}${p ? `, you ${p.us} them ${p.them}` : ""}${bad ? ", doesn't match their card" : ""}`}
              className={cn(
                "flex h-14 flex-col items-center justify-center gap-0.5 border",
                h === hole ? "border-white bg-white text-bg" : filled(h) ? "border-white/40 text-ink" : "border-rule text-faint",
                bad && (h === hole ? "border-red bg-red text-ink" : "border-red text-red"),
              )}
            >
              <span className="num text-[15px] font-bold leading-none">{h}</span>
              <span className={cn("num text-[10px] leading-none", !p && "opacity-0")}>{p ? `${p.us}–${p.them}` : "·"}</span>
            </button>
          );
        })}
      </div>

      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-rule pt-3">
        <div className="flex items-baseline gap-2">
          <span className="label">Hole pts so far</span>
          <span className="num text-[22px] font-bold leading-none">{usTotal}</span>
          <span className="label">you</span>
          <span className="text-faint">–</span>
          <span className="num text-[22px] font-bold leading-none text-dim">{themTotal}</span>
          <span className="label">them</span>
        </div>
        <span className="label text-faint">{scored.length}/9 holes · from your card</span>
      </div>

      {diffCount > 0 && (
        <div className="mb-5 flex items-center gap-2 border border-red/60 px-3 py-2.5 text-[14px]">
          <span className="size-2 shrink-0 bg-red" />
          {diffCount} score{diffCount === 1 ? "" : "s"} on your card {diffCount === 1 ? "doesn't" : "don't"} match their card. Red holes need fixing.
        </div>
      )}

      <div
        className="select-none border-y border-rule"
        onTouchStart={(e) => {
          touch.current = e.touches[0].clientX;
        }}
        onTouchEnd={(e) => {
          if (touch.current === null) return;
          const dx = e.changedTouches[0].clientX - touch.current;
          touch.current = null;
          if (Math.abs(dx) > 60) go(hole + (dx < 0 ? 1 : -1));
        }}
      >
        <div className="flex items-end justify-between py-5">
          <div>
            <div className="label">Hole</div>
            <div className="num text-[72px] font-extrabold leading-[0.85]">{hole}</div>
            <div className={cn("label mt-2", here ? "text-ink" : "text-faint")}>
              {here ? (here.us === 2 ? "Your hole · +2" : here.us === 1 ? "Halved · +1 each" : "Their hole · +2 them") : "Points once all four are in"}
            </div>
          </div>
          <div className="text-right">
            <div className="num text-[28px] font-bold leading-none">Par {par}</div>
            <div className="label mt-2">
              Hcp {info?.hcp ?? "—"}
              {receivingSide && myStrokesHere > 0 && (
                <span className="ml-2 text-ink">
                  · {receivingSide === mySide ? "You get" : "They get"} {myStrokesHere}
                </span>
              )}
            </div>
          </div>
        </div>

        {players.map((p, i) => {
          const v = val(p.key, hole);
          const bad = differs(p.key, hole);
          return (
            <div key={p.key} className={cn("flex items-center justify-between gap-3 border-t border-rule py-3", i === 2 && "border-white/30")}>
              <div className="min-w-0">
                <div className="name truncate text-[21px] leading-tight">{p.name}</div>
                <div className="label mt-0.5 text-[9px]">{p.side === mySide ? "Your team" : "Opponent"}</div>
                {bad && (
                  <div className="label mt-1 text-red">
                    Your card {v} · their card {theirs(p.key, hole)}
                  </div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  aria-label={`${p.name} minus`}
                  className="btn size-14 p-0"
                  disabled={v !== null && v <= 1}
                  onClick={() => set(p.key, hole, v === null ? par : v - 1)}
                >
                  <Minus className="size-5" />
                </button>
                <button
                  type="button"
                  className={cn(
                    "num flex h-14 w-14 items-center justify-center text-center text-[34px] font-bold leading-none",
                    v === null && "text-faint",
                    bad && "bg-red/25 text-red outline outline-1 outline-red",
                  )}
                  onClick={() => v === null && set(p.key, hole, par)}
                  aria-label={v === null ? `Set ${p.name} to par` : undefined}
                >
                  {v ?? par}
                </button>
                <button
                  type="button"
                  aria-label={`${p.name} plus`}
                  className="btn size-14 p-0"
                  disabled={v !== null && v >= 15}
                  onClick={() => set(p.key, hole, v === null ? par : v + 1)}
                >
                  <Plus className="size-5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <p className="mt-3 text-[13px] text-faint">
        Grey number = not entered yet. Tap it to take par, or use − / +. Swipe for the next hole. Points under each hole come from your card — they're
        provisional until both cards match and both teams sign.
      </p>

      <div className="mt-5 flex items-center gap-2">
        <button type="button" className="btn min-h-[56px] px-5" disabled={hole === 1} onClick={() => go(hole - 1)}>
          <ChevronLeft className="size-4" />
        </button>
        {hole < 9 ? (
          <button type="button" className="btn btn-solid min-h-[56px] flex-1" onClick={() => go(hole + 1)}>
            Hole {hole + 1} <ChevronRight className="size-4" />
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-solid min-h-[56px] flex-1"
            disabled={!allFilled}
            onClick={() => {
              flush();
              onReview();
            }}
          >
            Review cards
          </button>
        )}
      </div>
      {a.score.isError && (
        <div className="mt-3 flex items-center gap-2">
          <CloudOff className="size-4 text-red" />
          <FormError error={a.score.error} />
          <button type="button" className="btn btn-sm ml-auto" onClick={retry}>
            Retry save
          </button>
        </div>
      )}
      {a.score.isPending && <div className="label mt-3 text-faint">Saving…</div>}
      {untouched && !noReset && <ResetMatch m={m} a={a} className="mt-8" />}
    </div>
  );
}

const HOLES = [1, 2, 3, 4, 5, 6, 7, 8, 9];

function firstOpen(g: Grid, keys: string[]) {
  for (let h = 1; h <= 9; h++) if (keys.some((k) => (g[k]?.[h - 1] ?? null) === null)) return h;
  return 9;
}
