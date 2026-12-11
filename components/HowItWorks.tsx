function Topic({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <div className="mt-1 space-y-2 text-sm leading-relaxed text-muted">{children}</div>
    </div>
  );
}

/** The site's plain-English account of itself, at the foot of every page. */
export function HowItWorks() {
  return (
    <footer id="how-it-works" className="mt-auto border-t border-border bg-surface/40">
      <div className="mx-auto max-w-6xl px-4 py-8">
        <h2 className="text-lg font-semibold tracking-tight">How the projections work</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted">
          Statify projects weekly box-score stats for NFL quarterbacks, running backs, wide
          receivers and tight ends, then compares each projection with the sportsbook line.
          Nothing here is a black box: every row on the board opens into the exact arithmetic
          behind it.
        </p>

        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <Topic title="1. Opportunity">
            <p>
              First, how much work a player should get: expected targets, carries or pass
              attempts. That blends his own recent per-game volume with his share of what his
              team is expected to run, using only games played before the week being
              projected.
            </p>
          </Topic>

          <Topic title="2. Efficiency">
            <p>
              Then, what he does with each chance: yards per target, catch rate, yards per
              carry, yards per attempt. A player&apos;s own rate is pulled toward the average
              for his position, because a few games of efficiency is mostly noise.
            </p>
          </Topic>

          <Topic title="3. Projection">
            <p>
              Opportunity times efficiency is the projection. Adjustments for the opposing
              defense and game pace were tested against past results and did not make the
              numbers more accurate, so they are not applied.
            </p>
          </Topic>

          <Topic title="4. Touchdowns">
            <p>
              Touchdowns are modeled separately. A player&apos;s touchdown rate per carry and
              per target, times his expected volume, gives expected touchdowns. That converts
              to the probability of scoring at least once, which is compared with the
              probability implied by the sportsbook&apos;s anytime-touchdown odds.
            </p>
          </Topic>

          <Topic title="Edge and confidence">
            <p>
              Edge is the projection minus the line, taken from DraftKings, or FanDuel when
              DraftKings has not posted one. Positive means the model leans over, negative
              means under. Confidence measures the edge against how much that player&apos;s own
              number swings from week to week, so 50% is a coin flip. It does not account for
              sample size, so treat high confidence on a player with two or three games with
              suspicion.
            </p>
          </Topic>

          <Topic title="Hits and misses">
            <p>
              Once a game is played, each row is graded: a hit means the side the model
              leaned (over or under) was right against the line shown. Use the week buttons at
              the top of the board to look back at any past week, and the Accuracy page for the
              trend.
            </p>
          </Topic>

          <Topic title="Updates">
            <p>
              The site rebuilds every day during the season with the latest rosters, injury
              reports and results. Lines are captured on the last morning before a week&apos;s
              first game and, when the monthly data allowance permits, again on Sunday
              morning. The board moves to the next week once the last game of the current
              week has finished.
            </p>
          </Topic>

          <Topic title="Limits worth knowing">
            <p>
              The model does not read injury news. Players ruled Out are hidden from the board,
              but their team-mates are still projected as if the full lineup were playing. A
              line far below the projection usually means the market knows something the model
              does not. This is a personal research project, not betting advice.
            </p>
          </Topic>
        </div>

        <p className="mt-8 text-xs text-muted">
          Player and game data from nflverse. Lines from The Odds API. Not affiliated with the
          NFL or any sportsbook.
        </p>
      </div>
    </footer>
  );
}
