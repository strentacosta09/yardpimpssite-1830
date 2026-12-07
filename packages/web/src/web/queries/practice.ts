import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { orpc } from "../lib/api";
import type { PlayActions } from "./matches";

/** The signed-in player's practice round (null round = none going). */
export function usePractice(enabled: boolean) {
  return useQuery(orpc.practice.get.queryOptions({ enabled }));
}

export function usePracticeActions() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: orpc.practice.get.key() });
  const start = useMutation(orpc.practice.start.mutationOptions({ onSuccess: refresh }));
  const reset = useMutation(orpc.practice.reset.mutationOptions({ onSuccess: refresh }));
  const strokes = useMutation(orpc.practice.strokes.mutationOptions({ onSuccess: refresh }));
  const score = useMutation(orpc.practice.score.mutationOptions({ onSuccess: refresh }));
  const sign = useMutation(orpc.practice.sign.mutationOptions({ onSuccess: refresh }));
  const theyFix = useMutation(orpc.practice.theyFix.mutationOptions({ onSuccess: refresh }));
  const play: PlayActions = { reset, strokes, score, sign };
  return { start, reset, strokes, score, sign, theyFix, play };
}
