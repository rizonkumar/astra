/**
 * Usage and cost rollups. A finished agent run adds its tokens and estimated
 * cost to one `usageDaily` row (owner × UTC day × project × model) and writes
 * one `usageRuns` row, so Settings → Usage reads a few small, indexed rows
 * instead of every message the user ever sent.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { findSettings } from "./userSettings";
import { reachMilestone } from "./milestones";

export const UNKNOWN_MODEL = "unknown";

/** UTC calendar day of a timestamp, "YYYY-MM-DD". */
export const utcDay = (at: number) => new Date(at).toISOString().slice(0, 10);

export const providerOf = (modelId: string) => {
  const index = modelId.indexOf(":");
  return index > 0 ? modelId.slice(0, index) : UNKNOWN_MODEL;
};

/** Local models run on the user's machine and cost nothing. */
export const isLocalModel = (modelId: string) =>
  providerOf(modelId) === "ollama";

export interface RunUsage {
  ownerId: string;
  at: number;
  projectId: Id<"projects">;
  conversationId: Id<"conversations">;
  messageId: Id<"messages">;
  modelId?: string;
  inputTokens: number;
  outputTokens: number;
  costUsd?: number;
}

/** Adds one finished run to the rollups. */
export const recordRunUsage = async (ctx: MutationCtx, run: RunUsage) => {
  await reachMilestone(ctx, run.ownerId, "replyAt");
  const day = utcDay(run.at);
  const modelId = run.modelId || UNKNOWN_MODEL;
  // Local runs are free even when an older run stored no cost.
  const costUsd = isLocalModel(modelId) ? 0 : run.costUsd;

  await ctx.db.insert("usageRuns", {
    ownerId: run.ownerId,
    day,
    at: run.at,
    projectId: run.projectId,
    conversationId: run.conversationId,
    messageId: run.messageId,
    modelId,
    inputTokens: run.inputTokens,
    outputTokens: run.outputTokens,
    ...(costUsd !== undefined && { costUsd }),
  });

  const existing = await ctx.db
    .query("usageDaily")
    .withIndex("by_owner_day_project_model", (q) =>
      q
        .eq("ownerId", run.ownerId)
        .eq("day", day)
        .eq("projectId", run.projectId)
        .eq("modelId", modelId),
    )
    .unique();
  if (existing) {
    await ctx.db.patch("usageDaily", existing._id, {
      runs: existing.runs + 1,
      inputTokens: existing.inputTokens + run.inputTokens,
      outputTokens: existing.outputTokens + run.outputTokens,
      costUsd: existing.costUsd + (costUsd ?? 0),
      unpricedRuns: existing.unpricedRuns + (costUsd === undefined ? 1 : 0),
    });
  } else {
    await ctx.db.insert("usageDaily", {
      ownerId: run.ownerId,
      day,
      projectId: run.projectId,
      modelId,
      runs: 1,
      inputTokens: run.inputTokens,
      outputTokens: run.outputTokens,
      costUsd: costUsd ?? 0,
      unpricedRuns: costUsd === undefined ? 1 : 0,
    });
  }
};

type ModelUsage = NonNullable<Doc<"messages">["helpers"]>[number]["usage"][0];

/** What a reply and its helpers used, added up for each model. */
const usageByModel = (message: Doc<"messages">) => {
  const parts: ModelUsage[] = [
    ...(message.usage
      ? [{ modelId: message.modelId || UNKNOWN_MODEL, ...message.usage }]
      : []),
    ...(message.helpers ?? []).flatMap((helper) => helper.usage),
  ];
  const byModel = new Map<string, ModelUsage>();
  for (const part of parts) {
    const sum = byModel.get(part.modelId);
    byModel.set(
      part.modelId,
      sum
        ? {
            modelId: part.modelId,
            inputTokens: sum.inputTokens + part.inputTokens,
            outputTokens: sum.outputTokens + part.outputTokens,
            costUsd:
              sum.costUsd === undefined || part.costUsd === undefined
                ? undefined
                : sum.costUsd + part.costUsd,
          }
        : part,
    );
  }
  return [...byModel.values()];
};

/**
 * Adds a settled reply's saved usage, its helpers' included, to the rollups.
 * Stopped and interrupted runs count too: the model calls they made were paid
 * for. Call it once, as the reply leaves "processing".
 */
export const recordMessageUsage = async (
  ctx: MutationCtx,
  message: Doc<"messages">,
  at: number,
) => {
  const used = usageByModel(message);
  if (used.length === 0) return;
  const ownerId =
    message.userId ??
    (await ctx.db.get("projects", message.projectId))?.ownerId;
  if (!ownerId) return;
  for (const usage of used) {
    await recordRunUsage(ctx, {
      // Whoever started the run: it used their keys.
      ownerId,
      at,
      projectId: message.projectId,
      conversationId: message.conversationId,
      messageId: message._id,
      ...usage,
    });
  }
};

/** First UTC day of a timestamp's month, "YYYY-MM-01". */
export const monthStartOf = (at: number) => `${utcDay(at).slice(0, 8)}01`;

/** What finished runs cost since `fromDay` (UTC, inclusive). */
export const spentSince = async (
  ctx: QueryCtx,
  ownerId: string,
  fromDay: string,
) => {
  let spentUsd = 0;
  const rows = ctx.db
    .query("usageDaily")
    .withIndex("by_owner_day", (q) =>
      q.eq("ownerId", ownerId).gte("day", fromDay),
    );
  for await (const row of rows) spentUsd += row.costUsd;
  return spentUsd;
};

/** What the user's running replies have cost so far; not in the rollups yet. */
const spentInProgress = async (ctx: QueryCtx, userId: string) => {
  const running = await ctx.db
    .query("messages")
    .withIndex("by_user_status", (q) =>
      q.eq("userId", userId).eq("status", "processing"),
    )
    .collect();
  return running
    .flatMap((reply) => [
      reply.usage,
      ...(reply.helpers ?? []).flatMap((helper) => helper.usage),
    ])
    .reduce((sum, usage) => sum + (usage?.costUsd ?? 0), 0);
};

/**
 * The budget when it must stop runs now: the user set one, asked for runs to
 * stop at 100%, and this month's spend (runs in progress included) reached
 * it. Null while runs may go on.
 */
export const reachedBudget = async (
  ctx: QueryCtx,
  ownerId: string,
  now: number,
) => {
  const settings = await findSettings(ctx, ownerId);
  const budgetUsd = settings?.monthlyBudgetUsd;
  if (!budgetUsd || !settings.stopAtBudget) return null;
  const spentUsd =
    (await spentSince(ctx, ownerId, monthStartOf(now))) +
    (await spentInProgress(ctx, ownerId));
  return spentUsd >= budgetUsd ? { budgetUsd } : null;
};

/** Totals, rows grouped by a key, and per-day rows by model. */
export interface UsageTotals {
  runs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** Runs without a known price (not in `costUsd`). */
  unpricedRuns: number;
  /** Runs on local models (free). */
  localRuns: number;
}

const emptyTotals = (): UsageTotals => ({
  runs: 0,
  inputTokens: 0,
  outputTokens: 0,
  costUsd: 0,
  unpricedRuns: 0,
  localRuns: 0,
});

const add = (into: UsageTotals, row: Doc<"usageDaily">) => {
  into.runs += row.runs;
  into.inputTokens += row.inputTokens;
  into.outputTokens += row.outputTokens;
  into.costUsd += row.costUsd;
  into.unpricedRuns += row.unpricedRuns;
  if (isLocalModel(row.modelId)) into.localRuns += row.runs;
};

type DailyRow = Pick<
  Doc<"usageDaily">,
  | "day"
  | "projectId"
  | "modelId"
  | "runs"
  | "inputTokens"
  | "outputTokens"
  | "costUsd"
  | "unpricedRuns"
>;

/**
 * Folds daily rollup rows into what the Usage page shows: overall totals,
 * per-model and per-project totals, and one row per day and model for the
 * chart (the client groups models by provider when asked).
 */
export const aggregateDaily = (rows: DailyRow[]) => {
  const totals = emptyTotals();
  const byModel = new Map<string, UsageTotals>();
  const byProject = new Map<Id<"projects">, UsageTotals>();
  const byDayModel = new Map<
    string,
    UsageTotals & { day: string; modelId: string }
  >();

  for (const row of rows) {
    const doc = row as Doc<"usageDaily">;
    add(totals, doc);

    const model = byModel.get(row.modelId) ?? emptyTotals();
    add(model, doc);
    byModel.set(row.modelId, model);

    const project = byProject.get(row.projectId) ?? emptyTotals();
    add(project, doc);
    byProject.set(row.projectId, project);

    const key = `${row.day}|${row.modelId}`;
    const cell = byDayModel.get(key) ?? {
      ...emptyTotals(),
      day: row.day,
      modelId: row.modelId,
    };
    add(cell, doc);
    byDayModel.set(key, cell);
  }

  return {
    totals,
    models: [...byModel].map(([modelId, t]) => ({ modelId, ...t })),
    projects: [...byProject].map(([projectId, t]) => ({ projectId, ...t })),
    days: [...byDayModel.values()].sort((a, b) =>
      a.day === b.day
        ? a.modelId.localeCompare(b.modelId)
        : a.day.localeCompare(b.day),
    ),
  };
};
