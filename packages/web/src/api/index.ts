import type { RouterClient } from "@orpc/server";
import { createApp } from "./__core/app";
import { adminImport } from "./routes/adminImport";
import { adminMatch } from "./routes/adminMatch";
import { adminPlayers } from "./routes/adminPlayers";
import { adminPrint } from "./routes/adminPrint";
import { adminSkins } from "./routes/adminSkins";
import { adminSeason } from "./routes/adminSeason";
import { auth } from "./routes/auth";
import { history } from "./routes/history";
import { league } from "./routes/league";
import { matches } from "./routes/matches";
import { practice } from "./routes/practice";
import { sideBets } from "./routes/sideBets";

// API features are oRPC procedures, one file per feature in ./routes/,
// composed into this router — typed end-to-end via the clients
// (web: src/web/lib/api.ts, mobile: lib/api.ts).
// Keep each routes/ file under 500 lines (`bun run lint` enforces this);
// split into more feature files as they grow.
// Patterns and examples: skills/app/references/api.md
export const router = {
  auth,
  league,
  matches,
  practice,
  sideBets,
  history,
  admin: { season: adminSeason, players: adminPlayers, match: adminMatch, import: adminImport, print: adminPrint, skins: adminSkins },
};

export type AppRouter = typeof router;
/** Typed client for the router — used by the web and mobile api clients. */
export type AppRouterClient = RouterClient<AppRouter>;

const app = createApp(router);
// Rare plain-HTTP endpoints (webhooks, streaming, the Better Auth handler)
// register here with full paths, e.g. app.post("/api/webhooks/example", ...)

export default app;
