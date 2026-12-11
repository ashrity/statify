from datetime import datetime, timezone

from statify.daily import (
    compute_steps,
    credits_reserved,
    current_week,
    final_affordable,
    ingest_steps,
    main_slate_kickoff,
    next_reset,
    output_steps,
    props_plan,
    run_daily,
    season_for,
)


def utc(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc)


def game(week: int, kickoff: str) -> dict:
    return {"week": week, "kickoff_at": f"{kickoff}+00:00"}


# Thursday night, a Sunday afternoon pair, Sunday night, Monday night.
WEEK_14 = [
    game(14, "2026-12-11T01:15:00"),
    game(14, "2026-12-13T18:00:00"),
    game(14, "2026-12-13T18:00:00"),
    game(14, "2026-12-14T01:20:00"),
    game(14, "2026-12-15T01:15:00"),
]
WEEK_15 = [game(15, "2026-12-18T01:15:00"), game(15, "2026-12-20T18:00:00")]
WEEK_17 = [game(17, "2027-01-01T01:15:00")]


# --- which week is current ----------------------------------------------------


def test_week_stays_current_while_its_last_game_is_still_being_played():
    # Monday night kicked off 01:15; three hours in, it is not over.
    assert current_week(WEEK_14 + WEEK_15, utc("2026-12-15T04:15:00")) == 14


def test_week_rolls_over_once_the_last_game_is_finished():
    assert current_week(WEEK_14 + WEEK_15, utc("2026-12-15T15:00:00")) == 15


def test_a_finished_season_stays_on_its_last_week():
    assert current_week(WEEK_14 + WEEK_15, utc("2027-03-01T00:00:00")) == 15


def test_no_schedule_means_no_week():
    assert current_week([], utc("2026-12-15T15:00:00")) is None


def test_january_belongs_to_the_season_that_started_in_autumn():
    assert season_for(utc("2027-01-10T15:00:00")) == 2026
    assert season_for(utc("2026-09-10T15:00:00")) == 2026


# --- when a capture is due ----------------------------------------------------


def test_main_slate_is_the_busiest_day_in_eastern_time():
    # The 01:20 UTC Monday kickoff is Sunday night in the east, so Sunday has
    # three games and its first kickoff is the 18:00 one.
    assert main_slate_kickoff(WEEK_14) == utc("2026-12-13T18:00:00")


def test_no_capture_the_day_before_the_last_run_ahead_of_first_kickoff():
    # Wednesday's run is 34 hours before Thursday night's kickoff.
    assert props_plan(WEEK_14, [], utc("2026-12-09T15:00:00")) is None


def test_first_capture_on_the_last_run_before_first_kickoff():
    assert props_plan(WEEK_14, [], utc("2026-12-10T15:00:00")) == "first"


def test_a_missed_first_capture_is_retried_while_games_remain():
    assert props_plan(WEEK_14, [], utc("2026-12-12T15:00:00")) == "first"


def test_no_second_capture_between_the_first_and_the_main_slate():
    captures = [utc("2026-12-10T15:05:00")]
    assert props_plan(WEEK_14, captures, utc("2026-12-12T15:00:00")) is None


def test_final_capture_on_the_morning_of_the_main_slate():
    captures = [utc("2026-12-10T15:05:00")]
    assert props_plan(WEEK_14, captures, utc("2026-12-13T15:00:00")) == "final"


def test_final_capture_is_not_repeated_inside_its_window():
    captures = [utc("2026-12-10T15:05:00"), utc("2026-12-13T15:05:00")]
    assert props_plan(WEEK_14, captures, utc("2026-12-13T16:00:00")) is None


def test_a_first_capture_made_inside_the_final_window_is_the_final_one():
    one_day = [game(18, "2027-01-10T18:00:00"), game(18, "2027-01-10T21:25:00")]
    assert props_plan(one_day, [], utc("2027-01-10T15:00:00")) == "first"
    assert props_plan(one_day, [utc("2027-01-10T15:05:00")], utc("2027-01-10T16:00:00")) is None


def test_nothing_to_capture_once_every_game_has_kicked_off():
    assert props_plan(WEEK_14, [], utc("2026-12-15T02:00:00")) is None


# --- whether a final capture is affordable -------------------------------------


def test_quota_resets_on_the_first_including_across_new_year():
    assert next_reset(utc("2026-12-13T15:00:00")) == utc("2027-01-01T00:00:00")
    assert next_reset(utc("2026-11-30T23:00:00")) == utc("2026-12-01T00:00:00")


def test_reserve_covers_later_weeks_due_before_the_reset_only():
    games = WEEK_14 + WEEK_15 + WEEK_17
    # Week 15 has 2 games due this month. Week 17 kicks off an hour into
    # January but its capture is due the day before, in December.
    assert credits_reserved(games, 14, utc("2026-12-13T15:00:00"), markets=5) == 15


def test_reserve_ignores_weeks_whose_capture_falls_after_the_reset():
    later = [game(18, "2027-01-10T18:00:00")]
    assert credits_reserved(WEEK_14 + later, 14, utc("2026-12-13T15:00:00"), markets=5) == 0


def test_final_capture_must_leave_the_floor_and_the_reserve():
    assert final_affordable(remaining=360, estimate=65, reserved=160, floor=50)
    assert not final_affordable(remaining=270, estimate=65, reserved=160, floor=50)


def test_an_unknown_balance_does_not_spend_on_an_optional_capture():
    assert not final_affordable(remaining=None, estimate=65, reserved=0, floor=50)


# --- the step lists -----------------------------------------------------------


def labels(steps):
    return [label for label, _ in steps]


def test_nothing_in_the_daily_run_is_metered_except_props():
    every = labels(ingest_steps(2026) + compute_steps(2026) + output_steps(2026, 14, False))
    assert "ingest market" not in every
    assert "ingest props" not in every


def test_snaps_runs_before_redzone():
    order = labels(ingest_steps(2026))
    assert order.index("ingest snaps") < order.index("ingest redzone")


def test_reprice_only_follows_a_capture():
    assert "compute edge --reprice" not in labels(output_steps(2026, 14, False))
    with_capture = labels(output_steps(2026, 14, True))
    assert with_capture.index("compute edge") < with_capture.index("compute edge --reprice")
    assert with_capture.index("compute edge --reprice") < with_capture.index("compute confidence")


def test_only_the_current_week_is_matched_to_lines():
    steps = dict(output_steps(2026, 14, False))
    assert steps["compute edge"][-2:] == ["--week", "14"]
    assert "--week" not in steps["compute generate-projections"]


def test_closing_lines_are_marked_for_last_week_and_this_one():
    steps = dict(output_steps(2026, 14, False))
    assert steps["props close week 13"][-1] == "13"
    assert steps["props close week 14"][-1] == "14"
    assert "props close week 0" not in dict(output_steps(2026, 1, False))


def test_a_failing_step_does_not_stop_the_run(tmp_path, monkeypatch):
    import sqlite3

    from statify import daily

    db = tmp_path / "t.db"
    conn = sqlite3.connect(db)
    conn.execute("CREATE TABLE games (season INTEGER, week INTEGER, kickoff_at TEXT)")
    conn.execute("INSERT INTO games VALUES (2026, 14, '2026-12-13T18:00:00+00:00')")
    conn.commit()
    conn.close()

    class Ctx:
        def __enter__(self):
            self.conn = sqlite3.connect(db)
            return self.conn

        def __exit__(self, *exc):
            self.conn.close()

    monkeypatch.setattr("statify.db.connection", Ctx)
    seen = []

    def dispatch(argv):
        seen.append(argv[:2])
        if argv[:2] == ["ingest", "ngs"]:
            raise RuntimeError("feed down")

    result = run_daily(2026, utc("2026-12-12T15:00:00"), dispatch, allow_props=False)
    assert result.week == 14
    failed = [r.label for r in result.results if not r.ok]
    assert failed == ["ingest ngs"]
    assert ["compute", "accuracy"] in seen
    assert ["ingest", "props"] not in seen
    assert daily.GAME_HOURS > 3
