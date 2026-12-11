# AGENTS.md

Instructions for AI coding agents working in this project. This is the cross-tool
entry point: Codex, OpenCode, Cursor, GitHub Copilot, Gemini CLI, Aider, Zed,
Windsurf, and others read `AGENTS.md`.

## What this is

Statify.

> TODO: describe the project and the problem it solves.

## Stack

| Area | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router) |
| Language | TypeScript 5, strict mode (app); Python 3.12+ (`pipeline/`) |
| UI | React 19 |
| Styling | Tailwind CSS v4 (CSS-first config in `app/globals.css`) |
| Lint | ESLint 9 flat config (`eslint.config.mjs`), `eslint-config-next` |
| Package manager | npm (`package-lock.json`) for the app, `uv` for `pipeline/` |
| Database | SQLite at `data/statify.db`, numbered SQL migrations in `pipeline/migrations/`. Next.js reads it via `better-sqlite3` (`lib/db.ts`), a read-only singleton connection; the app never writes |
| Auth | > TODO: none installed yet |
| Tests | pytest, in `pipeline/` only. The Next.js app has no runner. |

## Commands

App:

- Dev server: `npm run dev` (http://localhost:3000)
- Build: `npm run build`
- Production server: `npm run start`
- Lint: `npm run lint`

Data pipeline, all run from `pipeline/`:

- Apply schema migrations: `uv run statify migrate`
- Database location and row counts: `uv run statify status`
- Reference data: `uv run statify ingest teams`, `... ingest games --season <year>`,
  `... ingest players --season <year>`
- Weekly box-score actuals: `uv run statify ingest weekly --season <year> [--week <n>]`
- Red zone touches from play-by-play: `uv run statify ingest redzone --season <year> [--week <n>]`
- Next Gen Stats: `uv run statify ingest ngs --season <year> [--week <n>]` (2016 or later)
- Snap counts: `uv run statify ingest snaps --season <year> [--week <n>]`
- Depth charts: `uv run statify ingest depth --season <year> [--week <n>]`
- Injury reports: `uv run statify ingest injuries --season <year> [--week <n>]`
- Routes run: `uv run statify ingest routes --season <year> [--week <n>]` (2016 or later)
- Weather, settled readings for played games: `uv run statify ingest weather --season <year>`
- Stadium coordinates, once: `uv run statify ingest stadiums`
- Weather forecasts for upcoming games: `uv run statify ingest forecast --season <year> [--week <n>] [--dry-run]`
- Player prop lines: `uv run statify ingest props --season <year> --week <n> [--dry-run]`
- Prop identity audit: `uv run statify props audit --season <year> --week <n> [--dry-run]`
- Mark closing lines: `uv run statify props close --season <year> --week <n>`
- Team spreads and totals: `uv run statify ingest market --season <year> [--week <n>] [--dry-run]`
- Tests: `uv run pytest`

Ingest order matters: teams, then games and players for a season, then weekly,
redzone, ngs, snaps, depth, injuries, and weather. Prop lines need only teams,
games and players for the season. Each loader updates only the columns it owns, so
re-running one never wipes another's work.

`ingest snaps` also inserts rows for players who took offensive snaps but
recorded no stat, so run `ingest redzone` after it to fill their red zone
touches.

Three commands need `ODDS_API_KEY` in `.env` (gitignored) and spend metered
credits from The Odds API, but **they do not cost remotely the same**, because
two different endpoints are involved:

| Command | Endpoint | Measured cost |
| --- | --- | --- |
| `ingest props`, `props audit` | per event | markets times events, up to about **80 a week** |
| `ingest market` | bulk | **2**, for the whole slate |

Player props are not served by the bulk endpoint, which is the only reason
feature 7a pays per game. Team markets are, and the bulk price is one credit per
market however many games come back, so `ingest market --week 7` costs exactly
what omitting `--week` costs: **`--week` narrows what is stored, never what is
fetched**. Do not carry the props mental model across.

`ingest props` covers **five** markets: the four over/under lines plus
**anytime touchdown**, which is binary. That market quotes a price on the event
happening rather than a number to beat, so its outcomes carry no `point` at
all; a `Yes` price is stored as `over_odds` against a `line` of **0.5**, which
is literally what "anytime" means, and `under_odds` stays NULL because books
post no `No` side. Measured on 2026 week 7: 110 rows, 6 books, odds from -200
to +1100.

**The credit estimate is an upper bound, not a prediction.** Cost is markets
times events only when every event has lines posted. A week 7 slate estimated
at 70 cost **21** three days out, because books post player props game by game
as kickoff nears and only 2 of 14 events had any. Capturing early is cheap and
incomplete; capturing near kickoff costs the full amount and gets everything.

`props close` marks `is_closing` on the last capture before kickoff, per player,
stat type and book. It writes no new rows, makes no request and spends nothing.
**It only marks games that have already kicked off**, because which capture
closed a line is unknowable while a later one may still arrive, and it clears
and re-sets in one transaction so a line that moved late cannot leave two rows
marked. Feature 28 measures against these rows and nothing else.

Against a 500 a month free tier that makes one props capture per week the
binding constraint, while market captures are effectively free. All three take
`--dry-run` to print the slate and the estimate while spending nothing; props
additionally refuses to run below a 50-credit floor, which `ingest market` has
no need of. Historical odds are not available on the free tier, which blocks
features 27 and 28.

`ingest market` stores a row per game, team and book, so two rows per game carry
the same spread from opposite signs plus `implied_team_total`, which is
`game_total / 2 - spread / 2` and always sums back to the total across the pair.
Re-running decides novelty by **content**: a line that has not moved is not
stored again, because `captured_at` differs on every run and would otherwise
record the same slate twice. That is the mistake feature 7a made with 433 rows,
and a first version of this loader repeated it by doubling a 240-row slate.

Feeds disagree on team abbreviations (Next Gen Stats says `LAR` where the rest say
`LA`). Inbound rows go through `normalize_team()` in `statify/ingest/common.py`;
add aliases there, not per-loader.

`ingest teams` and `ingest players` also carry the dashboard's branding, added in
migration 038: `teams.logo_url`, `teams.color_primary`, `teams.color_secondary`
from `load_teams()`, and `players.headshot_url` from `load_rosters()`. **Pulled
from the feed, never hand-typed**, the same rule `ingest stadiums` follows for
coordinates: a wrong hex code or a stale CDN path is invisible until someone
looks at the page. The headshot update is guard-free on `roster_season`, like
`pfr_id` already is, because a photo is player identity rather than roster
state; its `WHERE` clause only avoids rewriting a row that already holds that
exact URL, so a re-run reports no spurious changes. Coverage is uneven and that
is expected: 928 of 1,463 players have a headshot, against 32 of 32 teams for
logo and colours, but all 68 rows the board actually renders have both.

Computed metrics, derived from data already stored rather than fetched:

- Team defense by position and play type: `uv run statify compute defense --season <year> [--week <n>]`
- Defensive matchup factors: `uv run statify compute matchup --season <year>`
- Defensive tendencies: `uv run statify compute tendencies --season <year>` (2016 to 2025)
- Game environment: `uv run statify compute environment --season <year>`
- Offensive pace and PROE: `uv run statify compute tempo --season <year> [--week <n>]`
- Player usage shares: `uv run statify compute usage --season <year> [--week <n>]`
- Player efficiency: `uv run statify compute efficiency --season <year> [--week <n>]`
- Trailing form: `uv run statify compute form --season <year>`
- Expected team volume: `uv run statify compute volume --season <year> [--week <n>]`
- Expected player opportunity: `uv run statify compute opportunity --season <year> [--week <n>]`
- Expected player efficiency: `uv run statify compute expected-efficiency --season <year> [--week <n>]`
- Expected touchdowns and anytime-TD probability: `uv run statify compute touchdowns --season <year> [--week <n>]`
- Matchup and environment multipliers: `uv run statify compute matchup-adjustment --season <year> [--week <n>]`
- Combined raw stat projection: `uv run statify compute projection --season <year> [--week <n>]`
- Store projections (history, append-only): `uv run statify compute generate-projections --season <year> [--week <n>]`
- Match market lines and calculate the edge: `uv run statify compute edge --season <year> [--week <n>]`
- Backtest projections against actual results: `uv run statify compute backtest --season <year> [--week <n>]`
- Aggregate MAE/RMSE per week: `uv run statify compute accuracy --season <year> [--week <n>]`
- Weekly refresh, the whole pipeline in one command: `uv run statify refresh --season <year> [--week <n>]`
- Unattended daily run (what the deploy workflow calls): `uv run statify daily [--season <year>] [--no-props]`
- Variance and confidence (fills `projections.confidence`): `uv run statify compute confidence --season <year> [--week <n>]`
- Regression pipeline (Ridge/Lasso, learned matchup/environment weights): `uv run statify compute regression --season <year>`
- Gradient-boosted model with feature importance/SHAP: `uv run statify compute boosted --season <year>`

`compute form` writes both the trailing windows (last 3, last 5, season to date)
and their exponentially weighted counterparts in one pass, so the two halves of
a row cannot disagree. The half-life is stored on every row rather than only in
the code. It covers usage and efficiency together, for the same reason: one row
is what was known entering that week, and two tables could disagree about what
"last 3 games" means.

**Rush yards over expected is measured only in a 10-carry game.** Next Gen Stats
publishes nothing below that, and measured on 2024 it is a hard threshold rather
than sparse sampling: 554 of 554 back-weeks at 10 or more carries have it, 0 of
819 below. So a back's trailing figure is built from his heavy-workload games
only. `games_std` does not say that, which is why `player_form_weekly` carries
`ryoe_games_l3`, `ryoe_games_l5` and `ryoe_games_std`: **read the sample count
before trusting the rate.** Entering week 17 of 2024 the league leader at 3.951
had one measured game against Derrick Henry's fifteen at 1.772, and every other
column on the two rows looked alike. Migrations 017 and 018 carry the same
warning.

`ryoe_per_att` also divides by NGS's own attempt count, recovered as `ryoe` over
`ryoe_per_att`, not by our `carries`. The two disagree on a quarter of rows.

**Routes are an approximation.** No free source publishes per-player route
counts, so `ingest routes` counts players on the field for a dropback. A player
who stayed in to block is counted too, and the error is uneven: measured on
2024, targets per route lands at 0.197 for receivers against a real figure near
0.20, but 0.151 for backs against a real figure near 0.20. Running back routes
are over-counted by roughly a quarter, so yards per route run for a back reads
about that much low. Migrations 015 and 016 carry the same warning. This lands on
`player_efficiency_weekly.yprr`: treat a receiver's figure as sound (measured on
2024, Nacua 3.21 and Collins 2.86 against published figures within about 0.1) and
a back's as a floor rather than an estimate.

`compute efficiency` stores its own `yacoe`, which is **not** the Next Gen Stats
figure of the same name in `next_gen_stats`. NGS builds it from player tracking;
this is the nflverse expected-YAC model in play-by-play. Measured over 1,302
receiver weeks they differ by a mean of 0.95 yards and agree within a yard only
30% of the time. Both are real. The play-by-play one is computed because NGS
publishes nothing at all for running back receiving, and because it stores its
own denominator so it can be weighted by volume across weeks.

**Migration 019 emptied `team_defense_weekly`.** It added a `play_type` column
to the primary key and no honest value could be invented for the existing rows,
so they were dropped. Everything in that table is derived from play-by-play:
`uv run statify compute defense --season <year>` puts it back. `compute matchup`
refuses to run until it has.

`compute defense` now splits a back's carries from his catches, and **counts
sacks as `(QB, pass)`** rather than discarding them as having no receiver. A
sack is the best outcome a pass rush produces, so excluding it understated
exactly the defenses the table exists to identify, and including it makes every
`play_type = 'pass'` row for a team-week add up to a complete dropback. That
bucket is mostly but not purely sacks: 2024 put 1,428 plays there against 1,392
sacks, the rest being passes a quarterback caught, 31 of them Taysom Hill.

`compute matchup` turns that table into the number feature 18 multiplies by: a
defense's trailing EPA allowed minus the league's over the same weeks. **Negative
is always a better defense**, for every position and play type. A difference
rather than a ratio, because EPA per play crosses zero. It emits a row for every
bucket the season contains for every week a defense played, not only the buckets
that came up that week, so a factor can always be looked up; a defense that has
never faced a bucket gets a row with NULLs rather than no row at all.

`compute tendencies` is the other half of the matchup and the only `compute`
that ranks nobody. It stores what a defense *does*: man rate, blitz rate, pass
rushers per snap, sack rate and QB hit rate, per week and over the last 3, last
5 and season to date. A man-heavy defense is not a worse defense, so there is no
league baseline here, unlike `compute matchup`. It reads nflverse directly
rather than a stored table, so it depends on no other command.

**This `man_rate` is not comparable to a published one.** Measured on 2024 the
league figure here is 48.5%, where Next Gen Stats and PFF both report nearer 30
to 35%: they chart to different definitions, the same situation as `yacoe`. Only
compare a man rate from this table to another from this table. What survives the
gap is the ordering, and the ordering is right: Minnesota tops blitz rate at
40.0%, Green Bay is the league's most zone-heavy at 32.1% man, and Denver leads
both man coverage at 61.1% and sacks at 8.8%.

Its three rates use three different denominators, because the feeds cover
different plays: man over `coverage_snaps`, blitz and rushers over
`rusher_snaps`, sacks and hits over `dropbacks`. They fail independently too.
Four team-weeks in 2024, all in week 7, have full coverage charting and no
pass-rusher counts at all; those rows keep their man and sack rates and carry
NULL only in the blitz columns. `coverage_snaps` is also the sample size and
runs from 14 to 63 across a team-week, so read it before trusting a single
week's rate.

**`weather` and `game_forecast` are different facts and must not be confused.**
`ingest weather` records the settled game-time condition after a game is played;
`ingest forecast` records what was expected beforehand. Migration 008 warns that
projecting a game with its own game-time wind leaks the result of the game being
projected, which is the failure features 11a, 13a and 14a carry direct tests
against. `compute environment` reads the forecast, never the reading.

`ingest forecast` uses Open-Meteo: free, no key, no account. Its window has two
edges and the command reports both: a game **beyond 16 days** has no forecast
yet, and a game **already played** never will, because the provider's series
starts today and its archive returns actuals, which `weather` already holds. One
request per stadium rather than per game, and novelty is decided by **content**,
so a re-run stores nothing when the weather has not moved.

Stadium coordinates come from `ingest stadiums`, which geocodes a maintained
`STADIUM_PLACES` map once into the `stadiums` table. **Place names, never
hand-typed coordinates**: nothing in nflverse publishes a latitude, Open-Meteo
resolves places but not venues, and the failure modes differ. A wrong place name
returns nothing or the wrong country and is visible; a wrong coordinate silently
returns the weather somewhere else. Measured: taking the geocoder's top hit puts
Levi's Stadium in Cuba and the Stade de France on Reunion, so the map carries a
country and, for every US entry, a state. **An unknown stadium is named in the
output, never skipped**, because the league adds venues most years; 40 are
covered across 2024 to 2026 and `GER00` and `MUN01` are the same Munich ground.

No weather coefficient lives anywhere in the pipeline. How much a 20mph wind
should cost a passing projection is feature 18's modelling choice; these
commands store conditions only.

`compute environment` is the market and pace half of the matchup, one row per
team per game. It needs `ingest market` and `compute tempo` to have run for the
season, and it is **driven by `games`, not by the market**: every game gets a
row and the market columns are NULL where no line was captured. Past weeks can
never have one, because historical odds are a paid tier, and feature 23's
backtest still wants their pace half. Measured on 2026: 544 rows, of which 28
carry a line (week 7, the only week captured) and 512 carry trailing pace (all
but week 1).

Its market columns are a **consensus**, the median across books at each book's
latest capture, not one row per book. The implied total is derived from the
consensus spread and total rather than taken as a third median, because three
independent medians over disagreeing books need not satisfy
`total / 2 - spread / 2`. A median also ignores a single stale book where a mean
would not. `books` records how many the consensus came from, and it is not
always nine: one 2026 week 7 game had eight.

Pace and PROE are trailing, strictly prior, and **volume-weighted rather than a
mean of weekly rates**. Baltimore's neutral-snap counts across six 2026 weeks
run from 7 to 37, so a mean would let a blowout weigh as much as a full game.
`pace_weeks` and `proe_weeks` record the sample behind each.

**There is no weather in `compute environment`, deliberately.** Migration 008
records that the stored reading is the settled game-time condition rather than a
pre-kickoff forecast, and using it as a projection input would leak the result
of the game being projected. Feature 14b adds a forecast source first; migration
023 repeats the warning.

**2026 cannot have routes or defensive tendencies.** nflverse participation data
stops at 2025, so for 2026 `ingest routes` fails outright, every `yprr` is NULL,
and `compute tendencies` has no input. `ingest depth` still fails on 2026 while
working on 2024: the current-season feed has a different column set. Neither is
repaired.

**`ingest injuries` now works on 2026.** The only column the current-season
feed was missing is `date_modified`; all 15 others match, and the status
vocabulary is identical. Since `report_at` is part of this table's key, those
rows are stamped with the ingest time and novelty is decided by **content**, the
rule `ingest market` and `ingest forecast` already follow: a designation that
has not moved since the latest stored report is not stored again. Without that,
every run would add a row per player per week, because `utc_now()` differs on
every run. Measured on 2026: a first run stored 640 rows (1,498 skipped as
non-skill players), and an immediate second run stored 0 and reported 640
unchanged.

**Nothing in the pipeline reads `injuries`, and the board is the only consumer.**
Feature 5 ingests injury reports and no `compute` step consumes them, the same
situation as `depth_charts`. So a projection is built as though every player
starts. The weekly board therefore **hides players the latest report rules
`Out`** by default, with an `Include players listed Out` toggle and a count of
what was hidden; `Doubtful` and `Questionable` are shown with a badge rather
than hidden, since they may well play. The injury join picks the row with the
largest `report_at` for that player and week, because designations move through
the week and an unqualified join would multiply a board row by every revision.
Measured on 2026 week 7: 12 of 697 rows hidden across 11 players, among them
Mike Evans, Rashee Rice, David Montgomery and Tyler Warren.

**Hiding him is not the same as modelling his absence.** The remaining
projections still assume he played, so the volume that should flow to his
backup never does: a ruled-out starter's team-mates are under-projected, and no
feature redistributes opportunity. The per-row panel says so on any row
carrying a designation. Redistribution is a real modelling feature, not a
filter, and is not built.

`compute usage` reads `weekly_actuals`, so re-run it after anything that writes
that table: `ingest weekly`, `ingest snaps`, `ingest redzone`, or `ingest
routes`. `compute efficiency` then reads `weekly_actuals` and takes `routes` from
`player_usage_weekly`, and `compute form` reads all three, so the order is
weekly, redzone and snaps, then usage, then efficiency, then form. Each is stale
until the one before it has run. `compute matchup` sits on its own chain of two:
`compute defense` first, then `compute matchup`. It takes no `--week`, for the
same reason `compute form` does not.

The two commands disagree on what to do about a missing prerequisite, on
purpose. `compute efficiency` refuses to run at all when the season has weekly
actuals but no usage rows, rather than filling every `yprr` with NULL and
reporting success. `compute form` only warns, naming the command to run, because
it predates this dependency and ten of its twelve efficiency rates read
`weekly_actuals` directly: without `compute efficiency` it loses catch rate over
expected and YAC over expected and nothing else.

`compute form` takes no `--week`: a week's form is built from every earlier week,
so the season is the unit.

`compute volume` is the first command that predicts rather than records. It
reads `weekly_actuals` and `games` only, so it needs no feature table and sits
outside the usage/efficiency/form chain.

**Its rows follow the schedule, not the results.** The row worth having is for
the week nobody has played yet, so an unplayed week gets an expectation built
from everything before it. Re-run it after each week to refresh the later ones.
A team on a bye has no game and so has no row, which is why 2024 has 570 rows
rather than 32 times 22.

**Week 1 is entirely NULL and that is the answer, not a bug.** Nobody has
played, so there is no team rate and no league rate either. Feature 30's
cross-season shrinkage is what would fill it.

**Passing volume and rushing volume want opposite treatment**, which is the
measurement the table exists to encode. On 2024 weeks 6 to 18, mean absolute
error per team-week:

| | own last 3 | own season | league mean | shipped |
| --- | --- | --- | --- | --- |
| targets | 6.186 | 5.913 | 5.720 | **5.667** |
| pass attempts | 6.502 | 6.177 | 5.949 | **5.890** |
| carries | 6.267 | 5.862 | 6.312 | **5.864** |

A team's passing volume is barely a team property: the league mean beats the
team's own season, so `PASS_OWN_WEIGHT` is 0.3. Rushing volume is one: there
the league mean is the worst of the four, so `RUSH_OWN_WEIGHT` is 0.8. That is
game script, not noise. Teams pass because they are behind, which belongs to
the game; they run because they choose to, which belongs to the offence.

`RUSH_OWN_WEIGHT` is deliberately not the measured argmin of 0.90: the rush
curve is flat from 0.7 to 1.0 while the pass curve moves eight times as much
across the same range, so one season's argmin is noise. Both weights are stored
as columns on every row, like `ewma_half_life` on `player_form_weekly`, so a
retune cannot leave stored rows disagreeing with the code that reads them.

Opponent adjustment was measured and rejected here: it made targets clearly
worse (5.667 to 6.021). Market inputs were left out because
`game_environment_weekly` exists for 2026 only, where six weeks of actuals is
no basis for fitting a weight. Feature 18 owns both.

**Feature 30 fills the one gap this table's week 1 left open: cross-season
shrinkage.** `exp_targets`/`exp_carries`/`exp_attempts` now blend a team's
in-season own rate with its full rate from the most recent **prior season on
file**, the weight `games_played / (games_played + k)` shifting from pure
prior-season at week 1 toward pure in-season as the year goes on.
`own_targets_pg`/`own_carries_pg`/`own_attempts_pg` keep their original,
pure in-season meaning unchanged; the blend sits between that and
`exp_targets`, never inside it. This needed `ingest weekly --season 2025`
run for the first time: `games` already had 2025's schedule, but
`weekly_actuals` did not, and "prior season" means nothing against data
never pulled.

**2024 is provably unchanged**, because this project has nothing before it:
`prior_season` is `NULL` on every 2024 row, and `blend()`'s existing
fallback (own a side is `None`, return the other) means `exp_targets`'s
formula there is identical to what it was before this feature existed.
**2026 week 1, previously entirely `NULL`, is now filled** from 2025 at
`cross_season_weight = 0.0` (pure prior season): 32 of 32 teams got a real
`exp_targets` for the first time.

Measured on 2026 weeks 1 to 5 (the only weeks with both a prior season and
games left to shrink), mean absolute error against actual team volume, 126
team-weeks:

| k | targets | carries | attempts |
| --- | --- | --- | --- |
| 8 | 5.8798 | 5.3017 | 6.1316 |
| 12 (argmin) | 5.8786 | 5.2954 | 6.1313 |
| 20 | 5.8790 | 5.2959 | 6.1304 |
| no shrinkage | 6.2589 | 5.9399 | 6.4524 |

Shrinkage beat no shrinkage for every quantity, by a wide margin for targets
and carries. `targets` and `carries` show a real, if shallow, interior
minimum near k=12; `attempts` is nearly flat across the whole range tried.
One shared `CROSS_SEASON_K = 10.0` ships for all three rather than three
separately fit constants: a single season is not enough evidence to trust
three noisy per-quantity optima, and all three cluster near this value
regardless.

`compute opportunity` belongs after `compute volume`, the only table it reads
besides `weekly_actuals`, and has no dependency on `compute usage`, `compute
form`, or `compute efficiency`. It refuses to run before `compute volume` has,
naming that command, the same guard `compute efficiency` uses for `compute
usage`.

**It has no roster source, on purpose.** A player's row for week N exists only
if he has at least one game this season before week N and his
most-recent-as-of-week-N team has a game in week N. `depth_charts` would
normally supply a roster, but it fails outright on 2026, the season this has
to run against, so nothing here depends on it. The consequence is explicit: a
rookie's or new signing's debut week gets no row, and an in-season trade shows
up only from his first game under the new team onward, never proactively.

**Targets, carries and attempts are a blend; routes is not.** Each of the
first three is `weight * own_pg + (1 - weight) * (team_exp * share)`, own_pg
being his trailing per-game average and share his trailing share of his
team's same quantity. `exp_routes` is always `own_routes_pg`: feature 15a
left team dropbacks unprojected, since the only source stops publishing after
2025, and nothing here invents a substitute.

**Unlike `team_volume_weekly`, the two sides mostly agree at the player
level.** Measured on 2024 weeks 6 to 18, mean absolute error per player-week
over the 4,761 rows where both sides were available:

| weight | targets | carries | attempts |
| --- | --- | --- | --- |
| 0.0 | 1.3358 | 1.0858 | 0.8285 |
| 0.3 | 1.3338 | 1.0837 | 0.8286 |
| 0.5 | 1.3336 | 1.0831 | 0.8311 |
| 1.0 | 1.3385 | 1.0840 | 0.8425 |

Every curve is close to flat, because a team's own expectation is itself
built from the same recent weeks a player's share is, so the two signals
largely agree instead of pulling apart the way team-level pass and rush did.
Argmins were 0.4, 0.5 and 0.1, each inside a flat band rather than a sharp
minimum, so `TARGETS_OWN_WEIGHT` and `CARRIES_OWN_WEIGHT` ship at the round
0.5 and `ATTEMPTS_OWN_WEIGHT` at the round 0.2, the "round number inside the
flat region" judgement call `RUSH_OWN_WEIGHT` already made, rather than one
season's argmin.

`compute expected-efficiency` reuses `player_opportunity_weekly`'s row set
(feature 15b) rather than re-deriving which (player, week) pairs are worth
projecting a second time, so it belongs after `compute opportunity` and
refuses to run before that table is filled for the season.

**It shrinks a rate, not a count, which is why it blends toward the league
rate at the player's position rather than toward a team-level figure.** A
player's own trailing yards per target, catch rate, yards per carry and yards
per attempt are each blended against the league rate among every player at the
same position over the same strictly-prior weeks: a RB's catch rate and a
WR's catch rate are not draws from the same distribution, so pooling across
positions would be the wrong baseline.

**Unlike the volume tables, every rate here has a real minimum, not a flat
curve.** Measured on 2024 weeks 6 to 18, mean absolute error per player-week
against the actual realized rate that week:

| weight | yards/target | catch rate | yards/carry | yards/attempt |
| --- | --- | --- | --- | --- |
| 0.0 | 4.2317 | 0.2484 | 2.4821 | 1.8591 |
| 0.3 | 4.2063 | 0.2463 | 2.4310 | 1.8307 |
| argmin | 4.2036 @ 0.2 | 0.2461 @ 0.4 | 2.4310 @ 0.3 | 1.8307 @ 0.3 |
| 1.0 | 4.5190 | 0.2514 | 2.6567 | 2.0670 |

Leaning entirely on a player's own trailing rate is the worst choice at every
stat, and blending beats the position baseline alone too, by a smaller but
real margin. All four argmins are already round numbers in 0.2 to 0.4, so
`YARDS_PER_TARGET_OWN_WEIGHT` (0.2), `CATCH_RATE_OWN_WEIGHT` (0.4),
`YARDS_PER_CARRY_OWN_WEIGHT` (0.3) and `YARDS_PER_ATTEMPT_OWN_WEIGHT` (0.3)
ship as measured, with no "round number in a flat region" compromise needed.

Each rate's sample size is tracked separately from `games_played`, as
`receiving_opportunities`, `rushing_opportunities` and `passing_opportunities`:
a player can have ten prior games and a yards-per-carry built from one of
them, if the other nine were pass plays only. Read the opportunity count
before trusting the rate, the same caveat `player_form_weekly.ryoe_games_l3`
carries for rush yards over expected.

`compute touchdowns` is a separate model from `compute expected-efficiency`,
on purpose: a player scores 0, 1 or rarely 2 touchdowns in a game, a shape a
Poisson distribution fits far better than the continuous yardage rates the
efficiency table blends. It reuses `player_opportunity_weekly`'s row set and
its `exp_targets`/`exp_carries` the same way `compute expected-efficiency`
does, so it belongs after `compute opportunity` and refuses to run before
that table is filled.

**There is no red-zone volume projection here, deliberately.** `red_zone_touches`
is a stronger scoring signal than total volume, but no feature projects
expected red-zone touches: feature 15b stops at targets, carries, attempts
and routes. Building that whole second volume pipeline for one feature would
be exactly the unmeasured scope creep features 15a and 15b both declined, so
`exp_rushing_tds` and `exp_receiving_tds` multiply a TD rate by the volume
that already exists. A red-zone-touch-share version is a retune candidate for
feature 30 or 31.

**Shrinking a touchdown rate toward the position is the opposite finding from
the yardage rates.** Measured on 2024 weeks 6 to 18, mean absolute error per
player-week against the actual realized rate that week:

| weight | rushing TD rate | receiving TD rate |
| --- | --- | --- |
| 0.0 | 0.05168 | 0.07597 |
| 0.8 | 0.04965 | 0.07510 |
| argmin | 0.04929 @ 1.0 | 0.07509 @ 0.9 |
| 1.0 | 0.04929 | 0.07510 |

Both curves improve monotonically with the own-weight, where the yardage
rates in `compute expected-efficiency` clearly favored the position. A
boundary argmin from one season's grid is the textbook overfitting signal,
so neither weight ships at the literal edge: `RUSHING_TD_RATE_OWN_WEIGHT` and
`RECEIVING_TD_RATE_OWN_WEIGHT` both ship at the round 0.8, inside each curve's
flat high-weight plateau, the same judgement `RUSH_OWN_WEIGHT` makes in
`team_volume_weekly`. A touchdown role (goal-line back, slot-fade target)
likely varies more within a position than yardage efficiency does, so pooling
the position washes out exactly the signal that matters here.

`exp_touchdowns` (the sum of both phases) reproduced an end-to-end MAE of
0.267 against actual combined touchdowns that week, over the same 4,761 rows.
`anytime_td_prob` is `1 - exp(-exp_touchdowns)`, the standard Poisson tail
probability of at least one touchdown, using only the standard library's
`math.exp`; it is `None` whenever `exp_touchdowns` is, never backfilled with a
guess.

`compute matchup-adjustment` stops at the multiplier rather than applying it:
the opportunity-times-efficiency baseline it would multiply does not exist
until feature 19 builds it, which is also where these multipliers get spent.
It reuses `player_opportunity_weekly`'s row set and refuses to run before
that table is filled, the same dependency `compute expected-efficiency` and
`compute touchdowns` have. It also reads `team_matchup_weekly` (feature 13a)
and `game_environment_weekly` (feature 14a) for the opponent's defensive
matchup and the game's pace, so both need to have been computed for the
season; **`compute environment` had only ever been run for 2026** before this
feature needed it for 2024 too, which is an operational gap, not a structural
one, since the command already works for any season.

**Every multiplier is centered at 1.0** (`1 + k * factor`), so a league-average
matchup or league-average pace changes nothing. Measured on 2024 weeks 6 to
18, mean absolute error per player-week against actual yardage, baselined on
opportunity times efficiency:

| k or m | pass matchup | rush matchup | environment |
| --- | --- | --- | --- |
| 0.0 | 15.5468 | 12.9706 | 18.6523 |
| 0.5 | 15.6223 | 12.9300 | 18.6650 |
| 3.0 | 17.5630 | 14.8734 | 18.8334 |

**Pass matchup and environment (pace) were measured and rejected**, the same
honest outcome feature 15a found measuring opponent adjustment on team
volume: both get monotonically worse as the constant rises away from zero, so
`PASS_MATCHUP_K` and `ENVIRONMENT_M` ship at 0.0, meaning no adjustment beat
any adjustment tried. **Rush matchup is different**: 0.5 is a genuine interior
minimum, not a boundary artifact, so `RUSH_MATCHUP_K` ships at the measured
0.5. A `NULL` multiplier (a defense's first time facing a position/play-type,
or a week with no trailing pace) is never defaulted to neutral here; that
substitution, if wanted, is feature 19's decision to make.

This table's own code has no trailing window of its own to leak across, since
`team_matchup_weekly` and `game_environment_weekly` are already strictly prior
by the time this reads them; its correctness check instead corrupts a stored
matchup row directly and confirms the change lands only on the matching
(opponent, week, position, play type) and never an adjacent week for the same
opponent.

`compute projection` assembles one raw projected value per player per week
per stat type from four tables already built, with no new weight fitted: it
is where "v1 weights set from domain research rather than learned"
(`project-overview.md`) got spent, by features 15 through 18, not a fresh
decision made here. It refuses to run before `compute opportunity`,
`compute expected-efficiency`, `compute touchdowns` and
`compute matchup-adjustment` have all run for the season.

**Four stat types are a product; `touchdowns` is not.** `receiving_yards`,
`receptions`, `rushing_yards` and `passing_yards` each multiply an
opportunity count (feature 15b) by an efficiency rate (feature 16) by the
matchup and environment multipliers (feature 18), with a `NULL` multiplier
substituted as neutral (1.0) here and only here, which is the decision
feature 18 explicitly left to its consumer. `touchdowns` is feature 17's
`anytime_td_prob`, copied through undecorated: feature 7b's anytime-touchdown
market prices a probability against a fixed 0.5 line, and no
matchup/environment multiplier was ever measured against a probability, only
against yards. `matchup_multiplier_used` and `environment_multiplier_used`
record what was actually multiplied in, `NULL` for `touchdowns` since none
applies, so a row's own arithmetic never needs the substitution rule
re-derived from a second table.

**No position gating anywhere**, the same convention `compute volume` and
`compute usage` already follow: a `passing_yards` row for a WR who has never
thrown a pass is `NULL` on its own, because his `exp_yards_per_attempt` has
no prior data to be built from, not because this command excluded him.

Measured end to end on 2024 weeks 6 to 18, 23,805 player-week-stat rows:

| stat type | n | MAE (or Brier) | mean actual (or base rate) |
| --- | --- | --- | --- |
| receiving_yards | 4,761 | 13.038 | 19.088 |
| receptions | 4,761 | 1.040 | 1.739 |
| rushing_yards | 4,761 | 6.327 | 9.618 |
| passing_yards | 3,313 | 9.397 | 27.133 |
| touchdowns | 4,761 | Brier 0.1250 | base rate 0.169 (base-rate-only Brier 0.1405) |

`touchdowns` is scored as a Brier score (mean squared error of the
probability against 0 or 1, whether a touchdown actually occurred) rather
than MAE, since `raw_projection` there is a probability, not a count; beating
the base-rate-only Brier score (0.1250 against 0.1405) confirms the model
carries real signal beyond "always predict the league average rate."

This feature's own code also has no trailing window to leak across, the same
situation as `compute matchup-adjustment`: it is a join and a multiply over
tables that are each already strictly prior. Its correctness check corrupted
a player's stored `exp_targets` in `player_opportunity_weekly` for one week on
a scratch copy and confirmed `receiving_yards` moved for that exact week
(0.0 to 300.0) while the following week's row, built from a different stored
row, did not move at all.

`compute generate-projections` is the first command that writes `projections`,
exactly as `project-overview.md` locks that table: a surrogate `id` key, not
the composite `(player, season, week, ...)` key every table since feature 15a
has used, because this table accumulates a history rather than holding one
current row per key. It refuses to run before `compute projection` has, and
copies `raw_projection` straight across as `projected_value`, stamped with a
`model_version` code constant (`"v1"`). `market_line`, `prop_line_id`, `edge`
and `confidence` are always `NULL` here: matching a market line and computing
the edge is feature 21's job, confidence is feature 26's, and filling either
in this loader would cross a boundary the build plan itself draws.

**Content-based novelty, the same rule `ingest market` and `ingest forecast`
already follow.** A re-run inserts a new row only when `projected_value`
actually changed since the latest stored row for that player/week/stat_type/
model_version; an unchanged re-run stores nothing. Without this, feature 25's
weekly refresh would duplicate the whole table on every run that found
nothing new, the exact mistake feature 7a made once already with 433 rows.
Measured on 2024: the first run stored 42,560 rows (every
`player_raw_projection_weekly` row with a non-`NULL` `raw_projection`, out of
45,970 total); an immediate second run stored 0.

Proven on a scratch copy: inflating one player's week-12 targets and
receiving yards, then recomputing `compute opportunity` through
`compute generate-projections`, left week 12's own row unchanged (append-only
history means even its own stat type still shows exactly one row, since
nothing about week 12's inputs changed from week 12's own perspective) while
weeks 13 and 14, built from a now-different week 12, each gained a second row
with a new `generated_at` and a materially different `projected_value`
(33.62 to 119.06; 42.46 to 110.22). The real database was confirmed untouched
afterward.

`compute edge` writes `market_line`, `prop_line_id` and `edge` onto existing
`projections` rows, the three columns feature 20 left `NULL` for exactly this
command to fill. It is the one command in this pipeline that updates rows in
place rather than inserting or upserting, and it is still compatible with
feature 20's append-only design: `projected_value` and `generated_at`, the
row's identity, never change here, and a row already matched
(`market_line IS NOT NULL`) is never revisited, so a later, newer capture
never retroactively changes what an earlier projection was scored against.

**The match is temporal, not just by key.** For a given (player, season,
week, stat_type), the preferred match is the `prop_lines` row with the latest
`captured_at` at or before the projection's own `generated_at`, so a
projection generated Tuesday is not scored against a Thursday line when a
Tuesday one exists. This is the same strictly-prior instinct every earlier
feature applies to weeks, extended to a second clock: the order two
independent processes actually ran in. Ties at the same instant break on
`prop_lines.id`, since there is no preferred-book concept anywhere in this
project yet.

**That rule alone deadlocked against feature 20's content-based novelty, so
there is a documented fallback.** Books post player props game by game as
kickoff nears, so a capture normally lands *after* the week's projections were
generated. Feature 20 then stores no new projection row, because no
`projected_value` changed, and the new lines have no row recent enough to see
them. Measured on 2026 week 7: a capture of 3,701 line rows matched **0**
projections, and `generate-projections` correctly stored 0 new rows. A
projection with no capture at or before it therefore falls back to the
**earliest** capture after it. Earliest, not latest, for two reasons: it is the
least future information that still produces a match, and it is stable, where
"the latest" would keep moving as further captures arrived and make the answer
depend on when the command happened to run.

The guarantee this protects is unchanged, because an already-matched row
(`market_line IS NOT NULL`) is still never revisited: a later capture cannot
retroactively change what an earlier projection was scored against. Whether a
row took the fallback needs **no new column**; it is
`prop_lines.captured_at > projections.generated_at` through `prop_line_id`, and
the command reports the count so a run leaning on it is not silent. Features 27
and 28 should treat those rows as not strictly prior. Re-measured on 2026 week
7 after a full-slate capture: 697 rows matched, 629 of them by fallback, 372
players across 14 of 14 games, up from 68 rows and 23 players across 2 games.

A `NULL` line is skipped as a candidate rather than blocking the match, since
a NULL carries no number to beat. Previously a NULL at the latest prior capture
discarded the projection entirely.

**`--reprice` is the one way to re-score an already-matched row**, and it is
opt-in because it discards what that projection was measured against. Without
it a fresh props capture cannot reach the board at all: every matched row keeps
the line it was first matched to, so a new capture only reaches rows that were
never matched. With it, matched rows in scope are cleared and re-matched
against the newest capture available.

Two guards. It only touches projections whose **game has not kicked off**,
because a line for a played game is history and rewriting it would also
desynchronise `backtest_results.beat_line`, which is derived from
`market_line`; a projection whose game cannot be resolved through
`player_matchup_environment_weekly` is left alone rather than guessed at. And
it clears `confidence` along with the `edge` that confidence was derived from,
rather than leaving a number describing a line the row no longer points at, so
the output names `compute confidence` to re-run. Verified on a 2026 week 7
scratch copy: 1,224 rows repriced, the 123 belonging to the already-played
NE @ CHI left untouched with their confidence intact.

**Repricing takes the newest capture, not the earliest after generation.** The
normal path prefers the least future information, which on a reprice is the
stale line the row was already matched to. Shipped wrong first and caught on
2026 week 8: a reprice against a capture taken minutes before kickoff re-picked
the 3-day-old lines for **222 of 299** still-to-play rows, because both captures
post-dated generation and the earliest-after rule chose the older one. With the
fix, 280 of 299 took the fresh capture, the remaining 19 being player/stats the
new capture had no line for at all. `was_later` is still reported honestly, so a
repriced row is correctly flagged as not strictly prior.

The mid-week-to-kickoff sequence is therefore:

```
uv run statify ingest props --season <y> --week <n>     # spends credits
uv run statify compute edge --season <y> --week <n> --reprice
uv run statify compute confidence --season <y> --week <n>
```

Regenerating projections first is an alternative that needs no flag, because a
new generation carries a fresh `generated_at` and matches the new capture as
genuinely prior; but feature 20's content-based novelty only stores a new row
when `projected_value` actually changed, so that path is not reliable when no
upstream data has moved.

**The projection has no injury input at all**, which matters most in exactly
this window. Nothing in the pipeline reads the `injuries` table: feature 5
ingests injury reports and no `compute` step consumes them, the same situation
as `depth_charts`. For 2026 the table is empty anyway, since the current-season
feed has a different column set and `ingest injuries` fails outright. A player
ruled out an hour ago still projects at full volume, and the market will have
moved where the model cannot. Treat a large edge on a skill player as a prompt
to check his status by hand.

**`BOOK_PREFERENCE` decides which book's line is used: DraftKings, then
FanDuel.** This is the project's first preferred-book concept. Until it existed
the tie between books capturing at the same instant broke on `prop_lines.id`,
which is arbitrary, and on 2026 week 7 that handed **490 of 697** board rows to
bovada and the rest across five books.

Capture time is still settled first; the book only breaks a tie within one
instant. So an earlier valid FanDuel line beats a later DraftKings one, exactly
as the temporal rule requires, and `best_book` only chooses among the lines
sharing the winning `captured_at`. Within one book the tie still breaks on id,
so the choice stays deterministic.

**It filters which line is used, not which are captured.** `ingest props` still
stores every book, because the Odds API charges per market and event rather
than per book, so narrowing here saves no credits, and the other books stay
available as history and as the input a consensus feature would need.
Restricting costs almost no coverage: measured on 2026 week 7, 690 of 720
player/stat keys still have a line from one of the two, and the board went from
697 rows to 669 (648 DraftKings, 8 FanDuel at the latest generation).

Applying it to a week already matched needed an explicit one-off clear of
week 7's `market_line`/`prop_line_id`/`edge`/`confidence`, because `compute
edge` never revisits a matched row and `--reprice` deliberately refuses a game
that has kicked off, which 13 of week 7's 14 were. `compute backtest` and
`compute accuracy` were re-run after, since `beat_line` is derived from
`market_line`. The same explicit route the touchdown pricing change used.

**No consensus across books.** `team_market_data` and
`game_environment_weekly` compute a median across books for team-level
lines; nothing here does that for player props, matching the locked
`projections` schema's single `prop_line_id`. One capture from one preferred
book, temporally correct, is the whole scope; a consensus version is a retune
candidate.

**`touchdowns` is measured against the book's price, not the 0.5 line.** The
posted 0.5 is not the market's opinion; it only encodes "at least one". Scoring
a probability against it measured every player against a coin flip and
flattered exactly the players books already price as likely. So `market_line`
for `touchdowns` stores the probability implied by `prop_lines.over_odds`
(`-odds / (-odds + 100)` for a favourite, `100 / (odds + 100)` for an
underdog), and `edge = projected_value - market_line` stays literally true in
probability units. The 0.5 is still recoverable through `prop_line_id`. A
touchdowns row with no `over_odds` is not matched at all, rather than falling
back to 0.5.

Measured on 2026 week 7: Jahmyr Gibbs went from the board's **best** touchdown
edge at +29.8 points against 0.5 to **+3.6** against the -320 the book quoted,
and Christian McCaffrey flipped from +9.6 to **-11.9**. All 372 rows reproduce
the arithmetic exactly, and the other four stat types still match
`prop_lines.line` to the last digit. One row legitimately keeps a 0.500 market
line: Quinshon Judkins at +100.

**The book's margin is left in.** A two-way market could be de-vigged against
its own other side, but anytime touchdown has none, since books post no `No`
price and `under_odds` is NULL throughout. Rather than invent a vig constant,
the figure stays as quoted, which biases every touchdown edge slightly
negative. Same discipline as the pipeline holding no weather coefficient.
De-vigging is a retune candidate.

**This change surfaced, rather than caused, a hole in feature 17.** The new
top touchdown edges are thin-sample artifacts: Teagan Quitoriano projects at
52.8% against the book's 4.3% because he caught 2 targets in week 5 and both
were touchdowns, a 1.0 TD-per-target rate that `RECEIVING_TD_RATE_OWN_WEIGHT`
of 0.8 barely shrinks. Jawhar Jordan has exactly 1 prior game. `compute
touchdowns` has no minimum-opportunity floor, which is the real cost of that
own-weight shipping so high. A floor is a retune candidate; the board's own
per-row panel flags the sample in the meantime.

**2024 has no `prop_lines` rows at all** (historical odds are a paid tier),
and 2026 week 1 has lines but no matching projections (week 1 is entirely
`NULL` per feature 15a's rule), so 2026 week 7 is the only place this could
be measured against real data: 68 rows matched across all five stat types,
reproducing `edge = projected_value - market_line` exactly on every one,
including `touchdowns`, where the arithmetic is probability minus the fixed
0.5 line (one row: projected 0.0147, edge -0.4853) rather than a yardage
difference.

`compute backtest` writes `backtest_results`, keyed by `projection_id` (the
surrogate key from `projections`, not a player/week/stat_type composite): a
player/week/stat can have more than one generation, and every generation
that reached a played week gets its own backtest row, never deduplicated to
the latest one, since how a guess ages between generations is feature 29's
question. It upserts rather than appends, unlike `projections` itself:
`projection_id` already identifies one specific generation, so recomputing
in place when `weekly_actuals` is corrected does not threaten any history.

**`actual_value` for `touchdowns` is 0 or 1, not a count**, matching
`anytime_td_prob`'s own probability scale so `error` stays a probability
residual rather than mixing units. Every other stat type reads the matching
`weekly_actuals` column directly.

**`beat_line` is a three-way value, not forced into 0 or 1.** It is `1` when
the projection's side (the sign of `edge`) matches the actual's side (the
sign of `actual_value - market_line`), `0` when it does not, and `NULL` when
there is no line to have taken a side of or either side landed exactly on
the line, an honest push rather than a coin flip.

**`beat_line` is `NULL` on every row this feature has produced so far**, for
the same reason `compute edge` could only be measured on one week: no season
in this project currently has both a played week and a matched market line
for the same week. 2024 has no `prop_lines` at all; 2026 week 7, the only
week with real market data, had not been played yet when this was built.
Measured on 2024 (every stat type, full season), mean absolute error between
`actual_value` and `projected_value`:

| stat type | n | MAE |
| --- | --- | --- |
| receiving_yards | 6,545 | 13.190 |
| receptions | 6,545 | 1.065 |
| rushing_yards | 6,457 | 6.587 |
| passing_yards | 3,993 | 10.347 |
| touchdowns | 6,457 | 0.225 |

A week not yet played gets no row at all, proven directly: 2026 week 7
(unplayed as of this build) produced 0 backtest rows while weeks 1-6
(already played) produced 7,805.

`compute accuracy` aggregates `backtest_results` into `model_error_weekly`,
one row per `(season, week, stat_type, model_version)`: sample size, MAE,
RMSE, and the `beat_line` hit rate. No table for this is locked in
`project-overview.md`, unlike every table since feature 15b; it was designed
fresh, stored per week rather than only per season because feature 29's
"running accuracy report showing performance trend over time" needs a row
per week to trend across. It recomputes in place (upsert) rather than
appending, the shape every `compute` table in this project takes except
`projections` itself.

**`beat_line_rate`'s denominator is `beat_line_n`, never `n`.** A push
(`backtest_results.beat_line IS NULL`) is neither a hit nor a miss, and
averaging it in as a 0 would understate the rate exactly where the market
and the model agreed to the point of a tie. A group with no non-`NULL`
`beat_line` rows gets `beat_line_rate = NULL`, not a division by zero or a
fabricated 0. On 2024, every row's `beat_line_rate` is `NULL`, the same
reason `compute edge` and `compute backtest` are both data-starved there:
no `prop_lines` exist for that season at all.

A spot-checked 2024 row (week 2, `receiving_yards`, n=368) reproduced
exactly from an independent recomputation against the underlying
`backtest_results` rows: MAE 14.8218, RMSE 24.4533, matching to the last
stored digit.

`statify refresh --season <year> [--week <n>]` is the whole pipeline in one
command: every `ingest` and `compute` step from this section, in the
dependency order this file has been documenting one command at a time since
feature 2, run through the same `cli.main` entry point each individual
command already goes through. A failing step is caught and reported rather
than raised, which is not optional: `ingest depth`, `ingest injuries`,
`ingest routes` and `compute tendencies` all genuinely fail on 2026 (real
exceptions confirmed directly: two different `polars.exceptions
.ColumnNotFoundError`s and two `nflverse participation pull failed: Season
must be between 2016 and 2025`), and a refresh that aborted on the first of
those would never reach anything after it.

**`redzone` runs after `snaps`, not before**, correcting what otherwise
reads as a contradiction in this file: the ingest order list above says
"weekly, redzone, ngs, snaps," but the specific note under `ingest snaps`
says `redzone` must run after it, because `snaps` inserts rows for players
who took snaps but recorded no stat, which `redzone` then needs to already
exist in order to fill their red zone touches. The specific note is the one
`refresh` follows.

**`ingest props` is deliberately excluded**, along with `ingest teams` and
`ingest stadiums`. Props spends metered, budget-constrained Odds API
credits, the free tier's binding constraint by this file's own extensive
accounting; "mid-week, then again near kickoff" is a human-timed spending
decision, not something a refresh should make silently on every run. Teams
and stadiums are static reference data set up once. `ingest market` stays
in, at its documented 2-credits-for-the-whole-slate cost, since `refresh`'s
real use is the current season, where that call is meaningful.

**`ingest market` always hits the live board, regardless of season asked
for**, which is worth knowing before testing `refresh` against a past
season: a non-`--dry-run` call against, say, 2024 still fetches the
*current* real-world slate (2026's games as of this writing), resolves zero
of them to a 2024 game, and still spends the full 2 credits for nothing.
This cost a real, if small, 2 credits during this feature's own build,
testing the full orchestration against 2024 out of habit from every other
feature's free historical test case. `--dry-run` on `ingest market` itself
costs nothing and is the safer way to test `refresh`'s wiring without
spending against a season that can never resolve.

`compute confidence` is the last MVP feature. It fills `projections.confidence`,
locked since feature 20 and `NULL` on every row until now, by converting each
projection's `edge` and the player's own week-to-week volatility on that
stat into a 0.5-to-1.0 reading: 0.5 is a coin flip, approaching 1.0 means
the edge is large relative to how much that player's own number normally
moves. It refuses to run before `compute edge` has, since there is nothing
to be confident about without one.

**Every stat type uses the standard normal CDF; only the denominator
differs.** `confidence = Phi(|edge| / own_stddev)` for `receiving_yards`,
`receptions`, `rushing_yards` and `passing_yards`, using only the standard
library's `math.erf`, the same `math`-only discipline `compute touchdowns`
used for its Poisson tail. `own_stddev` is a new table,
`player_variance_weekly`, a player's sample standard deviation on that stat
over his strictly-prior games this season, requiring at least 2 prior games
(one game gives a trivial 0, which would read as perfect certainty rather
than what one game actually tells you). `touchdowns` divides instead by
`sqrt(p * (1 - p))`, the standard deviation of the 0/1 outcome itself, which
is the Bernoulli analogue of a player's week-to-week stddev and needs no
stored column, since a touchdown's volatility is a function of its
probability.

**That replaced `max(p, 1 - p)`, which came loose when the touchdown edge
changed.** Distance from a coin flip was the right answer only while
`edge = p - 0.5`, which made the two the same quantity up to a constant
(`0.5 + |edge|`). Once `compute edge` started measuring against the book's
implied probability, a coin flip stopped being the thing beaten, and the old
formula read **0.80** on a Jahmyr Gibbs row whose edge was **+0.036**: it was
reporting how likely he was to score, which the book knew too, rather than how
much the model disagreed with the price. He now reads **0.536**. Confidence
still carries no sample-size term, which is a separate retune candidate.

**Driven by the projections that need scoring, not by weeks a player has
played.** An early version computed variance by walking a player's own
history of played weeks, which silently never reached the one week that
matters: the unplayed week a real projection exists for. Fixed before
shipping; `player_variance_weekly` rows are only ever built for a
(player, week, stat_type) some projection actually needs scored.

Measured on 2026 week 7 after a full-slate props capture: 645 of 697 edged
projections got a confidence value, the rest having fewer than 2 prior games
to measure a standard deviation from. A spot-checked `passing_yards` row
reproduced exactly (edge 13.309, stddev 42.851, confidence 0.6219), as did
every one of the 372 `touchdowns` rows against an independent recomputation
of `Phi(|edge| / sqrt(p * (1 - p)))`.

**Scratch-copy probes must not copy `data/statify.db` with `cp`.** The
database runs in WAL mode, so recent commits live in `statify.db-wal` and a
copy of the main file alone is a stale snapshot. This bit during this work: a
`cp` copy reported migration 037, no `teams.logo_url` and 1,460 players
against the live 1,463, and the probe silently tested a day-old database. Use
`VACUUM INTO`, which writes one consistent file including WAL content, and
point a command at it with `STATIFY_DB_PATH`.

`compute regression` is the first feature to fit several weights jointly
rather than one at a time by grid sweep: Ridge and Lasso, per stat type (not
`touchdowns`, whose Poisson structure is not a linear regression target),
predicting `actual_value` from `baseline_value` and its interaction with
`(matchup_multiplier_used - 1)` and `(environment_multiplier_used - 1)`,
trained on 2024's regular season (weeks 2-18) and evaluated on the playoffs
(weeks 19-22), a genuinely held-out temporal split the training data never
sees. `scikit-learn` is this feature's one new dependency.

**The learned model did not beat `v1`'s hand-set weights, and it mostly
re-derived the same answer feature 18's one-weight-at-a-time grid sweep
already found.** Ridge won over Lasso for all four stat types. Measured test
MAE against `v1`'s on the same held-out weeks:

| stat type | Ridge test MAE | v1 MAE | matchup_coef | environment_coef |
| --- | --- | --- | --- | --- |
| receiving_yards | 14.1401 | 13.8927 | 0.0 | 0.0 |
| receptions | 1.0305 | 1.0111 | 0.0 | 0.0 |
| rushing_yards | 6.8646 | 6.7262 | 0.1094 | 0.0 |
| passing_yards | 8.2163 | 6.5993 | 0.0 | 0.0 |

Three of four stat types learned a matchup coefficient of exactly 0.0,
independently confirming `PASS_MATCHUP_K = 0.0` and `ENVIRONMENT_M = 0.0`
from feature 18's own grid sweep; `rushing_yards` learned a small nonzero
coefficient, echoing that feature's one real, nonzero finding
(`RUSH_MATCHUP_K = 0.5`) by a completely different method. `v1` still won on
held-out error everywhere, plausibly because it has those near-zero weights
fixed at exactly 0 rather than estimated from noisy data the way Ridge must.
This is a measured-and-rejected result in the same honest tradition as
feature 15a's opponent adjustment and feature 18's own pass-matchup finding,
not a failure to hide: the live pipeline still runs on `v1`, unchanged.

`compute boosted` is the last build-plan item: a gradient-boosted tree
(`XGBRegressor`) per stat type, the same historical data and the same
held-out temporal split (2024 weeks 2-18 train, 19-22 test) feature 31 used,
but fed the three **raw** features directly rather than feature 31's
hand-built interaction terms, since a tree model finds interactions on its
own. `xgboost` and `shap` are this feature's new dependencies.

**A third, independent confirmation of the same finding**, this time by
feature importance and SHAP value rather than a fitted coefficient. Measured
test MAE, three ways, on the same held-out weeks:

| stat type | XGBoost | Ridge (31) | v1 | importance: baseline / matchup / env |
| --- | --- | --- | --- | --- |
| receiving_yards | 14.0819 | 14.1401 | 13.8927 | 1.00 / 0.00 / 0.00 |
| receptions | 1.0288 | 1.0305 | 1.0111 | 1.00 / 0.00 / 0.00 |
| rushing_yards | 6.7383 | 6.8646 | 6.7262 | 0.94 / 0.06 / 0.00 |
| passing_yards | 9.4451 | 8.2163 | 6.5993 | 1.00 / 0.00 / 0.00 |

**`v1` won on held-out error for every stat type, against both learned
model families.** XGBoost edged out Ridge on three of four (not
`passing_yards`, where both learned models did markedly worse than `v1`,
plausibly the smallest sample of the four). `environment_multiplier`
carries exactly zero importance for every stat type; `matchup_multiplier`
only matters for `rushing_yards`, and only slightly, the same shape the
grid sweep and the Ridge coefficients both already found. Three different
methods (a 1-D grid sweep, joint linear regression, and now a nonlinear
tree ensemble with SHAP) converged on the same qualitative answer: hand-set
`v1` already uses the real signal here, and there was not more to find.

One real bug caught before trusting the stored numbers: SHAP values come
back as numpy scalars, and `sqlite3` silently stores a numpy float as raw
bytes rather than a `REAL` unless it is cast to a native Python `float`
first. The gain-based `feature_importances_` happened to already go through
`.tolist()`, which masked the same risk there.

`compute` reads play-by-play and the tables the ingest commands filled, so run
the relevant `ingest` commands for a season first.

**nflverse pulls are cached on disk for 24 hours.** `statify/sources/nflverse.py`
sets `cache_mode = filesystem`, because nflreadpy's default caches in memory
only and every statify command is its own process: without this, each `compute`
re-downloaded the whole play-by-play parquet, and a GitHub outage stopped all
work. Measured on 2024, `compute defense` takes about 3.6s cold and 1.2s warm,
and a warm run completes with the network unreachable.

Two things follow from that:

- **A mid-week re-pull may serve yesterday's data.** Injuries, depth charts and
  rosters change daily, and the intended workflow runs once mid-week and again
  near kickoff. Force a fresh download when it matters:
  `NFLREADPY_CACHE=off uv run statify ingest injuries --season <year> --week <n>`.
  Setting `NFLREADPY_CACHE` to anything non-empty also stops the project
  overriding it, so `filesystem`, `memory` and `off` all behave as documented.
- **The cache is not where it says it is**, on the Microsoft Store build of
  Python. nflreadpy reports `%LOCALAPPDATA%\nflreadpy\nflreadpy\Cache`, but Store
  Python virtualizes writes, so the parquet files actually land under
  `%LOCALAPPDATA%\Packages\PythonSoftwareFoundation.Python.3.13_<id>\LocalCache\Local\nflreadpy\...`.
  Ask Python for `nflreadpy.config.get_config().cache_dir` and call `.resolve()`
  on it rather than trusting the printed path.

`uv run pytest` (from `pipeline/`) is the test command, so the testing gate in
`blueprint/context/coding-standards.md` is on: a step that adds pure logic ships a
passing test in the same diff. It covers the Python pipeline only; the Next.js app
has no runner, and UI work still rides on build output and observed behavior.

There is no combined `Verify` command and no automatic GitHub checks. Until one
exists, `uv run pytest` plus `npm run build` and `npm run lint` are the automated
evidence for a change.

## Deployment

The site is a **static export on GitHub Pages**, rebuilt by
`.github/workflows/site.yml`: https://ashrity.github.io/statify/. `next build`
renders every page from `data/statify.db` and writes plain files to `out/`, so
there is no server, and nothing on the site is computed at request time.

| Trigger | What runs |
| --- | --- |
| Daily at 15:00 UTC, September to February | `statify daily`, then build and deploy |
| Push to `master` | build and deploy from the stored database, no pipeline |
| Manual run (`gh workflow run site.yml`) | either, by its two inputs |

**The database lives on the `data` GitHub release, and that copy is now the
source of truth**, not the one on a laptop. Each run downloads
`statify.db.gz`, changes it, and uploads it back, keeping the previous file as
`statify.prev.db.gz`. A release asset rather than an Actions cache, because
captured lines cannot be fetched again later and a cache can be evicted. To
work locally against current data:

```
gh release download data --pattern statify.db.gz --dir data --clobber
gunzip -f data/statify.db.gz
```

Running paid commands locally against a stale copy and then letting the
workflow run will not merge the two: the workflow never sees local changes.

`ODDS_API_KEY` is a repository secret. The repository is public, so its
workflow logs are too; `sources/odds_api.py` already keeps the key out of every
error message, and nothing may print it.

**`statify daily` is the spending policy written down.** Everything free runs
every day: schedule, roster, injuries, box scores, the whole compute chain,
backtest, accuracy and `props close`. Lines are the only metered step:

- A week's **first capture** happens on the last daily run before its first
  kickoff (inside `FIRST_CAPTURE_HOURS`, 30), when books have posted nearly the
  whole slate. A missed one is retried each day while games remain.
- A **final capture** happens on the morning of the week's busiest day, only if
  it would leave the 50-credit floor **plus** the first capture of every later
  week due before the quota resets on the 1st. On a five-week month that is
  roughly five first captures and two finals, about 480 of 500 credits.
- `ingest market` is not run: 2 credits a day is 60 a month to feed an
  environment multiplier whose coefficient is zero. `refresh` still includes it.

The current week is the earliest week with a game not finished, a game counting
as finished `GAME_HOURS` (4.5) after kickoff. `lib/projections.ts` repeats that
rule for the site, so the board rolls over on the first daily build after the
last game ends. A new week has no lines until its first capture; until then
`/` shows the last week with lines under a note saying so.

`daily` matches lines for the **current week only**. A past week's inputs keep
moving (stat corrections, roster changes), which stores new generations for it,
and matching those would score a projection made after the game. For the same
reason the board shows, per player and stat, the **latest generation made
before that player's kickoff**, not simply the latest: measured on 2026 week 8,
taking the latest generation left 39 of 860 rows, because later generations had
no edge. `model_error_weekly` still counts every matched generation, so the
record on a week's board (one row per player and stat) is the cleaner figure
and will not equal the Accuracy page's.

Scheduled workflows on a public repository are disabled by GitHub after 60 days
without repository activity. Re-enable it from the Actions tab before each
season.

## Conventions

- Server components by default; add `'use client'` only for interactivity,
  hooks, or browser APIs.
- Routes live in `app/`, at the repository root (there is no `src/`).
- Import alias: `@/*` maps to `./*`.
- Components in PascalCase files, functions in camelCase, types and interfaces in
  PascalCase with no prefix.
- Tailwind utility classes for styling. No inline styles, no `tailwind.config.js`
  (v4 uses `@theme` in `app/globals.css`).
- No `any`. Use precise types or `unknown`.
- Keep functions under 50 lines where practical; no commented-out code, unused
  imports, or unused variables.
- Comment the why, not the what. No banner blocks or narration of obvious code.
- No em dashes in generated content (docs, comments, commit messages).

Routes (confirmed at feature 22, `project-overview.md`'s UI/UX section):
`/` is the weekly projections board and `/accuracy` is the model's track record
over time (feature 29). `/player[id]` is still a named placeholder, not built.
Pages read `lib/db.ts`'s connection directly in server components at build
time; there is no API route layer and, with `output: "export"`, there cannot be
one. `searchParams` is not available either, which is why filtering moved to
the browser. A "How the projections work" section sits at the foot of every
page (`components/HowItWorks.tsx`, rendered from the root layout).

Every week with lines also has its own page at `/week/<season>/<week>/`
(`generateStaticParams`), reached from the week buttons on the board. Once a
game is played each row shows the actual result and whether the model's side
of the line hit, read from `backtest_results` for that exact generation. On a
mixed board the record shown leaves `touchdowns` out, because "under" on a
touchdown wins about four times in five whatever the model thinks.

**The board filters by position, stat type, game and result in the browser.**
`components/board/Board.tsx` is the app's one client component: a static
export has no server to filter on, so a week's rows are shipped once and
narrowed with React state. Types and constants it shares with the data layer
live in `types/board.ts`, which must never import `lib/db.ts`, or
`better-sqlite3` ends up in the browser bundle.
The game list comes from `getBoardGames`, which returns only the week's games
that actually have board rows, in kickoff order, labelled `AWAY @ HOME` with
the kickoff weekday in **US Eastern** rather than the server's timezone, since
that is the timezone an NFL slate is discussed in.

**A player's game is resolved through `player_matchup_environment_weekly
.team_abbr`, not `players.team_abbr`.** The latter is the player's *current*
team, and 2 of 2026 week 7's 697 rows disagree with it; the schema notes warn
that a trade must not rewrite history. Verified as an exact partition: the 14
per-game counts sum to 697, the unfiltered total, and each filtered view
contains only that game's two teams.

**The board is sorted by signed edge, not by `ABS(edge)`.** The biggest
positive edges (the model says over) are at the top, the biggest negative ones
(the model says under) at the bottom. An edge is only comparable within one
stat type, so the stat-type filter is what makes the ranking like for like: on
an unfiltered board a `touchdowns` edge is a probability on a 0-to-1 scale
(displayed as percentage points) and interleaves with yardage edges in a way
that looks jumbled but is correctly ordered. The page says so above the table.

**Every row expands into the arithmetic behind its edge**, built by
`lib/explain.ts` from the stored intermediate columns rather than recomputed:
opportunity times efficiency gives the baseline, times matchup and environment
gives the projection, minus the line gives the edge. `touchdowns` takes the
other branch, since it is a Poisson tail against a fixed 0.5 line with no
multipliers.

**Three different things read as `1.000` and the panel must not conflate
them**, which a first version of it did:

1. A coefficient fixed at exactly 0 because it was measured and rejected
   (`PASS_MATCHUP_K`, `ENVIRONMENT_M`).
2. A genuinely league-average opponent, where the coefficient is live.
3. No upstream data at all, substituted as neutral by `compute projection`.

Telling 3 apart from the others needs `player_matchup_environment_weekly`'s own
`pass_matchup_multiplier`/`rush_matchup_multiplier`, because
`matchup_multiplier_used` has already had the substitution applied. **On the
live board it is always case 3**: `compute matchup` emits rows only for weeks a
defense has played, so `team_matchup_weekly` for 2026 stops at week 6 and every
matchup multiplier from week 7 on is `NULL`. That includes `rushing_yards`,
where `RUSH_MATCHUP_K` is a live 0.5, so the one matchup adjustment this project
measured as real never actually reaches a forward-looking projection. Structural
gap, not yet repaired, analogous to `team_volume_weekly`'s week 1 but biting
every future week rather than only the first.

**The panel also shows the sample count and flags a thin one**, because the
confidence model makes small samples look better rather than worse: two similar
games give a tiny standard deviation, so `Phi(|edge| / stddev)` saturates toward
1.0. Measured on the 2026 week 7 board, A.J. Brown's `receiving_yards` row has
confidence **1.00** off a weekly swing of 0.7 from **2** prior games. 52 of 697
rows rest on 2 or fewer. A sample-size term in `compute confidence` is a retune
candidate; until then the row says so.

The disclosure is a native `<details>`/`<summary>`, and the explanation inside
is rendered only once a row is opened: rendering all 800 up front made a week's
page 4.5 MB against 2.3 MB. The columns are a CSS
grid (`BOARD_GRID`, shared by the header and every row) rather than a
`<table>`, because a `<details>` cannot legally wrap a `<tr>`.

**ESLint ignores `pipeline/.venv/**`.** `shap` (feature 32) vendors a bundled
JavaScript plot widget into its site-packages, and without the ignore
`npm run lint` walks it and emits thousands of warnings from third-party code.

## Working style

- Small, reviewable changes, one at a time.
- A new branch per feature or fix; ask before committing, merging, or pushing.
- Conventional commit messages (`feat:`, `fix:`, `chore:`). No AI attribution in
  commit messages.
- Do not add features that were not asked for, and do not refactor unrelated
  code.
- Verify UI behavior by running the app, not by reading the code and assuming.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
