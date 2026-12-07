import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { createTanstackQueryUtils } from "@orpc/tanstack-query";
import type { AppRouterClient } from "../../api";
import { getToken } from "./session";

const link = new RPCLink({
  url: `${window.location.origin}/api/rpc`,
  headers: () => {
    const t = getToken();
    return t ? { authorization: `Bearer ${t}` } : {};
  },
});

/** Direct typed client */
export const client: AppRouterClient = createORPCClient(link);

/** TanStack Query helpers */
export const orpc = createTanstackQueryUtils(client);
