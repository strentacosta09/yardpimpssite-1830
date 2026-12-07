import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { orpc } from "../lib/api";

const options = (seasonId: number) => orpc.admin.skins.list.queryOptions({ input: { seasonId } });
export const useSkinsPayments = (seasonId: number) => useQuery(options(seasonId));
export function useSetSkinsPaid(seasonId: number) {
  const cache = useQueryClient();
  return useMutation(
    orpc.admin.skins.setPaid.mutationOptions({
      onSuccess: () => cache.invalidateQueries({ queryKey: options(seasonId).queryKey }),
    }),
  );
}
