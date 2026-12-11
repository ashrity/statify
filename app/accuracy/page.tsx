import { SiteHeader } from "@/components/SiteHeader";
import { getAccuracyTrend } from "@/lib/accuracy";
import { STAT_LABELS } from "@/lib/format";
import { STAT_TYPES } from "@/types/board";

export default function AccuracyPage() {
  return (
    <>
      <SiteHeader active="/accuracy" />
      <main className="mx-auto w-full max-w-6xl px-4 py-6">
        <h1 className="text-2xl font-semibold tracking-tight">Model accuracy</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          Mean absolute error and RMSE by week, for every week with results. Beat line is how
          often the model&apos;s side of the line was right, and only exists for weeks where
          lines were captured. The anytime-touchdown rate looks high mostly because most
          players do not score in a given week, so read it against that base rate.
        </p>

        {STAT_TYPES.map((statType) => {
          const rows = getAccuracyTrend(statType);
          return (
            <section key={statType} className="mt-6">
              <h2 className="text-sm font-semibold">{STAT_LABELS[statType]}</h2>
              <div className="mt-2 overflow-x-auto rounded-lg border border-border">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-border bg-surface text-left text-xs uppercase tracking-wide text-muted">
                      <th className="px-3 py-2">Season</th>
                      <th className="px-3 py-2">Week</th>
                      <th className="px-3 py-2 text-right">n</th>
                      <th className="px-3 py-2 text-right">MAE</th>
                      <th className="px-3 py-2 text-right">RMSE</th>
                      <th className="px-3 py-2 text-right">Beat line</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={`${row.season}-${row.week}`} className="border-b border-border">
                        <td className="px-3 py-2 text-muted">{row.season}</td>
                        <td className="px-3 py-2 text-muted">{row.week}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{row.n}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{row.mae.toFixed(2)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{row.rmse.toFixed(2)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {row.beatLineN > 0 && row.beatLineRate !== null
                            ? `${(row.beatLineRate * 100).toFixed(0)}%`
                            : "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length === 0 && (
                  <p className="px-3 py-6 text-sm text-muted">
                    No accuracy data yet for this stat type.
                  </p>
                )}
              </div>
            </section>
          );
        })}
      </main>
    </>
  );
}
