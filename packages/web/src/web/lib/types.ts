import type { InferRouterOutputs } from "@orpc/server";
import type { AppRouter } from "../../api";

export type Out = InferRouterOutputs<AppRouter>;
export type Viewer = Out["auth"]["me"];
export type MatchView = Out["matches"]["get"];
export type Overview = Out["league"]["overview"];
export type TeamBrief = Overview["matches"][number]["home"];
export type Bracket = Out["league"]["schedule"]["bracket"];
export type AdminSeasonDetail = Out["admin"]["season"]["detail"];
