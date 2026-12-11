export const STAT_TYPES = [
  "receiving_yards",
  "receptions",
  "rushing_yards",
  "passing_yards",
  "touchdowns",
] as const;

export type StatType = (typeof STAT_TYPES)[number];

export const POSITIONS = ["QB", "RB", "WR", "TE"] as const;

export type Position = (typeof POSITIONS)[number];

export interface BoardRow {
  playerId: string;
  name: string;
  position: string;
  teamAbbr: string;
  headshotUrl: string | null;
  logoUrl: string | null;
  colorPrimary: string | null;
  opponentTeamAbbr: string | null;
  gameId: string | null;
  statType: StatType;
  projectedValue: number;
  marketLine: number;
  edge: number;
  confidence: number | null;
  book: string | null;
  overOdds: number | null;
  underOdds: number | null;
  generatedAt: string;

  // The components behind the projection, for the per-row explanation.
  baselineValue: number | null;
  matchupMultiplier: number | null;
  environmentMultiplier: number | null;
  expTargets: number | null;
  expCarries: number | null;
  expAttempts: number | null;
  expYardsPerTarget: number | null;
  expCatchRate: number | null;
  expYardsPerCarry: number | null;
  expYardsPerAttempt: number | null;
  expTouchdowns: number | null;
  ownStddev: number | null;
  /**
   * The multipliers as feature 18 stored them, before feature 19 substituted a
   * NULL as neutral. Needed to tell "league-average matchup" apart from "no
   * matchup data for a week nobody has played", which both read as 1.000 on
   * `matchupMultiplier`.
   */
  passMatchupMultiplier: number | null;
  rushMatchupMultiplier: number | null;
  /** Games this season before this week. The sample every rate above rests on. */
  priorGames: number | null;
  /** True when the matched line was captured after the projection was generated. */
  lineCapturedLater: boolean;
  /** Out, Doubtful, Questionable, or null when the player is not on the report. */
  designation: string | null;
  /** DNP, Limited or Full. */
  practiceStatus: string | null;
  /** What he actually did, once the game is played. For touchdowns, 0 or 1. */
  actualValue: number | null;
  /**
   * 1 when the projection's side of the line was right, 0 when it was wrong,
   * null before the game, on a push, or when he did not play.
   */
  beatLine: number | null;
}

export interface BoardGame {
  gameId: string;
  awayTeam: string;
  homeTeam: string;
  kickoffAt: string;
}

