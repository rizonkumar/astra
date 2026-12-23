import { getModelLabel } from "@/lib/ai/model-ref";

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

type RunUsage = Pick<Message, "usage" | "modelSwitch">;

/** What each model of a run used: two after a switch to the backup model. */
export const usageParts = ({ modelSwitch, usage }: RunUsage) =>
  [modelSwitch?.usage, usage].filter((part) => part !== undefined);

/** A run's usage over its models; no cost when one of them has no known price. */
export const totalUsage = (run: RunUsage): TokenUsage | undefined => {
  const parts = usageParts(run);
  if (parts.length === 0) return undefined;
  return parts.reduce((total, part) => ({
    inputTokens: total.inputTokens + part.inputTokens,
    outputTokens: total.outputTokens + part.outputTokens,
    costUsd:
      total.costUsd === undefined || part.costUsd === undefined
        ? undefined
        : total.costUsd + part.costUsd,
  }));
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

/** `describeUsage` for a run, one line per model when it used two. */
export const describeRunUsage = (run: RunUsage) => {
  const { modelSwitch, usage } = run;
  if (!modelSwitch?.usage) return usage && describeUsage(usage);
  return [
    `${getModelLabel(modelSwitch.from)}: ${describeUsage(modelSwitch.usage)}`,
    usage && `${getModelLabel(modelSwitch.to)}: ${describeUsage(usage)}`,
  ]
    .filter(Boolean)
    .join("\n");
};
