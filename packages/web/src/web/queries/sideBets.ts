import { useQuery } from "@tanstack/react-query";
import { orpc } from "../lib/api";

export function useSideBets(seasonId: number | null) {
  return useQuery(orpc.sideBets.get.queryOptions({ input: { seasonId }, refetchInterval: 20_000 }));
}
