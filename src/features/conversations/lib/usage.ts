import { getModelLabel } from "@/lib/ai/model-ref";

import type { Message } from "../types";
import { sumUsage, type HelperRun } from "./helpers";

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

type RunUsage = Pick<Message, "usage" | "modelSwitch"> & {
  helpers?: Pick<HelperRun, "usage">[];
};

/**
 * What a run used, in parts: its own model, the one before a switch to the
 * backup model, and each model of each helper.
 */
export const usageParts = ({
  modelSwitch,
  usage,
  helpers = [],
}: RunUsage): TokenUsage[] =>
  [
    modelSwitch?.usage,
    usage,
    ...helpers.flatMap((helper) => helper.usage),
  ].filter((part) => part !== undefined);

/** A run's usage over its models; no cost when one of them has no known price. */
export const totalUsage = (run: RunUsage) => sumUsage(usageParts(run));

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

/**
 * `describeUsage` for a run: one line per model when it used two, and one for
 * its helpers together.
 */
export const describeRunUsage = (run: RunUsage) => {
  const { modelSwitch, usage, helpers = [] } = run;
  const byHelpers = sumUsage(helpers.flatMap((helper) => helper.usage));
  const own = usage && describeUsage(usage);
  if (!modelSwitch?.usage && !byHelpers) return own;
  return [
    modelSwitch?.usage &&
      `${getModelLabel(modelSwitch.from)}: ${describeUsage(modelSwitch.usage)}`,
    own &&
      `${modelSwitch?.usage ? getModelLabel(modelSwitch.to) : "Agent"}: ${own}`,
    byHelpers && `Helpers: ${describeUsage(byHelpers)}`,
  ]
    .filter(Boolean)
    .join("\n");
};
