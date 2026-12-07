import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { client, orpc } from "../lib/api";
import { setToken } from "../lib/session";

export function useMe() {
  return useQuery(orpc.auth.me.queryOptions({ staleTime: 60_000 }));
}

export function useLoginPlayers() {
  return useQuery(orpc.auth.players.queryOptions({ staleTime: 60_000 }));
}

function useSessionSwap() {
  const qc = useQueryClient();
  return async (token: string | null) => {
    setToken(token);
    await qc.resetQueries();
  };
}

export function useLogin() {
  const swap = useSessionSwap();
  return useMutation({
    mutationFn: (input: { playerId: number; pin: string }) => client.auth.login(input),
    onSuccess: (r) => swap(r.token),
  });
}

export function useAdminLogin() {
  const swap = useSessionSwap();
  return useMutation({
    mutationFn: (input: { password: string }) => client.auth.adminLogin(input),
    onSuccess: (r) => swap(r.token),
  });
}

export function useLogout() {
  const swap = useSessionSwap();
  return useMutation({
    mutationFn: async () => {
      try {
        await client.auth.logout();
      } catch {
        /* token may already be gone */
      }
    },
    onSettled: () => swap(null),
  });
}

export function useChangePin() {
  return useMutation(orpc.auth.changePin.mutationOptions());
}
