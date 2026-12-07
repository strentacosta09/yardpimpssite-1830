import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { orpc } from "../lib/api";

/** Admin writes touch almost everything — refresh all cached data afterwards. */
function useInv() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}

export const useAdminSeasons = () => useQuery(orpc.admin.season.list.queryOptions());
export const useAdminSeason = (seasonId: number | null) =>
  useQuery(orpc.admin.season.detail.queryOptions({ input: { seasonId: seasonId ?? 0 }, enabled: !!seasonId }));
export const useAdminPlayers = () => useQuery(orpc.admin.players.list.queryOptions());
export const useCourses = () => useQuery(orpc.admin.players.courses.queryOptions());
export const useSignoffQueue = () => useQuery(orpc.admin.match.queue.queryOptions({ refetchInterval: 10_000 }));
export const useCorrections = () => useQuery(orpc.admin.match.corrections.queryOptions());
export const useImports = () => useQuery(orpc.admin.import.list.queryOptions());
export const useImportPreview = () => useMutation(orpc.admin.import.preview.mutationOptions());

export function useSeasonCreate() {
  const inv = useInv();
  return useMutation(orpc.admin.season.create.mutationOptions({ onSuccess: inv }));
}
export function useSeasonUpdate() {
  const inv = useInv();
  return useMutation(orpc.admin.season.update.mutationOptions({ onSuccess: inv }));
}
export function useSeasonSetHonours() {
  const inv = useInv();
  return useMutation(orpc.admin.season.setHonours.mutationOptions({ onSuccess: inv }));
}
export function useSeasonCreateRecordYear() {
  const inv = useInv();
  return useMutation(orpc.admin.season.createRecordYear.mutationOptions({ onSuccess: inv }));
}
export function useSeasonSetPlayoffHcpLock() {
  const inv = useInv();
  return useMutation(orpc.admin.season.setPlayoffHcpLock.mutationOptions({ onSuccess: inv }));
}
export function useSeasonSnapshot() {
  const inv = useInv();
  return useMutation(orpc.admin.season.snapshot.mutationOptions({ onSuccess: inv }));
}
export function useSeasonRemove() {
  const inv = useInv();
  return useMutation(orpc.admin.season.remove.mutationOptions({ onSuccess: inv }));
}
export function useSeasonCopyTeams() {
  const inv = useInv();
  return useMutation(orpc.admin.season.copyTeams.mutationOptions({ onSuccess: inv }));
}
export function useSeasonAddTeam() {
  const inv = useInv();
  return useMutation(orpc.admin.season.addTeam.mutationOptions({ onSuccess: inv }));
}
export function useSeasonDeleteTeam() {
  const inv = useInv();
  return useMutation(orpc.admin.season.deleteTeam.mutationOptions({ onSuccess: inv }));
}
export function useSeasonSetTeam() {
  const inv = useInv();
  return useMutation(orpc.admin.season.setTeam.mutationOptions({ onSuccess: inv }));
}
export function useSeasonGenerateSchedule() {
  const inv = useInv();
  return useMutation(orpc.admin.season.generateSchedule.mutationOptions({ onSuccess: inv }));
}
export function useSeasonSetMatchups() {
  const inv = useInv();
  return useMutation(orpc.admin.season.setMatchups.mutationOptions({ onSuccess: inv }));
}
export function useSeasonSetWeek() {
  const inv = useInv();
  return useMutation(orpc.admin.season.setWeek.mutationOptions({ onSuccess: inv }));
}
export function useSeasonRainout() {
  const inv = useInv();
  return useMutation(orpc.admin.season.rainout.mutationOptions({ onSuccess: inv }));
}
export function useSeasonSkipWeek() {
  const inv = useInv();
  return useMutation(orpc.admin.season.skipWeek.mutationOptions({ onSuccess: inv }));
}
export function useSeasonDeleteOffWeek() {
  const inv = useInv();
  return useMutation(orpc.admin.season.deleteOffWeek.mutationOptions({ onSuccess: inv }));
}
export function useSeasonAddSub() {
  const inv = useInv();
  return useMutation(orpc.admin.season.addSub.mutationOptions({ onSuccess: inv }));
}
export function useSeasonRemoveSub() {
  const inv = useInv();
  return useMutation(orpc.admin.season.removeSub.mutationOptions({ onSuccess: inv }));
}
export function useSeasonSideBetFlags() {
  const inv = useInv();
  return useMutation(orpc.admin.season.sideBetFlags.mutationOptions({ onSuccess: inv }));
}
export function useSeasonSaveRound() {
  const inv = useInv();
  return useMutation(orpc.admin.season.saveRound.mutationOptions({ onSuccess: inv }));
}
export function useSeasonDeleteRound() {
  const inv = useInv();
  return useMutation(orpc.admin.season.deleteRound.mutationOptions({ onSuccess: inv }));
}
export function useSeasonGeneratePlayoffs() {
  const inv = useInv();
  return useMutation(orpc.admin.season.generatePlayoffs.mutationOptions({ onSuccess: inv }));
}
export function useSeasonSetPlayoffFormat() {
  const inv = useInv();
  return useMutation(orpc.admin.season.setPlayoffFormat.mutationOptions({ onSuccess: inv }));
}
export function useSeasonScheduleRound() {
  const inv = useInv();
  return useMutation(orpc.admin.season.scheduleRound.mutationOptions({ onSuccess: inv }));
}
export function useSeasonUnscheduleRound() {
  const inv = useInv();
  return useMutation(orpc.admin.season.unscheduleRound.mutationOptions({ onSuccess: inv }));
}
export function useSeasonTallyRound() {
  const inv = useInv();
  return useMutation(orpc.admin.season.tallyRound.mutationOptions({ onSuccess: inv }));
}
export function useSeasonDecideMatchup() {
  const inv = useInv();
  return useMutation(orpc.admin.season.decideMatchup.mutationOptions({ onSuccess: inv }));
}
export function useSeasonTallyPlayoffs() {
  const inv = useInv();
  return useMutation(orpc.admin.season.tallyPlayoffs.mutationOptions({ onSuccess: inv }));
}
export function usePlayersCreate() {
  const inv = useInv();
  return useMutation(orpc.admin.players.create.mutationOptions({ onSuccess: inv }));
}
export function usePlayersUpdate() {
  const inv = useInv();
  return useMutation(orpc.admin.players.update.mutationOptions({ onSuccess: inv }));
}
export function usePlayersSetPin() {
  const inv = useInv();
  return useMutation(orpc.admin.players.setPin.mutationOptions({ onSuccess: inv }));
}
export function usePlayersUnlock() {
  const inv = useInv();
  return useMutation(orpc.admin.players.unlock.mutationOptions({ onSuccess: inv }));
}
export function usePlayersMerge() {
  const inv = useInv();
  return useMutation(orpc.admin.players.merge.mutationOptions({ onSuccess: inv }));
}
export function usePlayersUpdateNine() {
  const inv = useInv();
  return useMutation(orpc.admin.players.updateNine.mutationOptions({ onSuccess: inv }));
}
export function usePlayersUpdateHole() {
  const inv = useInv();
  return useMutation(orpc.admin.players.updateHole.mutationOptions({ onSuccess: inv }));
}
export function useMatchResolve() {
  const inv = useInv();
  return useMutation(orpc.admin.match.resolve.mutationOptions({ onSuccess: inv }));
}
export function useMatchSign() {
  const inv = useInv();
  return useMutation(orpc.admin.match.sign.mutationOptions({ onSuccess: inv }));
}
export function useMatchCorrect() {
  const inv = useInv();
  return useMutation(orpc.admin.match.correct.mutationOptions({ onSuccess: inv }));
}
export function useImportConfirm() {
  const inv = useInv();
  return useMutation(orpc.admin.import.confirm.mutationOptions({ onSuccess: inv }));
}
export function useImportSummary() {
  const inv = useInv();
  return useMutation(orpc.admin.import.summary.mutationOptions({ onSuccess: inv }));
}
export const useUpcomingMatches = () => useQuery(orpc.admin.match.upcoming.queryOptions({ refetchInterval: 30_000 }));

export const useWeekPrintCards = (weekId: number, enabled: boolean) =>
  useQuery(orpc.admin.print.week.queryOptions({ input: { weekId }, enabled }));
