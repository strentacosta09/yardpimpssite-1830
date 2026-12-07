import { useQuery } from "@tanstack/react-query";
import { orpc } from "../lib/api";

type Sid = number | null | undefined;
const input = (seasonId: Sid) => ({ seasonId: seasonId ?? null });

export function useSeasons() {
  return useQuery(orpc.league.seasons.queryOptions({ staleTime: 60_000 }));
}
export function useOverview(seasonId?: Sid, live = false) {
  return useQuery(
    orpc.league.overview.queryOptions({ input: input(seasonId), refetchInterval: (q) => (live ? 15_000 : q.state.data?.pots.projection ? 30_000 : false) }),
  );
}
export function useSchedule(seasonId: Sid) {
  return useQuery(orpc.league.schedule.queryOptions({ input: input(seasonId) }));
}
export function useStandings(seasonId: Sid) {
  return useQuery(orpc.league.standings.queryOptions({ input: input(seasonId) }));
}
export function useHandicaps(seasonId: Sid) {
  return useQuery(orpc.league.handicaps.queryOptions({ input: input(seasonId) }));
}
export function useTeams(seasonId: Sid) {
  return useQuery(orpc.league.teams.queryOptions({ input: input(seasonId) }));
}
export function useTeam(teamId: number) {
  return useQuery(orpc.league.team.queryOptions({ input: { teamId }, enabled: Number.isFinite(teamId) && teamId > 0 }));
}
