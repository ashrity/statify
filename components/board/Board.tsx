"use client";

import { useMemo, useState, type ReactNode } from "react";
import { BOARD_GRID, BoardRow } from "@/components/board/BoardRow";
import { STAT_LABELS } from "@/lib/format";
import { POSITIONS, STAT_TYPES, type BoardGame, type BoardRow as Row } from "@/types/board";

type Outcome = "hit" | "miss";

/**
 * Kickoff day in US Eastern, the timezone an NFL slate is actually discussed
 * in, rather than whatever the reader's machine happens to be set to.
 */
function kickoffDay(kickoffAt: string): string {
  return new Date(kickoffAt).toLocaleDateString("en-US", {
    weekday: "short",
    timeZone: "America/New_York",
  });
}

function Pill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-sm transition-colors ${
        active
          ? "border-foreground bg-foreground text-background"
          : "border-border text-muted hover:border-muted hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

/**
 * The week's board with its filters. A client component because the site is a
 * static export: there is no server to filter on, so every row for the week is
 * shipped once and narrowed here.
 */
export function Board({ rows, games }: { rows: Row[]; games: BoardGame[] }) {
  const [position, setPosition] = useState<string | null>(null);
  const [statType, setStatType] = useState<string | null>(null);
  const [game, setGame] = useState<string | null>(null);
  const [includeOut, setIncludeOut] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const graded = useMemo(() => rows.some((row) => row.beatLine !== null), [rows]);

  const { visible, hidden } = useMemo(() => {
    const matching = rows.filter(
      (row) =>
        (!position || row.position === position) &&
        (!statType || row.statType === statType) &&
        (!game || row.gameId === game) &&
        (!outcome || row.beatLine === (outcome === "hit" ? 1 : 0)),
    );
    // A projection for a player who will not play is not wrong so much as
    // meaningless, and the model has no idea he is out.
    const available = matching.filter((row) => row.designation !== "Out");
    return {
      visible: includeOut ? matching : available,
      hidden: matching.length - available.length,
    };
  }, [rows, position, statType, game, outcome, includeOut]);

  const overs = visible.filter((row) => row.edge > 0).length;
  // On a mixed board the record leaves touchdowns out. Most players do not
  // score in a given week, so "under" on a touchdown wins about four times in
  // five whatever the model thinks, and folding that in flatters the total.
  const scored = statType ? visible : visible.filter((row) => row.statType !== "touchdowns");
  const hits = scored.filter((row) => row.beatLine === 1).length;
  const misses = scored.filter((row) => row.beatLine === 0).length;

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
        <p>
          <span className="text-foreground">{visible.length}</span> lines &middot;{" "}
          <span className="text-positive">{overs} over</span> &middot;{" "}
          <span className="text-negative">{visible.length - overs} under</span>
        </p>
        {!outcome && hits + misses > 0 && (
          <p>
            {statType ? "Record" : "Record excluding anytime TD"}:{" "}
            <span className="text-positive">{hits} hit</span> &middot;{" "}
            <span className="text-negative">{misses} missed</span> &middot;{" "}
            <span className="text-foreground">
              {((hits / (hits + misses)) * 100).toFixed(1)}%
            </span>
          </p>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Pill active={!position} onClick={() => setPosition(null)}>
          All positions
        </Pill>
        {POSITIONS.map((pos) => (
          <Pill key={pos} active={position === pos} onClick={() => setPosition(pos)}>
            {pos}
          </Pill>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap gap-2">
        <Pill active={!statType} onClick={() => setStatType(null)}>
          All stats
        </Pill>
        {STAT_TYPES.map((stat) => (
          <Pill key={stat} active={statType === stat} onClick={() => setStatType(stat)}>
            {STAT_LABELS[stat]}
          </Pill>
        ))}
      </div>

      {games.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Pill active={!game} onClick={() => setGame(null)}>
            All games
          </Pill>
          {games.map((g) => (
            <Pill key={g.gameId} active={game === g.gameId} onClick={() => setGame(g.gameId)}>
              {g.awayTeam} @ {g.homeTeam}
              <span className="ml-1.5 text-xs opacity-60">{kickoffDay(g.kickoffAt)}</span>
            </Pill>
          ))}
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-2">
        {graded && (
          <>
            <Pill active={!outcome} onClick={() => setOutcome(null)}>
              All results
            </Pill>
            <Pill active={outcome === "hit"} onClick={() => setOutcome("hit")}>
              Hits
            </Pill>
            <Pill active={outcome === "miss"} onClick={() => setOutcome("miss")}>
              Misses
            </Pill>
            <span className="mx-1 h-5 w-px bg-border" />
          </>
        )}
        <Pill active={includeOut} onClick={() => setIncludeOut(!includeOut)}>
          Include players listed Out
        </Pill>
        {!includeOut && hidden > 0 && (
          <span className="text-xs text-muted">
            {hidden} row{hidden === 1 ? "" : "s"} hidden: the latest injury report rules those
            players Out
          </span>
        )}
      </div>

      {/* An edge is only comparable within one stat type, so a mixed board is
          ranked but not like for like. Worth saying once, above the table. */}
      {!statType && visible.length > 0 && (
        <p className="mt-4 text-xs text-muted">
          Showing every stat type together. Yards and receptions are not on the same scale, so
          filter to one stat for a like-for-like ranking. Click any row for the arithmetic
          behind it.
        </p>
      )}

      <div className="mt-4 overflow-x-auto rounded-lg border border-border">
        <div className="min-w-[52rem]">
          <div
            className={`${BOARD_GRID} border-b border-border bg-surface px-2 py-2 text-xs uppercase tracking-wide text-muted`}
          >
            <span>Player</span>
            <span>Stat</span>
            <span className="text-right">Line</span>
            <span className="text-right">Projection</span>
            <span className="text-right">Edge</span>
            <span className="text-right">Conf</span>
            <span className="text-right">Result</span>
            <span className="text-right">Book</span>
          </div>
          {visible.map((row) => (
            <BoardRow key={`${row.playerId}-${row.statType}`} row={row} />
          ))}
          {visible.length === 0 && (
            <p className="px-3 py-6 text-sm text-muted">No rows match the current filters.</p>
          )}
        </div>
      </div>
    </>
  );
}
