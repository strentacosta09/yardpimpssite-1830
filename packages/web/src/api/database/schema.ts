import { sqliteTable, text, integer, real, uniqueIndex, index, primaryKey } from "drizzle-orm/sqlite-core";

const ts = (name: string) => integer(name, { mode: "timestamp" });
const created = () =>
  ts("created_at")
    .notNull()
    .$defaultFn(() => new Date());

/* ---------------- Courses ---------------- */
export const courses = sqliteTable("courses", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  tees: text("tees"),
  notes: text("notes"),
});

export const courseNines = sqliteTable("course_nines", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  courseId: integer("course_id").notNull(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  par: integer("par").notNull(),
  rating: real("rating").notNull(),
  slope: real("slope").notNull(),
});

export const holes = sqliteTable("holes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  nineId: integer("nine_id").notNull(),
  number: integer("number").notNull(),
  par: integer("par").notNull(),
  hcp: integer("hcp").notNull(),
});

/* ---------------- Seasons / players / teams ---------------- */
export const seasons = sqliteTable("seasons", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  year: integer("year").notNull().unique(),
  name: text("name").notNull(),
  courseId: integer("course_id"),
  warmupWeeks: integer("warmup_weeks").notNull().default(0),
  regularWeeks: integer("regular_weeks").notNull().default(12),
  multiplier: real("multiplier").notNull().default(113),
  /** setup | active | playoffs | complete */
  status: text("status").notNull().default("setup"),
  /** full | summary */
  detail: text("detail").notNull().default("full"),
  championTeamId: integer("champion_team_id"),
  runnerUpTeamId: integer("runner_up_team_id"),
  notes: text("notes"),
  skinsPerHole: real("skins_per_hole").notNull().default(1),
  lowManBuyIn: real("low_man_buy_in").notNull().default(10),
  /** top4 | six_low | six_fixed — see PLAYOFF_FORMATS */
  playoffFormat: text("playoff_format").notNull().default("top4"),
  /** handicaps freeze at the end of the regular season: playoff differentials are kept but don't count */
  lockPlayoffHcps: integer("lock_playoff_hcps", { mode: "boolean" }).notNull().default(false),
});

export const players = sqliteTable("players", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  /** JSON string[] */
  aliases: text("aliases").notNull().default("[]"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  pinHash: text("pin_hash"),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: ts("locked_until"),
});

export const seasonTeams = sqliteTable(
  "season_teams",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    seasonId: integer("season_id").notNull(),
    number: integer("number").notNull(),
    name: text("name"),
  },
  (t) => [uniqueIndex("season_team_uq").on(t.seasonId, t.number)],
);

export const seasonTeamPlayers = sqliteTable("season_team_players", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  seasonTeamId: integer("season_team_id").notNull(),
  playerId: integer("player_id").notNull(),
  slot: integer("slot").notNull().default(0),
  seed: real("seed"),
  seedOverride: integer("seed_override", { mode: "boolean" }).notNull().default(false),
});

/* ---------------- Weeks / playoffs / matches ---------------- */
export const playoffRounds = sqliteTable("playoff_rounds", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  seasonId: integer("season_id").notNull(),
  order: integer("order").notNull(),
  label: text("label").notNull(),
  weeks: integer("weeks").notNull().default(1),
  /** pending | active | complete */
  status: text("status").notNull().default("pending"),
  advancingTeamId: integer("advancing_team_id"),
  tieNote: text("tie_note"),
});

export const playoffMatchups = sqliteTable("playoff_matchups", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  roundId: integer("round_id").notNull(),
  teamAId: integer("team_a_id").notNull(),
  teamBId: integer("team_b_id"),
  pointsA: real("points_a"),
  pointsB: real("points_b"),
  winnerTeamId: integer("winner_team_id"),
  /** elim (loser is out) | seed (both advance; the winner takes the higher seed) */
  kind: text("kind").notNull().default("elim"),
  tied: integer("tied", { mode: "boolean" }).notNull().default(false),
  note: text("note"),
});

export const weeks = sqliteTable(
  "weeks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    seasonId: integer("season_id").notNull(),
    /** order within season */
    seq: integer("seq").notNull(),
    /** number within its kind (Warmup 1, Week 3) */
    number: integer("number").notNull(),
    label: text("label").notNull(),
    /** warmup | regular | playoff */
    kind: text("kind").notNull().default("regular"),
    playoffRoundId: integer("playoff_round_id"),
    date: text("date"),
    nineId: integer("nine_id"),
    /** scheduled | live | final | rainout | skipped | decided (playoff round settled with this week unplayed) */
    status: text("status").notNull().default("scheduled"),
  },
  (t) => [index("weeks_season_idx").on(t.seasonId)],
);

export const matches = sqliteTable(
  "matches",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    weekId: integer("week_id").notNull(),
    homeTeamId: integer("home_team_id").notNull(),
    awayTeamId: integer("away_team_id").notNull(),
    /** JSON { [participantKey]: number } handicaps frozen at start */
    frozenHcps: text("frozen_hcps"),
    homeTeamHcp: integer("home_team_hcp"),
    awayTeamHcp: integer("away_team_hcp"),
    strokes: integer("strokes"),
    receivingTeamId: integer("receiving_team_id"),
    pointsHome: real("points_home"),
    pointsAway: real("points_away"),
    /** combined gross per team (live matches, for the combined-net tiebreaker) */
    homeGross: integer("home_gross"),
    awayGross: integer("away_gross"),
    /** scheduled | in_progress | reviewing | awaiting_signoff | signed */
    status: text("status").notNull().default("scheduled"),
    /** live | import */
    source: text("source").notNull().default("live"),
    strokesPicked: integer("strokes_picked", { mode: "boolean" }).notNull().default(false),
    startedAt: ts("started_at"),
    signedAt: ts("signed_at"),
  },
  (t) => [index("matches_week_idx").on(t.weekId)],
);

export const strokeHoles = sqliteTable("stroke_holes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  matchId: integer("match_id").notNull(),
  hole: integer("hole").notNull(),
  strokes: integer("strokes").notNull().default(1),
});

/** Participants in a week: regulars are implicit; this table holds subs + side-bet opt-outs. */
export const weekParticipants = sqliteTable("week_participants", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  weekId: integer("week_id").notNull(),
  teamId: integer("team_id").notNull(),
  /** regular player (out / side-bet flags) or the player a sub replaces */
  playerId: integer("player_id").notNull(),
  subName: text("sub_name"),
  subHcp: real("sub_hcp"),
  inSkins: integer("in_skins", { mode: "boolean" }).notNull().default(true),
  inLowMan: integer("in_low_man", { mode: "boolean" }).notNull().default(true),
});

/** Each team's own card. participant = "p<playerId>" or "s<weekParticipantId>" */
export const cardScores = sqliteTable(
  "card_scores",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    matchId: integer("match_id").notNull(),
    cardTeamId: integer("card_team_id").notNull(),
    participant: text("participant").notNull(),
    hole: integer("hole").notNull(),
    gross: integer("gross").notNull(),
    updatedBy: integer("updated_by"),
    updatedAt: ts("updated_at").$defaultFn(() => new Date()),
  },
  (t) => [uniqueIndex("card_uq").on(t.matchId, t.cardTeamId, t.participant, t.hole)],
);

/** Official agreed hole scores (written on sign-off) */
export const scores = sqliteTable(
  "scores",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    matchId: integer("match_id").notNull(),
    participant: text("participant").notNull(),
    hole: integer("hole").notNull(),
    gross: integer("gross").notNull(),
  },
  (t) => [uniqueIndex("scores_uq").on(t.matchId, t.participant, t.hole)],
);

/** 9-hole gross per player per week (imported years + derived from signed live scores) */
export const roundTotals = sqliteTable(
  "round_totals",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    weekId: integer("week_id").notNull(),
    playerId: integer("player_id").notNull(),
    teamId: integer("team_id").notNull(),
    gross: integer("gross").notNull(),
    /** import | live */
    source: text("source").notNull().default("live"),
  },
  (t) => [uniqueIndex("round_uq").on(t.weekId, t.playerId)],
);

export const matchSignoffs = sqliteTable("match_signoffs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  matchId: integer("match_id").notNull(),
  teamId: integer("team_id").notNull(),
  playerId: integer("player_id"),
  byCommissioner: integer("by_commissioner", { mode: "boolean" }).notNull().default(false),
  signedAt: created(),
});

export const scoreCorrections = sqliteTable("score_corrections", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  matchId: integer("match_id").notNull(),
  participant: text("participant").notNull(),
  hole: integer("hole").notNull(),
  oldGross: integer("old_gross"),
  newGross: integer("new_gross").notNull(),
  /** score = a player's gross on a hole · strokes = stroke count on a hole (participant is ""; old/new are stroke counts) */
  kind: text("kind").notNull().default("score"),
  reason: text("reason").notNull(),
  at: created(),
});

export const sessions = sqliteTable("sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** player | admin */
  kind: text("kind").notNull(),
  playerId: integer("player_id"),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: ts("expires_at").notNull(),
});

export const differentials = sqliteTable(
  "differentials",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    weekId: integer("week_id").notNull(),
    playerId: integer("player_id").notNull(),
    gross: integer("gross"),
    value: real("value").notNull(),
    rating: real("rating"),
    multiplier: real("multiplier"),
    slope: real("slope"),
    /** calculated | sheet | override */
    source: text("source").notNull().default("calculated"),
    note: text("note"),
  },
  (t) => [uniqueIndex("diff_uq").on(t.weekId, t.playerId)],
);

export const seasonStandings = sqliteTable("season_standings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  seasonId: integer("season_id").notNull(),
  teamId: integer("team_id").notNull(),
  pointsFor: real("points_for"),
  pointsAgainst: real("points_against"),
  finalPlace: integer("final_place"),
});

export const playerSeasonHandicaps = sqliteTable("player_season_handicaps", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  seasonId: integer("season_id").notNull(),
  playerId: integer("player_id").notNull(),
  finalHcp: real("final_hcp").notNull(),
  /** sheet | calculated | summary */
  source: text("source").notNull().default("calculated"),
});

export const imports = sqliteTable("imports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  fileName: text("file_name").notNull(),
  seasonId: integer("season_id"),
  uploadedAt: created(),
  report: text("report").notNull(),
  decisions: text("decisions").notNull().default("{}"),
});

export const sideBetResults = sqliteTable("side_bet_results", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  weekId: integer("week_id").notNull(),
  /** skins | lowman */
  type: text("type").notNull(),
  /** JSON [{participant, name, amount, hole?}] */
  winners: text("winners").notNull().default("[]"),
  pot: real("pot").notNull().default(0),
  carryIn: real("carry_in").notNull().default(0),
  carryover: real("carryover").notNull().default(0),
  detail: text("detail"),
});

/** Manual receipts. Year (rather than ID) keeps them intact if a season is reimported. */
export const skinsPayments = sqliteTable(
  "skins_payments",
  {
    seasonYear: integer("season_year").notNull(),
    playerId: integer("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
    paidAt: ts("paid_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.seasonYear, t.playerId] })],
);

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

/** A player's solo practice round (one per player). Self-contained JSON — nothing else reads it, so it never counts. */
export const practiceRounds = sqliteTable("practice_rounds", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  playerId: integer("player_id").notNull().unique(),
  /** JSON PracticeState (see api/lib/practice.ts) */
  state: text("state").notNull(),
  createdAt: created(),
  updatedAt: ts("updated_at")
    .notNull()
    .$defaultFn(() => new Date()),
});
