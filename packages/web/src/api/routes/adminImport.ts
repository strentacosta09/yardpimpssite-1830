import { ORPCError } from "@orpc/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../database";
import * as s from "../database/schema";
import { adminProc } from "../lib/auth";
import { type Choice, type ImportPreview, parseWorkbook, resolveImport, summaryFromSeeds } from "../lib/importer";
import { prevContext, type StoredReport, writeImport, writeSummarySeason } from "../lib/importWriter";

const file = z.object({
  name: z.string().min(1).max(200).regex(/\.xlsx?$/i, "Upload an .xlsx workbook"),
  base64: z.string().min(10).max(12_000_000),
});

async function parse(input: z.infer<typeof file>): Promise<ImportPreview> {
  const buf = Buffer.from(input.base64, "base64");
  try {
    const first = parseWorkbook(buf, input.name);
    return parseWorkbook(buf, input.name, await prevContext(first.year));
  } catch (e) {
    throw new ORPCError("BAD_REQUEST", { message: `Couldn't read that workbook: ${e instanceof Error ? e.message : String(e)}` });
  }
}

/** What the admin sees before confirming: no raw cell dumps, just what will be written and what needs a decision. */
async function previewOut(p: ImportPreview, choices: Record<string, Choice>) {
  const r = resolveImport(p, choices, { allowMissing: true });
  const existing = await db.select().from(s.seasons).where(eq(s.seasons.year, p.year)).get();
  const seedSummary = summaryFromSeeds(p);
  const seedYearRow = seedSummary ? await db.select().from(s.seasons).where(eq(s.seasons.year, seedSummary.year)).get() : null;
  return {
    fileName: p.fileName,
    year: p.year,
    layout: p.layout,
    title: p.title,
    course: p.course,
    multiplier: p.multiplier,
    weeks: p.weeks.filter((w) => w.played).map((w) => ({ label: w.label, kind: w.kind })),
    teams: p.teams,
    players: p.players.map((x) => ({ name: x.name, raw: x.raw, team: x.team, known: x.known, sheetFinal: x.sheetFinal })),
    issues: p.issues,
    checks: p.checks,
    missing: r.missing,
    standings: r.standings,
    finals: r.finals,
    counts: { rounds: r.rounds.length, diffs: r.diffs.length, matches: r.matches.length },
    replaces: existing ? { id: existing.id, status: existing.status, detail: existing.detail } : null,
    /** previous year can be written as a summary season from this file's seed column (if it's missing) */
    seedSummary: seedSummary && !seedYearRow ? seedSummary : null,
  };
}

const choices = z.record(z.string(), z.enum(["sheet", "recalc"]));

export const adminImport = {
  preview: adminProc.input(file.extend({ choices: choices.optional() })).handler(async ({ input }) => previewOut(await parse(input), input.choices ?? {})),

  confirm: adminProc.input(file.extend({ choices })).handler(async ({ input }) => {
    const p = await parse(input);
    const ex = await db.select().from(s.seasons).where(eq(s.seasons.year, p.year)).get();
    if (ex && (ex.status === "active" || ex.status === "playoffs"))
      throw new ORPCError("BAD_REQUEST", { message: `${p.year} is being played live on the site — an import would overwrite it` });
    const missing = resolveImport(p, input.choices, { allowMissing: true }).missing;
    if (missing.length) throw new ORPCError("BAD_REQUEST", { message: `Pick "keep sheet" or "recalculate" for ${missing.length} open item(s)` });
    const { seasonId } = await writeImport(p, input.choices);
    return { seasonId, year: p.year };
  }),

  /** Summary-only year: final handicaps (typed in, or taken from the next year's seed column). */
  summary: adminProc
    .input(
      z.object({
        year: z.number().int().min(2000).max(2100),
        finals: z.array(z.object({ player: z.string().trim().min(1).max(60), final: z.number().min(-10).max(40) })).min(1).max(40),
        note: z.string().max(1000).optional(),
      }),
    )
    .handler(async ({ input }) => {
      const ex = await db.select().from(s.seasons).where(eq(s.seasons.year, input.year)).get();
      if (ex && ex.detail === "full")
        throw new ORPCError("BAD_REQUEST", { message: `${input.year} already has full detail — a summary would replace it. Delete that season first.` });
      return writeSummarySeason(input.year, input.finals, input.note);
    }),

  list: adminProc.handler(async () => {
    const rows = await db
      .select({ i: s.imports, year: s.seasons.year })
      .from(s.imports)
      .leftJoin(s.seasons, eq(s.seasons.id, s.imports.seasonId))
      .orderBy(desc(s.imports.id));
    return rows.map((r) => {
      const rep = JSON.parse(r.i.report) as StoredReport;
      return {
        id: r.i.id,
        fileName: r.i.fileName,
        seasonId: r.i.seasonId,
        year: r.year ?? rep.year,
        current: r.year !== null,
        uploadedAt: r.i.uploadedAt,
        report: rep,
      };
    });
  }),
};
