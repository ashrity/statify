import { notFound } from "next/navigation";
import { WeekView } from "@/components/board/WeekView";
import { getBoardWeeks, getCurrentWeek } from "@/lib/projections";

// A static export can only serve the weeks known when it was built.
export const dynamicParams = false;

export function generateStaticParams() {
  return getBoardWeeks().map(({ season, week }) => ({
    season: String(season),
    week: String(week),
  }));
}

export default async function WeekPage({ params }: PageProps<"/week/[season]/[week]">) {
  const { season, week } = await params;
  const seasonNumber = Number(season);
  const weekNumber = Number(week);
  if (!Number.isInteger(seasonNumber) || !Number.isInteger(weekNumber)) notFound();

  return <WeekView season={seasonNumber} week={weekNumber} current={getCurrentWeek()} />;
}
