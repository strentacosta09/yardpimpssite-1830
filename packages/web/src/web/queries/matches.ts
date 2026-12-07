import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { orpc } from "../lib/api";
import { isLiveStatus } from "../lib/format";

/** Match view; polls every 5s while the match is live. */
export function useMatch(id: number) {
  return useQuery(
    orpc.matches.get.queryOptions({
      input: { id },
      refetchInterval: (q) => (q.state.data && isLiveStatus(q.state.data.status) ? 5_000 : false),
    }),
  );
}

export function useMyMatch(enabled: boolean) {
  return useQuery(orpc.matches.mine.queryOptions({ enabled }));
}

export function useMatchActions(id: number) {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: orpc.matches.get.queryKey({ input: { id } }) });
    qc.invalidateQueries({ queryKey: orpc.league.key() });
    qc.invalidateQueries({ queryKey: orpc.admin.match.key() });
  };
  const start = useMutation(orpc.matches.start.mutationOptions({ onSuccess: refresh }));
  const strokes = useMutation(orpc.matches.strokes.mutationOptions({ onSuccess: refresh }));
  const reset = useMutation(orpc.matches.reset.mutationOptions({ onSuccess: refresh }));
  const score = useMutation(orpc.matches.score.mutationOptions({ onSuccess: refresh }));
  const sign = useMutation(orpc.matches.sign.mutationOptions({ onSuccess: refresh }));
  const resolve = useMutation(orpc.admin.match.resolve.mutationOptions({ onSuccess: refresh }));
  const adminSign = useMutation(orpc.admin.match.sign.mutationOptions({ onSuccess: refresh }));
  const correct = useMutation(orpc.admin.match.correct.mutationOptions({ onSuccess: refresh }));
  const correctCard = useMutation(orpc.admin.match.correctCard.mutationOptions({ onSuccess: refresh }));
  const setScores = useMutation(orpc.admin.match.setScores.mutationOptions({ onSuccess: refresh }));
  return { start, reset, strokes, score, sign, resolve, adminSign, correct, correctCard, setScores, refresh };
}

/** A mutation as the play screens use it — satisfied by both the real match actions and the practice round's. */
type Mut<I> = {
  mutate: (input: I, opts?: { onSuccess?: () => void }) => void;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  variables?: I;
  reset: () => void;
};

/** What CardEntry, StrokePicker, ReviewSign and ResetMatch need to drive a card. */
export interface PlayActions {
  reset: Mut<{ id: number }>;
  strokes: Mut<{ id: number; picks: { hole: number; strokes: number }[] }>;
  score: Mut<{ id: number; cardTeamId: number; entries: { participant: string; hole: number; gross: number | null }[] }>;
  sign: Mut<{ id: number; teamId: number; playerId: number; pin: string }>;
}
