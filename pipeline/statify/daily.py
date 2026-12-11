"""The unattended daily run: everything free every day, lines only when the
month's credit budget allows.

`refresh` leaves `ingest props` out because spending credits was a human-timed
decision. This module is that decision written down, so a scheduler can make it
the same way every day:

- Free data (roster, injuries, box scores) is pulled on every run.
- A week's **first** lines capture happens on the last daily run before its
  first kickoff, when books have posted nearly the whole slate. Earlier is
  cheap and incomplete; measured on 2026 week 7, a capture five days out found
  lines for 2 of 14 games.
- A **final** capture happens on the morning of the week's busiest day, but
  only if it leaves enough credits for the first capture of every later week
  before the monthly reset. First captures are what put a week on the board at
  all, so they are never traded for a second look at this one.

`ingest market` is left out: it costs 2 credits a run, 60 a month on a daily
schedule, to feed an environment multiplier whose coefficient was measured at
zero. Depth charts, routes and tendencies are left out because their feeds do
not exist for the current season.
"""

from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import NamedTuple
from zoneinfo import ZoneInfo

from statify.refresh import StepResult

# A game still in progress must not roll the board to next week. Regulation
# games run a little over three hours; this leaves room for overtime.
GAME_HOURS = 4.5

# With one run a day, "the last run before first kickoff" means first kickoff
# falls inside this window. Wider than 24h so a late scheduler still catches a
# week whose only games are on one afternoon.
FIRST_CAPTURE_HOURS = 30

# The final capture belongs to the run on the morning of the main slate.
FINAL_CAPTURE_HOURS = 12

# The timezone an NFL slate is scheduled in, so a Sunday night game and a
# Sunday afternoon game count as the same day.
SLATE_TZ = ZoneInfo("America/New_York")


def parse_utc(value: str) -> datetime:
    parsed = datetime.fromisoformat(value)
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def season_for(today: datetime) -> int:
    """The NFL season a date belongs to: January and February finish the
    season that started the previous autumn."""
    return today.year if today.month >= 8 else today.year - 1


def current_week(games: list[dict], now: datetime) -> int | None:
    """The earliest week with a game not yet finished, or the last week once
    the season is over. `games` rows carry `week` and `kickoff_at`."""
    if not games:
        return None
    done = timedelta(hours=GAME_HOURS)
    unfinished = [g["week"] for g in games if parse_utc(g["kickoff_at"]) + done > now]
    return min(unfinished) if unfinished else max(g["week"] for g in games)


def main_slate_kickoff(week_games: list[dict]) -> datetime:
    """First kickoff on the week's busiest day."""
    kickoffs = [parse_utc(g["kickoff_at"]) for g in week_games]
    by_day = Counter(k.astimezone(SLATE_TZ).date() for k in kickoffs)
    # Earliest day wins a tie, so the choice does not depend on row order.
    busiest = min(by_day, key=lambda day: (-by_day[day], day))
    return min(k for k in kickoffs if k.astimezone(SLATE_TZ).date() == busiest)


def props_plan(week_games: list[dict], captures: list[datetime], now: datetime) -> str | None:
    """Which capture this run is due to make: "first", "final" or None.

    Says nothing about whether it is affordable; `final_affordable` and the
    props command's own floor decide that.
    """
    kickoffs = [parse_utc(g["kickoff_at"]) for g in week_games]
    if not kickoffs or all(k <= now for k in kickoffs):
        # Books pull a game's props at kickoff, so there is nothing to capture.
        return None
    if not captures:
        due = min(kickoffs) - timedelta(hours=FIRST_CAPTURE_HOURS)
        return "first" if now >= due else None

    slate = main_slate_kickoff(week_games)
    window_opens = slate - timedelta(hours=FINAL_CAPTURE_HOURS)
    if not (window_opens <= now < slate):
        return None
    # A capture already inside the window is the final one, whichever kind
    # it was made as.
    return None if max(captures) >= window_opens else "final"


def next_reset(now: datetime) -> datetime:
    """The Odds API quota resets on the first of the month."""
    year, month = (now.year + 1, 1) if now.month == 12 else (now.year, now.month + 1)
    return datetime(year, month, 1, tzinfo=timezone.utc)


def credits_reserved(games: list[dict], week: int, now: datetime, markets: int) -> int:
    """Credits the first capture of every later week will need before the
    quota resets, as the same upper bound `estimate_credits` uses."""
    reset = next_reset(now)
    first_kickoff: dict[int, datetime] = {}
    count: Counter[int] = Counter()
    for game in games:
        if game["week"] <= week:
            continue
        kickoff = parse_utc(game["kickoff_at"])
        count[game["week"]] += 1
        first_kickoff[game["week"]] = min(first_kickoff.get(game["week"], kickoff), kickoff)
    due = timedelta(hours=FIRST_CAPTURE_HOURS)
    return sum(
        count[w] * markets for w, kickoff in first_kickoff.items() if kickoff - due < reset
    )


def final_affordable(remaining: int | None, estimate: int, reserved: int, floor: int) -> bool:
    """A final capture is optional, so an unknown balance means no."""
    if remaining is None:
        return False
    return remaining - estimate >= floor + reserved


def ingest_steps(season: int) -> list[tuple[str, list[str]]]:
    s = ["--season", str(season)]
    names = ["games", "players", "injuries", "weekly", "ngs", "snaps", "redzone"]
    return [(f"ingest {name}", ["ingest", name, *s]) for name in names]


def compute_steps(season: int) -> list[tuple[str, list[str]]]:
    s = ["--season", str(season)]
    names = [
        "defense", "matchup", "tempo", "usage", "efficiency", "form", "volume",
        "environment", "opportunity", "expected-efficiency", "touchdowns",
        "matchup-adjustment", "projection",
    ]
    return [(f"compute {name}", ["compute", name, *s]) for name in names]


def output_steps(season: int, week: int | None, captured: bool) -> list[tuple[str, list[str]]]:
    """Everything after the lines decision. Lines are captured before
    `generate-projections` on purpose: a new generation then post-dates the
    capture and matches it as genuinely prior."""
    s = ["--season", str(season)]
    # Only the current week is matched to lines. A past week's inputs still
    # move (stat corrections, roster changes), which stores new generations
    # for it, and matching those would score a projection made after the game
    # against a line from before it.
    scope = ["--week", str(week)] if week is not None else []
    steps = [
        ("compute generate-projections", ["compute", "generate-projections", *s]),
        ("compute edge", ["compute", "edge", *s, *scope]),
    ]
    if captured and week is not None:
        # Rows matched to an older capture never see a new one otherwise.
        steps.append(
            ("compute edge --reprice", ["compute", "edge", *s, "--week", str(week), "--reprice"])
        )
    steps += [
        ("compute confidence", ["compute", "confidence", *s]),
        ("compute backtest", ["compute", "backtest", *s]),
        ("compute accuracy", ["compute", "accuracy", *s]),
    ]
    if week is not None:
        for w in (week - 1, week):
            if w >= 1:
                steps.append((f"props close week {w}", ["props", "close", *s, "--week", str(w)]))
    return steps


class DailyResult(NamedTuple):
    week: int | None
    props: str
    results: list[StepResult]


def _run(steps: list[tuple[str, list[str]]], dispatch, results: list[StepResult]) -> None:
    for label, argv in steps:
        try:
            code = dispatch(argv)
            # Some commands report a refusal as an exit code, not an exception.
            results.append(StepResult(label, not code, f"exit code {code}" if code else None))
        except Exception as exc:
            # Same reasoning as refresh: one step failing must not strand the
            # rest, least of all after credits have been spent.
            results.append(StepResult(label, False, str(exc)))


GAMES_QUERY = "SELECT week, kickoff_at FROM games WHERE season = ? ORDER BY kickoff_at"
CAPTURES_QUERY = "SELECT DISTINCT captured_at FROM prop_lines WHERE season = ? AND week = ?"


def _decide_props(conn, season: int, games: list[dict], week: int, now: datetime) -> tuple[bool, str]:
    """(capture now?, the reason in words)."""
    from statify.ingest import props
    from statify.sources import odds_api

    week_games = [g for g in games if g["week"] == week]
    captures = [parse_utc(r[0]) for r in conn.execute(CAPTURES_QUERY, (season, week))]
    plan = props_plan(week_games, captures, now)
    if plan is None:
        return False, "no capture due today"
    if plan == "first":
        return True, "first capture of the week"

    markets = len(props.ALL_MARKETS)
    upcoming = sum(1 for g in week_games if parse_utc(g["kickoff_at"]) > now)
    estimate = props.estimate_credits(upcoming, markets)
    reserved = credits_reserved(games, week, now, markets)
    _, remaining = odds_api.events()  # free: this endpoint costs no credits
    if final_affordable(remaining, estimate, reserved, props.CREDIT_FLOOR):
        return True, f"final capture ({remaining} credits, {reserved} reserved for later weeks)"
    return False, (
        f"final capture skipped: {remaining} credits remaining, {estimate} needed, "
        f"{reserved} reserved for later weeks"
    )


def run_daily(
    season: int, now: datetime | None = None, dispatch=None, allow_props: bool = True
) -> DailyResult:
    from statify.db import connection

    if dispatch is None:
        from statify.cli import main as dispatch
    now = now or datetime.now(timezone.utc)
    results: list[StepResult] = []

    _run(ingest_steps(season), dispatch, results)
    _run(compute_steps(season), dispatch, results)

    with connection() as conn:
        games = [{"week": r[0], "kickoff_at": r[1]} for r in conn.execute(GAMES_QUERY, (season,))]
        week = current_week(games, now)
        capture, reason = False, "disabled for this run"
        if allow_props and week is not None:
            try:
                capture, reason = _decide_props(conn, season, games, week, now)
            except Exception as exc:
                reason = f"decision failed: {exc}"

    captured = False
    if capture:
        before = len(results)
        _run(
            [("ingest props", ["ingest", "props", "--season", str(season), "--week", str(week)])],
            dispatch,
            results,
        )
        captured = results[before].ok

    _run(output_steps(season, week, captured), dispatch, results)
    return DailyResult(week, reason, results)
