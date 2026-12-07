import { Check } from "lucide-react";
import { money } from "../../lib/format";
import { useSetSkinsPaid, useSkinsPayments } from "../../queries/admin-skins";
import { Empty, ErrorBox, FormError, Loading, SectionHead, Spin } from "../kit";
import { Note } from "./shared";

export function SideBetsTab({ seasonId }: { seasonId: number }) {
  const query = useSkinsPayments(seasonId);
  const update = useSetSkinsPaid(seasonId);
  if (query.isLoading) return <Loading label="Loading side bet payments" />;
  if (query.error) return <ErrorBox error={query.error} retry={() => query.refetch()} />;
  const d = query.data;
  if (!d) return null;
  if (!d.enabled) return <Empty>Season-long side bet payment tracking is available for prepaid seasons (2026 onward).</Empty>;
  if (!d.roster.length) return <Empty>Add players to the season roster to start tracking payments.</Empty>;
  const count = d.roster.filter((p) => p.paidAt).length;
  return (
    <div className="max-w-[760px]">
      <SectionHead
        label={`${d.year} · Preseason`}
        title="Side Bets"
        right={
          <span className="num shrink-0 font-semibold" aria-live="polite">
            {count} of {d.roster.length} paid
          </span>
        }
      />
      <Note className="mb-5">
        <b className="text-ink">{money(d.perPlayer)} per player for Skins and Low Team.</b> Mark players paid once they've covered the full buy-in. This checklist doesn't change the pots or who can win.
      </Note>
      {update.error && <FormError error={update.error} />}
      <div className="border-t border-rule">
        {d.roster.map((p) => {
          const busy = update.isPending && update.variables?.playerId === p.playerId;
          return (
            <div className="flex min-h-[60px] items-center justify-between gap-3 border-b border-rule py-2" key={p.playerId}>
              <div>
                <div className="name text-[19px]">{p.name}</div>
                <div className="label mt-0.5 text-[10px]">{p.paidAt ? `Paid · logged ${fmtDateTimeForPayment(p.paidAt)}` : "Not recorded"}</div>
              </div>
              <button
                type="button"
                className="btn btn-sm shrink-0"
                disabled={update.isPending}
                aria-label={`${p.paidAt ? "Clear payment for" : "Mark paid for"} ${p.name}`}
                onClick={() => update.mutate({ seasonId, playerId: p.playerId, paid: !p.paidAt })}
              >
                <Spin on={busy} />
                {p.paidAt && !busy && <Check className="size-3.5" />}
                {p.paidAt ? "Clear paid" : "Mark paid"}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function fmtDateTimeForPayment(d: Date) {
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
