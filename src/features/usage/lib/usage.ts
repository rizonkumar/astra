import {
  getModelLabel,
  isProviderId,
  parseModelRef,
  PROVIDER_CATALOG,
} from "@/lib/ai/model-ref";

export type UsageRange = "7d" | "30d" | "90d" | "all";
export type UsageMetric = "cost" | "tokens";
export type UsageGroup = "provider" | "model";

export const RANGE_DAYS: Record<Exclude<UsageRange, "all">, number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

const DAY_MS = 86_400_000;

/** UTC day "YYYY-MM-DD" of a timestamp; rollups are keyed by UTC day. */
export const utcDay = (at: number) => new Date(at).toISOString().slice(0, 10);

/** First UTC day of a range ending today (inclusive); undefined for all time. */
export const rangeStartDay = (range: UsageRange, now: number) =>
  range === "all" ? undefined : utcDay(now - (RANGE_DAYS[range] - 1) * DAY_MS);

/** First UTC day of the current month, "YYYY-MM-01". */
export const monthStartDay = (now: number) => `${utcDay(now).slice(0, 8)}01`;

/** Every UTC day from `from` to `to`, inclusive. */
export const daysBetween = (from: string, to: string) => {
  const days: string[] = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end; t += DAY_MS) {
    days.push(utcDay(t));
  }
  return days;
};

export const isLocalModel = (modelId: string) =>
  parseModelRef(modelId)?.provider === "ollama";

export const providerKey = (modelId: string) =>
  parseModelRef(modelId)?.provider ?? "unknown";

export const providerLabel = (provider: string) =>
  isProviderId(provider) ? PROVIDER_CATALOG[provider].label : "Unknown";

export const modelLabel = (modelId: string) =>
  modelId === "unknown" ? "Unknown model" : getModelLabel(modelId);

const compact = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export const formatTokens = (tokens: number) =>
  tokens < 1000 ? String(tokens) : compact.format(tokens);

export const formatTokensFull = (tokens: number) => tokens.toLocaleString("en");

/** "$1.24", "$0.031", "<$0.001", "$0". */
export const formatCost = (usd: number) => {
  if (usd === 0) return "$0";
  if (usd < 0.001) return "<$0.001";
  if (usd < 1) return `$${usd.toFixed(3)}`;
  return `$${usd.toLocaleString("en", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

/** Short axis label: "$0", "$0.05", "$1.5", "$12". */
export const formatCostTick = (usd: number) => {
  if (usd === 0) return "$0";
  if (usd < 1) return `$${Number(usd.toPrecision(2))}`;
  return `$${compact.format(usd)}`;
};

export interface UsageCell {
  runs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  unpricedRuns: number;
  localRuns: number;
}

/**
 * What a row's cost says: "free" for runs only on local models, "price
 * unknown" when no run had a price, else the dollars (with unknown runs left
 * out and noted by the caller).
 */
export const costText = (cell: UsageCell) => {
  if (cell.runs > 0 && cell.localRuns === cell.runs) return "free";
  if (cell.runs > 0 && cell.unpricedRuns === cell.runs) return "price unknown";
  return formatCost(cell.costUsd);
};

export const metricValue = (cell: UsageCell, metric: UsageMetric) =>
  metric === "cost" ? cell.costUsd : cell.inputTokens + cell.outputTokens;

/** Most series a chart stacks; the rest fold into "Other". */
export const MAX_SERIES = 4;
export const OTHER = "__other__";

export interface Series {
  key: string;
  label: string;
}

/**
 * The series to stack, biggest first by the chosen metric, capped at
 * MAX_SERIES with the rest folded into "Other". Keys stay stable for an
 * entity, so a series keeps its tone while the range changes.
 */
export const pickSeries = (
  days: ({ modelId: string } & UsageCell)[],
  metric: UsageMetric,
  group: UsageGroup,
): { series: Series[]; keyOf: (modelId: string) => string } => {
  const groupKey = (modelId: string) =>
    group === "provider" ? providerKey(modelId) : modelId;
  const totals = new Map<string, number>();
  for (const row of days) {
    const key = groupKey(row.modelId);
    totals.set(key, (totals.get(key) ?? 0) + metricValue(row, metric));
  }
  const ranked = [...totals]
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([key]) => key);
  const fold = ranked.length > MAX_SERIES;
  const kept = new Set(fold ? ranked.slice(0, MAX_SERIES - 1) : ranked);
  const label = (key: string) =>
    group === "provider" ? providerLabel(key) : modelLabel(key);
  const series: Series[] = [...kept].map((key) => ({ key, label: label(key) }));
  if (fold) series.push({ key: OTHER, label: "Other" });
  return {
    series,
    keyOf: (modelId) => {
      const key = groupKey(modelId);
      return kept.has(key) ? key : OTHER;
    },
  };
};

/** A "nice" axis maximum and its ticks (0 plus three steps). */
export const niceScale = (max: number) => {
  if (max <= 0) return { max: 1, ticks: [0] };
  const rough = max / 3;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough) ??
    10 * magnitude;
  const top = step * Math.ceil(max / step);
  const ticks: number[] = [];
  for (let value = 0; value <= top + step / 2; value += step) {
    ticks.push(Number(value.toPrecision(6)));
  }
  return { max: top, ticks };
};

/** Why a run was refused or stopped, for the error card and toasts. */
export const budgetReachedMessage = (budgetUsd: number) =>
  `You've used your ${formatCost(budgetUsd)} monthly budget, so runs are stopped. Raise it in Settings → Usage, or use a local model.`;

/**
 * An amount as people type it: "20", "$1,250.50", "12,50" with a decimal
 * comma. NaN for anything else.
 */
export const parseAmount = (text: string) => {
  const amount = text.trim().replace(/^\$\s*/, "");
  if (/^\d+(?:\.\d+)?$/.test(amount)) return Number(amount);
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(amount)) {
    return Number(amount.replaceAll(",", ""));
  }
  return /^\d+,\d{1,2}$/.test(amount) ? Number(amount.replace(",", ".")) : NaN;
};

/** Budget warning level for this month's spend. */
export const budgetLevel = (spentUsd: number, budgetUsd: number | null) => {
  if (!budgetUsd) return null;
  const share = spentUsd / budgetUsd;
  if (share >= 1) return "over" as const;
  if (share >= 0.8) return "near" as const;
  return null;
};
