import Link from "next/link";
import { WeekView, weekHref } from "@/components/board/WeekView";
import { SiteHeader } from "@/components/SiteHeader";
import { getBoardWeeks, getCurrentWeek } from "@/lib/projections";

export default function Home() {
  const current = getCurrentWeek();
  const weeks = getBoardWeeks();
  const latest = weeks.at(-1);

  if (!latest) {
    return (
      <>
        <SiteHeader active="/" />
        <main className="mx-auto w-full max-w-6xl px-4 py-6">
          <p className="text-sm text-muted">No projections with a matched market line yet.</p>
        </main>
      </>
    );
  }

  const hasLines =
    current && weeks.some((w) => w.season === current.season && w.week === current.week);
  if (current && hasLines) {
    return <WeekView {...current} current={current} />;
  }

  // The week has rolled over but its lines are not captured until books have
  // posted the slate, so show the last week with lines and say why.
  return (
    <WeekView
      {...latest}
      current={current}
      notice={
        current && (
          <p className="mb-5 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-muted">
            Week {current.week} is next. Its lines are captured on the last morning before the
            first kickoff, once sportsbooks have posted the full slate. Until then this is{" "}
            <Link href={weekHref(latest)} className="text-foreground underline">
              week {latest.week}
            </Link>
            , with results.
          </p>
        )
      }
    />
  );
}
