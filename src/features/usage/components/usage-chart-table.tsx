import { formatCost, formatCount } from "@/lib/format";

import { dayLabel, type ChartModel } from "../lib/chart-model";
import { metricValue, type UsageMetric } from "../lib/usage";

const formatValueShort = (value: number, metric: UsageMetric) =>
  metric === "cost" ? formatCost(value) : formatCount(value);

/** The chart's data as a table, for screen readers and exact values. */
export const UsageChartTable = ({
  model,
  metric,
}: {
  model: ChartModel;
  metric: UsageMetric;
}) => {
  const days = model.days.filter((day) => model.totals.get(day)?.runs);
  return (
    <div className="max-h-72 overflow-auto rounded-md border">
      <table className="w-full text-xs tabular-nums">
        <caption className="sr-only">
          Daily {metric === "cost" ? "cost" : "tokens"} by series
        </caption>
        <thead className="bg-card sticky top-0">
          <tr className="border-b">
            <th scope="col" className="px-3 py-2 text-left font-medium">
              Day (UTC)
            </th>
            {model.series.map((series) => (
              <th
                key={series.key}
                scope="col"
                className="max-w-32 truncate px-3 py-2 text-right font-medium"
              >
                {series.label}
              </th>
            ))}
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {days.length === 0 ? (
            <tr>
              <td
                colSpan={model.series.length + 2}
                className="text-muted-foreground px-3 py-3"
              >
                No runs in this range.
              </td>
            </tr>
          ) : (
            days.map((day) => (
              <tr key={day} className="border-b last:border-0">
                <th scope="row" className="px-3 py-1.5 text-left font-normal">
                  {dayLabel(day, true)}
                </th>
                {model.series.map((series) => {
                  const cell = model.cells.get(day)?.get(series.key);
                  return (
                    <td
                      key={series.key}
                      className="text-muted-foreground px-3 py-1.5 text-right"
                    >
                      {cell
                        ? formatValueShort(metricValue(cell, metric), metric)
                        : "–"}
                    </td>
                  );
                })}
                <td className="px-3 py-1.5 text-right">
                  {formatValueShort(
                    metricValue(model.totals.get(day)!, metric),
                    metric,
                  )}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
};
