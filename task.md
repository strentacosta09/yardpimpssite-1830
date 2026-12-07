# Build progress (plan: /home/user/plan.md)
- [x] app_init, logo assets (logo.jpg, logo-mark.png white/transparent, logo-small.png, favicon.png)
- [x] design.md + styles
- [x] schema + push + seed courses/admin
- [x] scoring.ts + cards.ts + tests
- [x] importer.ts + tests (Ross 2024 seed 9 vs 9.54→10: open choice, history import keeps sheet)
- [x] import 2020-26 + 2022 summary (scripts/import-history.ts)
- [x] routes (auth, public, play, admin)
- [ ] pages
- [ ] 2027 draft
- [ ] e2e fake week, access checks
- [ ] build + lint, deliver

Decisions during build:
- Sessions: bearer token in localStorage (oRPC context only exposes headers; no cookie setting). Hashed in sessions table.
- Added playoffMatchups table (round → pairings, points, winner).
- matches.homeGross/awayGross (combined team gross, combined-net tiebreaker on live matches).
- Participant key: "p<playerId>" or "s<weekParticipantId>" for subs.

Admin password (seeded): bogey-eagle-899  (re-run scripts/seed.ts <pw> to change)
Scripts live in packages/web/scripts/ (lint OK). Tests: bun test src/api/lib
tc: bunx tsc --noEmit -p tsconfig.app.json --types bun

## Change request (names/team pages/player page/brand/sign-in) — DONE
- Also fixed: styles.css custom rules moved into @layer base/components (they were overriding Tailwind utilities: border colours, text-ink on .label, etc.)
- Tabs no longer show stray scrollbar; mobile brand shows two-line "Yard Pimps / Golf League"; round chart responsive on phones.
- Lint: 34 jsx-a11y errors (mostly inputs inside <Field>, empty <th>) — fix in final pass.

## 2026-11-21
- Removed red/blue home/away colouring everywhere (SideMark deleted; winner white, loser dim; Home/Away labels gone). Red kept only for errors/differences.
- Entered 2026 playoffs via admin RPC: Semi (34 bt 33, 31 bt 36), Championship 34 bt 31; season 7 champion 34, runner-up 31. No scores.
- Bracket: hides "N wks" when a round has no scheduled weeks; trophy only on final round; standings/schedule pass championTeamId.
- Admin fixes (user's 3 issues): window.confirm was blocked in the preview iframe -> inline ConfirmButton everywhere. Commissioner panel on match page (start, strokes, both-card score sheet, settle diffs, sign one/both, correct post-sign) + admin Sign-off tab (queue, score-it-yourself, corrections log). Players tab: PINs set/clear/unlock, add, edit, merge.
- Tested on throwaway 2036 season (matches 196-198) then deleted it via the UI Delete season button; no orphan rows; seasons 2020-26 intact. Hal's test PIN cleared.
- Header nav: compact brand between lg and xl (fixed 49px overflow at 1024).
- Honours: user's W/Ru list entered. 2020-25 champion/runner-up set (2020 "Shea / Gunn" assumed = Frank S & Pete G, team 3). 2018 (id 12, team 52 Frank S & Hal) + 2019 (id 11, team 50 Frank S & Pete G) created as record-only summary years; 2022 champion team 51.
- New: setHonours / createRecordYear RPCs, admin Honours panel (team or "Another pairing…"), CreateSeason "Past year (record only)" toggle, re-import preserves honours, History Honours cards, summary team page intro, handicaps picker hides records-only years.
- Waiting on: 2019 sheet upload.
- 2019 imported as full season (id 13; replaced summary id 11), Black Heath, 2 warm-ups + Weeks 1–9 (sheet ends Week 9; Week 10/playoffs not recorded — season note says so). Champion kept (team 55 Frank S & Pete G). New players Chris (Derek's partner) and Dave (Neil's partner) — may be Rizo/Pywell etc., merge in Admin → Players if so.
- Importer: YEAR_COURSE 2019 = Black Heath; Stefan Wk1 −0.2 decision extended to 2019; new choosable "diff-typed" issue for hand-typed differentials (DECISIONS.typed: 2019 Stefan Wk6 typed 20 vs 9.83 from his 45 → kept 20). Stefan 2019 final 19.64 (sheet 19.63). Test added (33 pass). import-history.ts now includes 2019.

### 2022 teams (done)
- Season 3 now has 6 teams: 59 #1 Frank G & Paulie, 60 #2 Ross & Mike, 51 #3 Frank S & Pete G (champion), 61 #4 Hal & Stefan, 62 #5 Derek & YB, 63 #6 Big Pete & Neil. Mike = new player id 23.
- pruneRecordTeams skips summary years that had >2 teams before the honours change; deleteTeam clears honours pointing at it.
- clearYear returns roster; writeSummarySeason restores it before honours.
- Admin Teams panel now shows for summary years (no seeds/copy, all players selectable). History summary detail shows "Teams · N" when >2 teams.
- Runner-up 2022 still unknown.
- 2022 course set to Black Heath (course_id 2); YEAR_COURSE[2022]; writeSummarySeason keeps/infers course; admin Settings shows Course for summary years.
- Schedule: roundRobin now shuffled (team order, round order per pass, pair order), home/away flips per pass, avoids back-to-back repeats incl. warm-up→Week 1. Tests added (35 pass). Verified on throwaway 2099 season (deleted).

### Skins math on Side Bets (done)
- sideBetsView: each settled week + projection carry `breakdown` (hole hcps, pot math, per-player gross/strokes/net, holes, `matches` = recomputed-from-signed-scores winners+pot equal stored result). Computed live, nothing new stored.
- New components/skins-breakdown.tsx; "Show the skins math" disclosure (Calculator icon) under each week row and the live projection.
- Verified on season 14 Week 1 (read-only): 12 in, $108 pot, 3 skins × $36, matches stored.

### Logo swap (done)
- Source vector: brand/CircleLogo_bw.pdf (user's PDF). Regenerated from it: public/logo-mark.png (512, white on transparent, header/footer), logo-small.png (160), logo-white.png (1200, hero watermark — hero now uses it without mix-blend), logo.jpg (1000 sq, og:image), favicon.png/.ico (dark disc). Old files backed up in /tmp/oldlogo.

### Medal on gross + Low Team (done)
- scoreMatch: medal bonus now compares combined team gross (no hcp); homeMedalNet/awayMedalNet kept for the combined-net tiebreaker. Tally shows "team gross X v Y". Rule copy on match + standings pages.
- Low man → Low Team: computeLowTeam (scoring.ts). Pot = buy-in × players in + carry; lowest team net (combined gross − match team hcp) among complete cards with ≥1 player in wins; split evenly between its paid-in players; tie for low carries the whole pot. Stored winners = one row per player (money board), detail {low, tied, team, teams}. Side-bets page: team + per-player split, "Show team nets" table. All UI labels renamed; internal names (lowman/inLowMan/lowManBuyIn) unchanged.
- DB note: data changed since last session — seasons now 1-6, 13, 16 (2026 active, Weeks 1-5 final, live). Re-scored season 16 signed matches under gross medal: 508 11-11→12-10, 514 14-8→13-9, 522 13-9→14-8 (scores unchanged, only points). recomputeSideBets(16): Wk1 tie (Hal & Stefan / Otto & Frank S, 71) $120 carries; Wk2 Frank G & Ross 66 $240; Wk3 Pete G & YB 71 $120; Wk4 Otto & Frank S 71 $120; Wk5 Pete G & YB 66 $120.
- Tests 38 pass; tsc clean.

## Whole-card corrections (done)
- `correctCard(matchId, entries, reason)` in live.ts; `correctScore` delegates to it. Route `admin.match.correctCard`.
- Match page commissioner panel: "One hole" / "Whole card" toggle. Whole card = editable grid of official scores, gold changed cells, per-player total with "was", one reason, saves only changed cells.
- Tested on match 508 with change + revert round trips; test log rows deleted; match 508 and season 16 verified identical to pre-test snapshot.

## Whole-card corrections: stroke holes (done)
- Admin can re-place the receiving team's strokes in "Whole card" (total fixed; validateStrokePicks rules). Saved in the same correction/reason as score changes.
- New column `score_corrections.kind` ('score' | 'strokes', default 'score') added on Turso via ALTER TABLE + schema. Strokes rows: participant '', old/new_gross = stroke counts; labelled "Team · strokes" on match page + Sign-off tab.
- Tested on match 508 (move stroke H3→H5: points 12–10 → 10–12, then reverted). TEST rows deleted; data verified identical to snapshot.

## UI batch: collapsible admin bits, live points, mobile card tabs, your/their card, Tonight's Matchup
- Match page: "N corrections" collapses (default hidden, remembered in localStorage); Commissioner panel collapses (default open; #commissioner forces open).
- Live scoring (/play card entry): hole nav shows provisional "us–them" points per hole + running total ("from your card"); sign-off unchanged.
- Match page live view: team card toggle is a full-width 2-column tablist (fixes mobile cut-off); "Cards disagree" rows wrap on mobile and say Your card / Their card for participants.
- Review/settle: "Your card" (red) / "Their card"; red cells/holes stay red until the local value matches the other card.
- Homepage: players get a "Tonight's Matchup" card → /play (Start scoring / Keep scoring / Check the cards / Sign the card). matches.mine returns `summary`.
- Tested end-to-end on throwaway season 2099 (id 17, forced active via DB because 2026 is running), then set back to setup and deleted; temp PINs for Hal/Ross cleared. Season 16 untouched.

## Pre-match handicaps/strokes
- Scheduled matches were showing "Hcp —" (team hcps only existed once started). Added `projectHandicaps(c)` in liveCore (same math startMatch uses; startMatch now calls it).
- matchView fills teamHcp / player hcp / strokes / receivingTeamId for scheduled matches with today's numbers + `hcpProjected`.
- New `components/strokes-preview.tsx` on match page (Scheduled) and /play "Ready to tee off?": team hcps, player hcps, who gets how many strokes, max per hole; note they lock at start.
- Verified on 2026 match 524 (Pete G & YB 13 v Vito & Anthony 12 → +1), player hcps match Handicaps page.

## Reset a started match (before any scores) — done
- `resetMatch` in api/lib/live.ts + `matches.reset` route. Players in the match or the admin. Only allowed while the match is in progress/awaiting strokes AND no card_scores rows exist (a NOT EXISTS guard in the UPDATE handles races).
- Clears frozen hcps, team hcps, strokes, receiving team, strokesPicked, points, gross, and startedAt, plus stroke_holes and signoffs → status scheduled. Subs (week_participants) are kept. Week goes back from live to scheduled if no other match in it has started.
- UI: `components/play/reset-match.tsx` (two-step confirm) on /play CardEntry (only while both cards are empty), on the stroke picker and waiting-for-strokes screens, and in the Commissioner panel.
- Also fixed the /play header so team handicaps follow the your-team-first order.
- Tested on throwaway 2099: reset → Not started; restart re-locks with picks cleared; a score blocks reset (UI hidden + API 400); clearing the score allows it again; a non-participant gets 403; commissioner reset works. Season removed and PINs cleared.

## Configurable playoff formats (done)
- seasons.playoff_format: top4 | six_low | six_fixed; 2-week rounds scored as one 40-pt 18-hole series (21 wins); ties → lower net, then commissioner.
- Admin → Playoffs: format picker, Generate/Rebuild, Schedule per round, Championship 1/2 weeks or enter winner, Re-tally.
- tallySeasonPlayoffs re-tallies every scheduled round (corrections flow through); course-decided results can't be overridden by hand.
- Tested end-to-end on throwaway seasons 2099/2098 (removed). 48 tests pass, tsc clean.
- 2026 (id 16): format top4, bracket NOT generated — commissioner generates from Admin → Playoffs.

## Week 12 (2026) skins never paid — fixed
- Cause: week 176 ("Week 12") went final but the side-bet recompute that runs right after never landed (stored rows were still the set written when Week 11 finalized). Not the rainout — nothing caps side bets at regular_weeks.
- Fix: `sideBetsView` now checks stored results against `officialChain` (same weeks, pots, carries, winners) and recomputes when they disagree (logs `[sideBets] ... recomputing`). Self-healed once; weeks 1–11 unchanged.
- Week 12: skins $108 (5 × $21.60: Pete G, Ross ×2, Big Pete, Neil); Low Team $120 (Frank G + Ross, $60 each).

## Public side bets (done)
- `sideBets.get` is public: weekly results, pots, carryovers, live projection. The money board is members-only (`money: null` for the public, with a "Members only" locked card on /side-bets).
- `league.overview` returns `pots` to the public too, so the home page "The pots" block renders logged out (checked with a screenshot).

## Solo practice scorecard (done)
- `practice_rounds` table (one row per player); `api/lib/practice.ts` + `routes/practice.ts`: get / start / reset / strokes / score / sign / theyFix. Members only (public gets UNAUTHORIZED; admins see an empty state).
- Scenarios: us (your team receives strokes, you pick them) / them (bots receive, auto-picked) / even.
- You keep your own card; the away card is filled by bots with 2 deliberate mismatches. Settle with Fix or "They fix theirs".
- Sign: your own PIN with the real lockout check (failed_attempts counts and resets). The bots' PIN is 0000. Any edit clears sign-offs.
- Nothing touches matches/scores/cards/signoffs/round_totals/differentials/side bets. Row counts were the same before and after testing.
- UI: /practice (start → strokes → card → review/sign → done with Scorecard + Tally, Play another, inline Start over). Linked from the home "Tonight" card and the /play "Nothing to score" state.
- Tally header uses `min-w-24` for long names. Prettier + tsc clean, 48 tests pass. Test PIN on Hal restored, practice rows deleted.

## Playoff scoring correction (done)
- Every 2-week round except the Championship is now two full 22-point matches added up (each week gets its own match + medal points): 44 points, 23 to advance. A tie at 22–22 goes to lower combined net over both weeks, then the commissioner.
- A 2-week Championship (the season's last round) still scores as one 18-hole match: 40 points, 21 to win.
- `playoffs.ts`: `SeriesScoring` ("separate" | "combined"), `roundScoring(round, rounds)` (last round = combined); `seriesTotal`, `playoffSeries` and `seriesFor` take the scoring. Callers: league.ts bracket, liveView playoffOf, playoffAdmin tally.
- Bracket `soFar` is now `{played, holes, a, b}`: weekly points so far, or hole points for a combined Championship.
- UI: the match-page series table shows each week's points out of 22 and the total out of 44. Bracket, admin Playoffs note and format rules were updated.
- 2026 Semi Final re-tallied: Hal & Stefan v Vito & Anthony goes from 23–17 to 26–18, same winner. Frank G & Ross v Big Pete & Neil is 16–6 after week 1.
- 50 tests pass, tsc clean.

### Side bets end with the regular season (done)
- sideBets.ts `betWeek(w)` = kind !== "playoff". officialChain skips playoff weeks; no live projection on playoff weeks; view returns `over` (season playoffs/complete or a playoff week started). Remaining carry stays as "left unclaimed".
- Self-heal removed season 16's $0 Semi Final Wk 1 rows (week 194); weeks 1–12 unchanged, $2716 paid out.
- UI: home Pots "regular season done" + note; /side-bets labels + note; admin weeks hides Skins/Low Team toggles and sub checkboxes on playoff weeks.

## Lock handicaps for the playoffs (done)
- `seasons.lock_playoff_hcps` (bool, default false; added via ALTER — drizzle push's non-TTY prompt choked). `scoring.countsForHcp(week, season)`.
- seasonHandicaps marks each diff `counts`, `current` uses counted only; projectHandicaps (live match lock-in) and practice exclude playoff weeks when locked. history.ts diffs = counted only.
- `seasonAdmin.setPlayoffHcpLock(seasonId, locked)` → updates season, re-snapshots stored finals if they're all "calculated" (`handicapSnapshotOps` shared with snapshotSeason, ignores stored finals). Route `admin.season.setPlayoffHcpLock`, hook `useSeasonSetPlayoffHcpLock`.
- createSeason carries the setting forward from the latest full season.
- UI: admin Playoffs tab "Playoff handicaps" panel (Keep updating / Lock at end of regular season, always editable). /handicaps strikes through uncounted playoff diffs, trend skips them, sub + footnote mention the lock; playoff columns read SF1/SF2/CH.
- 2026 (season 16) locked + re-snapshotted. Only seed change: Big Pete 9 → 10. Semi wk-2 matches 582/583 and in-progress Championship 584 have the same team hcps under locked values — left untouched.
- 51 tests pass, tsc clean.

## "Decided" week status (done)
- Week status `decided`: a playoff week whose round is complete but still has unstarted `scheduled` matches (commissioner picked the winner, no card). Match rows stay `scheduled` and are never touched.
- `playoffAdmin.syncDecidedWeeks(roundId, complete)`: called after tallyPlayoffRound's batch, in decideMatchup's clear-winner branch (false), and at the end of savePlayoffRound. Clearing the winner flips it back to live/scheduled.
- Guards: startMatch throws, skipWeek/rainoutPush throw, adminMatch excludes it; liveView `projected` skips it; matchView/weekMatches return status "decided" (+ winnerTeamId); bracket games "decided"; decidedBy "commissioner".
- UI: home WeekBlock ("Last week", trophy, loser dimmed, note), schedule (Gavel label, trophy), match page (trophy hero, decided panel, no Print card / start / admin panel), bracket "· no card", admin playoffs "not played", history "Decided · no card". PlayoffSeries says "For the title" / "X win the Championship" / "to win" on Championship rounds.
- Backfill: season 16 week 196 Championship → decided; champion 79 (Hal & Stefan), runner-up 76. Season status left at "playoffs" for the user to mark complete.

### Late card on a decided week (done)
- Wording: "no card was entered" / "no card entered" everywhere (home, schedule, bracket, history, match page, player error).
- `startMatch`: a decided week can be started by the commissioner only (players get "The commissioner picked the winner — no card was entered"), even when the season is complete. Week goes decided → live.
- `resetMatch`: playoff weeks re-tally afterwards, so an abandoned late card goes back to "decided".
- Once signed, tallyPlayoffRound takes the card's result over the pick (champion follows); a tie reopens the round for the commissioner.
- UI: MatchAdmin `LateCard` section ("No card entered / Enter the card", inline confirm → Start and enter the card), then the normal strokes/score sheet/sign tools.
- Tested end-to-end on throwaway season 2099 (pick A → decided; player start blocked; admin start → live; reset → decided; card with B winning → final, round winner/champion flipped to B). Season deleted, no orphans, 580–584 unchanged.

## Prepaid side bets + handicap view (done)
- 2026 onward: all roster spots fund each regular week; absences do not shrink pots, subs cannot collect, and a substitute's card still counts for Low Team net. Ties roll forward; a final unclaimed balance goes to the latest winning payout for that bet, if any. Earlier seasons keep their old rules.
- Verified persisted 2026 results: 12 weeks / 24 result rows, $228 per player, $2,736 paid out, zero unclaimed in both bets, no sub payouts. The Week 1 and 8 Low Team pots carried forward.
- `/handicaps`: browser-tested Individual (12 players), Group by team (6 teams of 2), and grouped selection surviving reload. 56 unit tests pass and production build succeeds.

## Weekly paper cards + skins receipts (done)
- Reference: one portrait US Letter page with one matchup, 9 hole columns, par, handicap, net/points, strokes, and initials. Admin print batch defaults to blank score boxes with one matchup per sheet. Existing match print uses the same layout and may include signed scores.
- Skins only (not Low Team); manual paid status per rostered player/season, independent of payout eligibility. Preserve across roster edits/reimports by using season year and player ID.
- Applied the additive `skins_payments` migration using `packages/web/scripts/migrate-skins-payments.ts`. New print and payment routes rejected anonymous requests (403). Payment was checked, verified across reload, cleared, and verified again.
- Browser-generated PDFs confirmed Week 12 prints as three US Letter pages with one blank card per matchup, and the signed-match Print card link prints one US Letter page with scores. 56 tests and build pass.
