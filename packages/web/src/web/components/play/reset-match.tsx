import { RotateCcw } from "lucide-react";
import { useState } from "react";
import type { MatchView } from "../../lib/types";
import { cn } from "../../lib/utils";
import type { PlayActions } from "../../queries/matches";
import { FormError, Spin } from "../kit";

/** "Wrong strokes?" — send a started match with empty cards back to Not started. */
export function ResetMatch({ m, a, className }: { m: MatchView; a: PlayActions; className?: string }) {
  const [open, setOpen] = useState(false);
  const r = a.reset;
  return (
    <div className={cn("border-t border-rule pt-4", className)}>
      {!open ? (
        <button type="button" className="label inline-flex items-center gap-2 text-left text-dim hover:text-ink" onClick={() => setOpen(true)}>
          <RotateCcw className="size-3.5" /> Wrong strokes or handicaps? Reset the match
        </button>
      ) : (
        <div>
          <p className="mb-3 max-w-xl text-[14px] text-dim">
            This puts the match back to <span className="text-ink">Not started</span> for both teams. When you start again, handicaps and strokes are locked
            fresh
            {m.strokes ? " and the team getting strokes picks the holes again" : ""}. Only works before anyone enters a score.
          </p>
          <FormError error={r.error} />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-sm border-red text-red" disabled={r.isPending} onClick={() => r.mutate({ id: m.id })}>
              <Spin on={r.isPending} /> <RotateCcw className="size-3.5" /> Yes, reset to not started
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={r.isPending}
              onClick={() => {
                setOpen(false);
                r.reset();
              }}
            >
              Keep going
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
