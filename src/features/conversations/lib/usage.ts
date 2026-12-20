import type { Message } from "../types";

export type TokenUsage = NonNullable<Message["usage"]>;

const compact = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});

const formatCost = (usd: number) => {
  if (usd === 0) return "$0";
  if (usd < 0.001) return "<$0.001";
  return `$${usd.toFixed(usd < 1 ? 3 : 2)}`;
};

/** "12.4k tokens · $0.004"; the cost is left out when the price is unknown. */
export const formatUsage = (usage: TokenUsage) => {
  const tokens = `${compact.format(usage.inputTokens + usage.outputTokens).toLowerCase()} tokens`;
  return usage.costUsd === undefined
    ? tokens
    : `${tokens} · ${formatCost(usage.costUsd)}`;
};

/** Longer form for tooltips: input and output split out. */
export const describeUsage = (usage: TokenUsage) =>
  [
    `${usage.inputTokens.toLocaleString("en")} input`,
    `${usage.outputTokens.toLocaleString("en")} output tokens`,
    usage.costUsd !== undefined &&
      `about ${formatCost(usage.costUsd)} at list price`,
  ]
    .filter(Boolean)
    .join(" · ");
