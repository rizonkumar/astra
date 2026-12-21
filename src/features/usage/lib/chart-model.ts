import {
  pickSeries,
  type UsageCell,
  type UsageGroup,
  type UsageMetric,
} from "./usage";

export type DayRow = { day: string; modelId: string } & UsageCell;

export interface ChartModel {
  days: string[];
  series: { key: string; label: string }[];
  /** day → series key → cell */
  cells: Map<string, Map<string, UsageCell>>;
  totals: Map<string, UsageCell>;
}

const emptyCell = (): UsageCell => ({
  runs: 0,
  inputTokens: 0,
  outputTokens: 0,
  costUsd: 0,
  unpricedRuns: 0,
  localRuns: 0,
});

const addCell = (into: UsageCell, from: UsageCell) => {
  into.runs += from.runs;
  into.inputTokens += from.inputTokens;
  into.outputTokens += from.outputTokens;
  into.costUsd += from.costUsd;
  into.unpricedRuns += from.unpricedRuns;
  into.localRuns += from.localRuns;
};

export const buildChartModel = (
  rows: DayRow[],
  days: string[],
  metric: UsageMetric,
  group: UsageGroup,
): ChartModel => {
  const { series, keyOf } = pickSeries(rows, metric, group);
  const cells = new Map<string, Map<string, UsageCell>>();
  const totals = new Map<string, UsageCell>();
  for (const row of rows) {
    const byKey = cells.get(row.day) ?? new Map<string, UsageCell>();
    const key = keyOf(row.modelId);
    const cell = byKey.get(key) ?? emptyCell();
    addCell(cell, row);
    byKey.set(key, cell);
    cells.set(row.day, byKey);
    const total = totals.get(row.day) ?? emptyCell();
    addCell(total, row);
    totals.set(row.day, total);
  }
  return { days, series, cells, totals };
};

export const dayLabel = (day: string, withYear = false) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    ...(withYear && { year: "numeric" }),
    timeZone: "UTC",
  });
