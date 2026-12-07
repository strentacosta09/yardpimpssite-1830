import { useQuery } from "@tanstack/react-query";
import { orpc } from "../lib/api";

export function useChampions() {
  return useQuery(orpc.history.champions.queryOptions({ staleTime: 60_000 }));
}
export function useHistorySeason(seasonId: number | null) {
  return useQuery(orpc.history.season.queryOptions({ input: { seasonId: seasonId ?? 0 }, enabled: !!seasonId }));
}
export function useHistoryPlayers() {
  return useQuery(orpc.history.players.queryOptions({ staleTime: 60_000 }));
}
export function useHistoryPlayer(id: number) {
  return useQuery(orpc.history.player.queryOptions({ input: { id } }));
}
