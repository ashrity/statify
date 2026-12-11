import Link from "next/link";
import type { ReactNode } from "react";
import { Board } from "@/components/board/Board";
import { SiteHeader } from "@/components/SiteHeader";
import {
  getBoardGames,
  getBoardWeeks,
  getFreshness,
  getWeeklyBoard,
  type BoardWeek,
} from "@/lib/projections";

function stamp(iso: string | null): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  });
}

export function weekHref({ season, week }: BoardWeek): string {
  return `/week/${season}/${week}/`;
}

/**
 * One week's board: the current one on `/`, any earlier one under `/week/`.
 * Rendered once at build time; the filters inside `Board` run in the browser.
 */
export function WeekView({
  season,
  week,
  current,
  notice,
}: BoardWeek & { current: BoardWeek | null; notice?: ReactNode }) {
  const rows = getWeeklyBoard(season, week);
  const games = getBoardGames(season, week);
  const weeks = getBoardWeeks().filter((w) => w.season === season);
  const fresh = getFreshness(season, week);
  const isCurrent = current?.season === season && current.week === week;
  const injuriesAt = stamp(fresh.injuriesAt);
  const linesAt = stamp(fresh.linesAt);

  return (
    <>
      <SiteHeader active="/" />
      <main className="mx-auto w-full max-w-6xl px-4 py-6">
        {notice}
        <h1 className="text-2xl font-semibold tracking-tight">
          Week {week}
          <span className="ml-2 text-base font-normal text-muted">
            {isCurrent ? "this week" : "results"}
          </span>
        </h1>
        <p className="mt-1 text-sm text-muted">
          Season {season}. Sorted by edge, overs first and unders last.
          {isCurrent && injuriesAt && ` Injury report checked ${injuriesAt} ET.`}
          {linesAt && ` Lines captured ${linesAt} ET.`}
        </p>

        <nav className="mt-4 flex flex-wrap items-center gap-2" aria-label="Weeks">
          <span className="text-xs uppercase tracking-wide text-muted">Week</span>
          {weeks.map((w) => {
            const active = w.week === week;
            const live = current?.season === w.season && current.week === w.week;
            return (
              <Link
                key={w.week}
                href={live ? "/" : weekHref(w)}
                className={`rounded border px-2.5 py-1 text-sm tabular-nums transition-colors ${
                  active
                    ? "border-accent text-foreground"
                    : "border-border text-muted hover:border-muted hover:text-foreground"
                }`}
              >
                {w.week}
                {live && <span className="ml-1 text-xs text-accent">now</span>}
              </Link>
            );
          })}
        </nav>

        <Board rows={rows} games={games} />
      </main>
    </>
  );
}
