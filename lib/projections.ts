import { getDb } from "@/lib/db";
import type { BoardGame, BoardRow } from "@/types/board";

export interface BoardWeek {
  season: number;
  week: number;
}

/** Every (season, week) with at least one matched edge, oldest first. */
export function getBoardWeeks(): BoardWeek[] {
  return getDb()
    .prepare(
      `SELECT DISTINCT season, week FROM projections
       WHERE edge IS NOT NULL
       ORDER BY season, week`,
    )
    .all() as BoardWeek[];
}

// Mirrors GAME_HOURS in pipeline/statify/daily.py: a game still being played
// must not roll the board over to next week.
const GAME_HOURS = 4.5;

/**
 * The week being played now: the earliest week of the latest season with a
 * game not yet finished, or that season's last week once it is over. Decided
 * when the site is built, which is once a day.
 */
export function getCurrentWeek(now: Date = new Date()): BoardWeek | null {
  const games = getDb()
    .prepare(
      `SELECT season, week, kickoff_at AS kickoffAt FROM games
       WHERE season = (SELECT MAX(season) FROM games)
       ORDER BY week`,
    )
    .all() as { season: number; week: number; kickoffAt: string }[];
  if (games.length === 0) return null;

  const cutoff = now.getTime() - GAME_HOURS * 3_600_000;
  const unfinished = games.find((g) => new Date(g.kickoffAt).getTime() > cutoff);
  const pick = unfinished ?? games[games.length - 1];
  return { season: pick.season, week: pick.week };
}

/** When the injury report and the lines behind a week were last refreshed. */
export function getFreshness(season: number, week: number) {
  return getDb()
    .prepare(
      `SELECT
         (SELECT MAX(updated_at) FROM injuries WHERE season = :season) AS injuriesAt,
         (SELECT MAX(captured_at) FROM prop_lines
           WHERE season = :season AND week = :week) AS linesAt`,
    )
    .get({ season, week }) as { injuriesAt: string | null; linesAt: string | null };
}

// Feature 20's projections accumulate a history rather than holding one
// current row per key, so a week's board must pick one generation per
// (player, stat_type) or a week with more than one run would show duplicates.
//
// The one it picks is the latest generation scored against a line that was
// made before that player's game kicked off. Later generations exist, because
// a stat correction or a roster change moves an old week's inputs, but they
// are not what the board showed when the bet could still be placed, and
// grading them would quietly rewrite a past week's record.
//
// Sorted by signed edge descending: the biggest positive edges (the model
// says over) at the top, the biggest negative ones (the model says under) at
// the bottom. Edges are not on one scale across stat types, so the stat-type
// filter is what makes a like-for-like ranking.
const BOARD_QUERY = `
WITH latest AS (
  SELECT p.player_id, p.stat_type, MAX(p.id) AS max_id
  FROM projections p
  LEFT JOIN player_matchup_environment_weekly me
    ON me.player_id = p.player_id AND me.season = p.season AND me.week = p.week
  LEFT JOIN games g
    ON g.season = p.season AND g.week = p.week
   AND (g.home_team = me.team_abbr OR g.away_team = me.team_abbr)
  WHERE p.season = :season AND p.week = :week AND p.edge IS NOT NULL
    AND (g.kickoff_at IS NULL OR p.generated_at <= g.kickoff_at)
  GROUP BY p.player_id, p.stat_type
)
SELECT
  p.player_id   AS playerId,
  pl.name       AS name,
  pl.position   AS position,
  pl.team_abbr  AS teamAbbr,
  pl.headshot_url AS headshotUrl,
  t.logo_url    AS logoUrl,
  t.color_primary AS colorPrimary,
  me.opponent_team_abbr AS opponentTeamAbbr,
  g.game_id     AS gameId,
  p.stat_type   AS statType,
  p.projected_value AS projectedValue,
  p.market_line AS marketLine,
  p.edge        AS edge,
  p.confidence  AS confidence,
  prop.book     AS book,
  prop.over_odds  AS overOdds,
  prop.under_odds AS underOdds,
  p.generated_at AS generatedAt,
  r.baseline_value AS baselineValue,
  r.matchup_multiplier_used AS matchupMultiplier,
  r.environment_multiplier_used AS environmentMultiplier,
  o.exp_targets  AS expTargets,
  o.exp_carries  AS expCarries,
  o.exp_attempts AS expAttempts,
  e.exp_yards_per_target  AS expYardsPerTarget,
  e.exp_catch_rate        AS expCatchRate,
  e.exp_yards_per_carry   AS expYardsPerCarry,
  e.exp_yards_per_attempt AS expYardsPerAttempt,
  td.exp_touchdowns AS expTouchdowns,
  v.own_stddev AS ownStddev,
  me.pass_matchup_multiplier AS passMatchupMultiplier,
  me.rush_matchup_multiplier AS rushMatchupMultiplier,
  inj.designation AS designation,
  inj.practice_status AS practiceStatus,
  o.games_played AS priorGames,
  bt.actual_value AS actualValue,
  bt.beat_line AS beatLine,
  -- Recoverable without a column on projections: a line captured after the
  -- projection was generated means compute edge took its later-capture
  -- fallback, so the row is scored against a line it could not have seen.
  (prop.captured_at > p.generated_at) AS lineCapturedLater
FROM projections p
JOIN latest ON latest.max_id = p.id
JOIN players pl ON pl.player_id = p.player_id
LEFT JOIN teams t ON t.team_abbr = pl.team_abbr
LEFT JOIN prop_lines prop ON prop.id = p.prop_line_id
LEFT JOIN backtest_results bt ON bt.projection_id = p.id
LEFT JOIN player_raw_projection_weekly r
  ON r.player_id = p.player_id AND r.season = p.season AND r.week = p.week AND r.stat_type = p.stat_type
LEFT JOIN player_opportunity_weekly o
  ON o.player_id = p.player_id AND o.season = p.season AND o.week = p.week
LEFT JOIN player_efficiency_expected_weekly e
  ON e.player_id = p.player_id AND e.season = p.season AND e.week = p.week
LEFT JOIN player_touchdown_expected_weekly td
  ON td.player_id = p.player_id AND td.season = p.season AND td.week = p.week
LEFT JOIN player_matchup_environment_weekly me
  ON me.player_id = p.player_id AND me.season = p.season AND me.week = p.week
LEFT JOIN player_variance_weekly v
  ON v.player_id = p.player_id AND v.season = p.season AND v.week = p.week AND v.stat_type = p.stat_type
-- Keyed on the team feature 18 recorded for this week, not players.team_abbr,
-- which is the player's current team: 2 of 2026 week 7's rows disagree, and
-- the schema notes warn that a trade must not rewrite history.
LEFT JOIN games g
  ON g.season = p.season AND g.week = p.week
 AND (g.home_team = me.team_abbr OR g.away_team = me.team_abbr)
-- The latest report for that player and week. Designations move through the
-- week, which is why report_at is part of this table's key, so an unqualified
-- join would multiply a row by every revision.
LEFT JOIN injuries inj
  ON inj.player_id = p.player_id AND inj.season = p.season AND inj.week = p.week
 AND inj.report_at = (
      SELECT MAX(i2.report_at) FROM injuries i2
      WHERE i2.player_id = p.player_id AND i2.season = p.season AND i2.week = p.week
    )
-- Position, stat, game and availability are filtered in the browser, because
-- the site is a static export and has no server to filter on.
WHERE p.edge IS NOT NULL
ORDER BY p.edge DESC
`;

/** The week's games that actually have board rows, in kickoff order. */
const BOARD_GAMES_QUERY = `
SELECT DISTINCT
  g.game_id   AS gameId,
  g.away_team AS awayTeam,
  g.home_team AS homeTeam,
  g.kickoff_at AS kickoffAt
FROM projections p
JOIN player_matchup_environment_weekly me
  ON me.player_id = p.player_id AND me.season = p.season AND me.week = p.week
JOIN games g
  ON g.season = p.season AND g.week = p.week
 AND (g.home_team = me.team_abbr OR g.away_team = me.team_abbr)
WHERE p.season = :season AND p.week = :week AND p.edge IS NOT NULL
ORDER BY g.kickoff_at, g.game_id
`;

export function getBoardGames(season: number, week: number): BoardGame[] {
  return getDb().prepare(BOARD_GAMES_QUERY).all({ season, week }) as BoardGame[];
}

/** SQLite has no boolean type, so the comparison comes back as 0 or 1. */
type RawBoardRow = Omit<BoardRow, "lineCapturedLater"> & { lineCapturedLater: number };

export function getWeeklyBoard(season: number, week: number): BoardRow[] {
  const rows = getDb().prepare(BOARD_QUERY).all({ season, week }) as RawBoardRow[];
  return rows.map((row) => ({ ...row, lineCapturedLater: row.lineCapturedLater === 1 }));
}
