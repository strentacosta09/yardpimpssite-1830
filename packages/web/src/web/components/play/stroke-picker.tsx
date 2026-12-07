import { Minus, Plus, Wand2 } from "lucide-react";
import { useState } from "react";
import type { MatchView } from "../../lib/types";
import { cn } from "../../lib/utils";
import type { PlayActions } from "../../queries/matches";
import { FormError, SectionHead, Spin } from "../kit";

type Actions = PlayActions;

/** Spread strokes over the hardest holes first (hole handicap 1 = hardest), wrapping when over 9. */
function suggest(m: MatchView, total: number) {
  const order = [...m.holes].sort((a, b) => a.hcp - b.hcp).map((h) => h.number);
  const picks = Array(9).fill(0) as number[];
  for (let i = 0; i < total; i++) picks[order[i % order.length] - 1]++;
  return picks;
}

/** The receiving team chooses which holes its strokes fall on. */
export function StrokePicker({ m, a, who, onDone }: { m: MatchView; a: Actions; /** commissioner picking for a team */ who?: string; onDone?: () => void }) {
  const total = m.strokes ?? 0;
  const maxPer = Math.max(1, Math.ceil(total / 9));
  const minPer = total > 9 ? 1 : 0;
  const [picks, setPicks] = useState<number[]>(() => (m.strokeHoles.some((x) => x > 0) ? [...m.strokeHoles] : suggest(m, total)));
  const used = picks.reduce((x, y) => x + y, 0);
  const left = total - used;
  const bump = (i: number, d: number) =>
    setPicks((p) => {
      const n = [...p];
      n[i] = Math.min(maxPer, Math.max(minPer, n[i] + d));
      return n;
    });

  return (
    <div>
      <SectionHead
        label={who ? "Stroke holes" : "Before you tee off"}
        title={who ? `${who} get ${total} stroke${total === 1 ? "" : "s"}` : `Pick your ${total} stroke hole${total === 1 ? "" : "s"}`}
      />
      <p className="mb-6 text-[15px] text-dim">
        {who ? "They get" : "You get"} {total} stroke{total === 1 ? "" : "s"} off the team score.{" "}
        {maxPer === 1 ? "One per hole at most" : `Up to ${maxPer} a hole`}
        {minPer ? ", and every hole gets at least one." : "."} {who ? "You can change them any time before sign-off." : "They lock once scores go in."}
      </p>
      <div className="mb-6 flex items-center justify-between border-y border-rule py-4">
        <div>
          <span className={cn("num text-[44px] font-bold leading-none", left === 0 ? "text-live" : "text-ink")}>{left}</span>
          <span className="label ml-3">{left === 0 ? "All placed" : `left to place`}</span>
        </div>
        <button type="button" className="btn btn-sm" onClick={() => setPicks(suggest(m, total))}>
          <Wand2 className="size-3.5" /> Hardest holes
        </button>
      </div>
      <div className="grid grid-cols-1 gap-px bg-rule sm:grid-cols-3">
        {m.holes.map((h, i) => (
          <div key={h.number} className="flex items-center justify-between bg-bg px-3 py-3">
            <div>
              <div className="num text-[22px] font-bold leading-none">Hole {h.number}</div>
              <div className="label mt-1.5">
                Par {h.par} · hcp {h.hcp}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={`Fewer strokes on ${h.number}`}
                className="btn size-12 p-0"
                disabled={picks[i] <= minPer}
                onClick={() => bump(i, -1)}
              >
                <Minus className="size-4" />
              </button>
              <span className="num w-8 text-center text-[24px] font-bold">{picks[i]}</span>
              <button
                type="button"
                aria-label={`More strokes on ${h.number}`}
                className="btn size-12 p-0"
                disabled={picks[i] >= maxPer || left <= 0}
                onClick={() => bump(i, 1)}
              >
                <Plus className="size-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-6 flex items-center gap-3">
        <button
          type="button"
          className="btn btn-solid min-h-[56px] flex-1 sm:flex-none sm:px-10"
          disabled={left !== 0 || a.strokes.isPending}
          onClick={() => a.strokes.mutate({ id: m.id, picks: picks.map((n, i) => ({ hole: i + 1, strokes: n })) }, { onSuccess: () => onDone?.() })}
        >
          Lock in strokes <Spin on={a.strokes.isPending} />
        </button>
      </div>
      <div className="mt-3">
        <FormError error={a.strokes.error} />
      </div>
    </div>
  );
}
