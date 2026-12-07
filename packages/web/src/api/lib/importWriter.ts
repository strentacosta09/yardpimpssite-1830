/**
 * Writes a parsed + resolved import into the database, and helpers to delete / summarise seasons.
 */
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { db } from "../database";
import * as s from "../database/schema";
import { YEAR_COURSE } from "./courses";
import { type Choice, type ImportPreview, resolveImport } from "./importer";
import { teamForPair } from "./seasonAdmin";

const chunk = <T>(arr: T[], n = 100): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};

async function insertMany<T extends SQLiteTable>(table: T, rows: T["$inferInsert"][]) {
  for (const c of chunk(rows)) if (c.length) await db.insert(table).values(c as never);
}

/** Find or create players by canonical name; records raw sheet spellings as aliases. */
export async function upsertPlayers(list: { name: string; raw?: string }[]): Promise<Map<string, number>> {
  const all = await db.select().from(s.players);
  const ids = new Map<string, number>();
  for (const p of all) ids.set(p.name, p.id);
  for (const { name, raw } of list) {
    const ex = all.find((p) => p.name === name);
    const alias = raw && raw.trim() !== name ? raw.trim() : null;
    if (ex) {
      const aliases: string[] = JSON.parse(ex.aliases || "[]");
      if (alias && !aliases.includes(alias)) {
        aliases.push(alias);
        ex.aliases = JSON.stringify(aliases);
        await db.update(s.players).set({ aliases: ex.aliases }).where(eq(s.players.id, ex.id));
      }
      continue;
    }
    const [row] = await db
      .insert(s.players)
      .values({ name, aliases: JSON.stringify(alias ? [alias] : []) })
      .returning();
    all.push(row);
    ids.set(name, row.id);
  }
  return ids;
}

/** Delete a season and every row that hangs off it. */
export async function deleteSeason(seasonId: number) {
  const wk = (await db.select({ id: s.weeks.id }).from(s.weeks).where(eq(s.weeks.seasonId, seasonId))).map((w) => w.id);
  if (wk.length) {
    const ms = (await db.select({ id: s.matches.id }).from(s.matches).where(inArray(s.matches.weekId, wk))).map((m) => m.id);
    if (ms.length) {
      for (const t of [s.strokeHoles, s.cardScores, s.scores, s.matchSignoffs, s.scoreCorrections] as const) await db.delete(t).where(inArray(t.matchId, ms));
      await db.delete(s.matches).where(inArray(s.matches.id, ms));
    }
    for (const t of [s.weekParticipants, s.roundTotals, s.differentials, s.sideBetResults] as const) await db.delete(t).where(inArray(t.weekId, wk));
    await db.delete(s.weeks).where(inArray(s.weeks.id, wk));
  }
  const rounds = (await db.select({ id: s.playoffRounds.id }).from(s.playoffRounds).where(eq(s.playoffRounds.seasonId, seasonId))).map((r) => r.id);
  if (rounds.length) await db.delete(s.playoffMatchups).where(inArray(s.playoffMatchups.roundId, rounds));
  await db.delete(s.playoffRounds).where(eq(s.playoffRounds.seasonId, seasonId));
  const teams = (await db.select({ id: s.seasonTeams.id }).from(s.seasonTeams).where(eq(s.seasonTeams.seasonId, seasonId))).map((t) => t.id);
  if (teams.length) await db.delete(s.seasonTeamPlayers).where(inArray(s.seasonTeamPlayers.seasonTeamId, teams));
  await db.delete(s.seasonTeams).where(eq(s.seasonTeams.seasonId, seasonId));
  await db.delete(s.seasonStandings).where(eq(s.seasonStandings.seasonId, seasonId));
  await db.delete(s.playerSeasonHandicaps).where(eq(s.playerSeasonHandicaps.seasonId, seasonId));
  await db.delete(s.imports).where(eq(s.imports.seasonId, seasonId));
  await db.delete(s.seasons).where(eq(s.seasons.id, seasonId));
}

async function teamPlayerIds(teamId: number | null) {
  if (!teamId) return null;
  const rows = await db.select({ id: s.seasonTeamPlayers.playerId }).from(s.seasonTeamPlayers).where(eq(s.seasonTeamPlayers.seasonTeamId, teamId));
  return rows.length === 2 ? rows.map((r) => r.id) : null;
}

type RosterTeam = { number: number; name: string | null; players: number[] };

/** A season's teams and their players (slot order), for putting a summary year's roster back after a rewrite. */
async function rosterOf(seasonId: number): Promise<RosterTeam[]> {
  const teams = await db.select().from(s.seasonTeams).where(eq(s.seasonTeams.seasonId, seasonId));
  if (!teams.length) return [];
  const tps = await db
    .select()
    .from(s.seasonTeamPlayers)
    .where(
      inArray(
        s.seasonTeamPlayers.seasonTeamId,
        teams.map((t) => t.id),
      ),
    );
  return teams
    .sort((a, b) => a.number - b.number)
    .map((t) => ({
      number: t.number,
      name: t.name,
      players: tps
        .filter((p) => p.seasonTeamId === t.id)
        .sort((a, b) => a.slot - b.slot)
        .map((p) => p.playerId),
    }));
}

/** Delete a year's season, returning it plus its champion / runner-up pairings (and roster) so they survive a re-import. */
async function clearYear(year: number) {
  const ex = await db.select().from(s.seasons).where(eq(s.seasons.year, year)).get();
  if (!ex) return { old: null, honours: { champion: null, runnerUp: null }, roster: [] as RosterTeam[] };
  const honours = { champion: await teamPlayerIds(ex.championTeamId), runnerUp: await teamPlayerIds(ex.runnerUpTeamId) };
  const roster = await rosterOf(ex.id);
  await deleteSeason(ex.id);
  return { old: ex, honours, roster };
}

/** Put a summary year's teams back (honours then match them by pairing). */
async function restoreRoster(seasonId: number, roster: RosterTeam[]) {
  if (!roster.length) return;
  const created = await db
    .insert(s.seasonTeams)
    .values(roster.map((t) => ({ seasonId, number: t.number, name: t.name })))
    .returning();
  const rows = roster.flatMap((t) => {
    const id = created.find((c) => c.number === t.number)!.id;
    return t.players.map((playerId, slot) => ({ seasonTeamId: id, playerId, slot }));
  });
  if (rows.length) await db.insert(s.seasonTeamPlayers).values(rows);
}

type Honours = Awaited<ReturnType<typeof clearYear>>["honours"];

/** Re-attach kept honours to the new season's teams (creating a team for summary years where none matches). */
async function restoreHonours(seasonId: number, h: Honours, create: boolean) {
  const find = async (ids: number[] | null) => (ids ? await teamForPair(seasonId, ids, create).catch(() => null) : null);
  const championTeamId = await find(h.champion);
  const runnerUpTeamId = await find(h.runnerUp);
  if (championTeamId || runnerUpTeamId) await db.update(s.seasons).set({ championTeamId, runnerUpTeamId }).where(eq(s.seasons.id, seasonId));
}

async function courseId(name: string | null | undefined) {
  if (!name) return null;
  const c = await db.select().from(s.courses).where(eq(s.courses.name, name)).get();
  return c?.id ?? null;
}

export interface StoredReport {
  fileName: string;
  year: number;
  layout: ImportPreview["layout"];
  title: string;
  course: string | null;
  multiplier: number;
  issues: ImportPreview["issues"];
  checks: ImportPreview["checks"];
  players: { name: string; team: number; sheetFinal: number | null }[];
  standings: { team: number; w: number; l: number; rank: number }[];
  finals: { player: string; final: number; sheet: number | null; source: string }[];
}

/** Write a full-detail year. Replaces any existing season for that year (keeping champion/notes). */
export async function writeImport(preview: ImportPreview, choices: Record<string, Choice>) {
  const r = resolveImport(preview, choices); // throws on missing choices
  const { old, honours } = await clearYear(preview.year);
  const played = preview.weeks.filter((w) => w.played);
  const [season] = await db
    .insert(s.seasons)
    .values({
      year: preview.year,
      name: `${preview.year} season`,
      courseId: await courseId(preview.course ?? YEAR_COURSE[preview.year]),
      warmupWeeks: played.filter((w) => w.kind === "warmup").length,
      regularWeeks: played.filter((w) => w.kind === "regular").length,
      multiplier: preview.multiplier,
      status: "complete",
      detail: "full",
      notes: old?.notes ?? null,
    })
    .returning();

  const pids = await upsertPlayers(preview.players.map((p) => ({ name: p.name, raw: p.raw })));
  const teamIds = new Map<number, number>();
  for (const t of preview.teams) {
    const [row] = await db.insert(s.seasonTeams).values({ seasonId: season.id, number: t.number }).returning();
    teamIds.set(t.number, row.id);
  }
  await insertMany(
    s.seasonTeamPlayers,
    preview.players.map((p) => {
      const sd = r.seeds.find((x) => x.player === p.name);
      return { seasonTeamId: teamIds.get(p.team)!, playerId: pids.get(p.name)!, slot: p.slot, seed: sd?.seed ?? null, seedOverride: sd?.override ?? false };
    }),
  );

  const weekIds = new Map<string, number>();
  let seq = 0;
  for (const w of played) {
    const [row] = await db
      .insert(s.weeks)
      .values({ seasonId: season.id, seq: ++seq, number: w.number, label: w.label, kind: w.kind, nineId: null, status: "final" })
      .returning();
    weekIds.set(w.label, row.id);
  }

  await insertMany(
    s.matches,
    r.matches
      .filter((m) => weekIds.has(m.label))
      .map((m) => ({
        weekId: weekIds.get(m.label)!,
        homeTeamId: teamIds.get(m.home)!,
        awayTeamId: teamIds.get(m.away)!,
        pointsHome: m.pointsHome,
        pointsAway: m.pointsAway,
        status: "signed",
        source: "import",
      })),
  );
  await insertMany(
    s.roundTotals,
    r.rounds
      .filter((x) => weekIds.has(x.label))
      .map((x) => ({ weekId: weekIds.get(x.label)!, playerId: pids.get(x.player)!, teamId: teamIds.get(x.team)!, gross: x.gross, source: "import" })),
  );
  await insertMany(
    s.differentials,
    r.diffs
      .filter((d) => weekIds.has(d.label))
      .map((d) => ({
        weekId: weekIds.get(d.label)!,
        playerId: pids.get(d.player)!,
        gross: d.gross,
        value: d.value,
        rating: d.rating,
        multiplier: d.multiplier,
        slope: d.slope,
        source: d.source,
        note: d.note,
      })),
  );
  await insertMany(
    s.playerSeasonHandicaps,
    r.finals.map((f) => ({ seasonId: season.id, playerId: pids.get(f.player)!, finalHcp: f.final, source: f.source })),
  );
  await insertMany(
    s.seasonStandings,
    r.standings.map((x) => ({ seasonId: season.id, teamId: teamIds.get(x.team)!, pointsFor: x.w, pointsAgainst: x.l, finalPlace: x.rank })),
  );
  await restoreHonours(season.id, honours, false);

  const report: StoredReport = {
    fileName: preview.fileName,
    year: preview.year,
    layout: preview.layout,
    title: preview.title,
    course: preview.course,
    multiplier: preview.multiplier,
    issues: preview.issues.map((i) =>
      choices[i.id]
        ? { ...i, applied: choices[i.id], resolved: true, decision: i.decision ?? `Admin chose ${choices[i.id] === "sheet" ? "keep sheet" : "recalculate"}` }
        : i,
    ),
    checks: preview.checks,
    players: preview.players.map((p) => ({ name: p.name, team: p.team, sheetFinal: p.sheetFinal })),
    standings: r.standings,
    finals: r.finals.map((f) => ({ player: f.player, final: f.final, sheet: f.sheet, source: f.source })),
  };
  await db.insert(s.imports).values({ fileName: preview.fileName, seasonId: season.id, report: JSON.stringify(report), decisions: JSON.stringify(choices) });
  return { seasonId: season.id, resolved: r };
}

/** Summary-only year (e.g. 2022): final handicaps only. */
export async function writeSummarySeason(year: number, finals: { player: string; final: number }[], note?: string) {
  const { old, honours, roster } = await clearYear(year);
  const [season] = await db
    .insert(s.seasons)
    .values({
      year,
      name: `${year} season`,
      courseId: old?.courseId ?? (await courseId(YEAR_COURSE[year])),
      warmupWeeks: 0,
      regularWeeks: 0,
      multiplier: 113,
      status: "complete",
      detail: "summary",
      notes: old?.notes ?? note ?? null,
    })
    .returning();
  const pids = await upsertPlayers(finals.map((f) => ({ name: f.player })));
  await insertMany(
    s.playerSeasonHandicaps,
    finals.map((f) => ({ seasonId: season.id, playerId: pids.get(f.player)!, finalHcp: f.final, source: "summary" })),
  );
  await restoreRoster(season.id, roster);
  await restoreHonours(season.id, honours, true);
  return { seasonId: season.id };
}

/** Context for parsing a year: previous year's finals (site + sheet) and known player names. */
export async function prevContext(year: number) {
  const prev = await db
    .select()
    .from(s.seasons)
    .where(and(lt(s.seasons.year, year)))
    .orderBy(desc(s.seasons.year))
    .limit(1)
    .get();
  const knownPlayers = (await db.select({ name: s.players.name }).from(s.players)).map((p) => p.name);
  if (!prev || prev.year !== year - 1) return { prevFinals: undefined, prevSheetFinals: undefined, knownPlayers, prevYear: prev?.year ?? null };
  const rows = await db
    .select({ name: s.players.name, v: s.playerSeasonHandicaps.finalHcp })
    .from(s.playerSeasonHandicaps)
    .innerJoin(s.players, eq(s.players.id, s.playerSeasonHandicaps.playerId))
    .where(eq(s.playerSeasonHandicaps.seasonId, prev.id));
  if (!rows.length) return { prevFinals: undefined, prevSheetFinals: undefined, knownPlayers, prevYear: prev.year };
  const prevFinals = Object.fromEntries(rows.map((x) => [x.name, x.v]));
  let prevSheetFinals: Record<string, number> = prevFinals;
  const imp = await db.select().from(s.imports).where(eq(s.imports.seasonId, prev.id)).orderBy(desc(s.imports.id)).limit(1).get();
  if (imp) {
    const rep = JSON.parse(imp.report) as StoredReport;
    prevSheetFinals = Object.fromEntries(rep.players.filter((p) => p.sheetFinal !== null).map((p) => [p.name, p.sheetFinal!]));
  }
  return { prevFinals, prevSheetFinals, knownPlayers, prevYear: prev.year };
}
