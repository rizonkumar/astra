import "server-only";

import { cron } from "inngest";

import { inngest } from "@/inngest/client";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { indexDue, type SyncPosition } from "./events";
import { beginSync, failSync, finishSync, syncPart } from "./sync";

/** Steps are limited per function run; a large project goes on in another. */
const MAX_PARTS = 100;
/** Waits when the provider is busy. They start over once something got done. */
const WAITS = ["30s", "1m", "2m", "4m", "5m", "5m"] as const;

/** Every few minutes: brings the indexes of edited projects up to date. */
export const checkCodeIndexes = inngest.createFunction(
  { id: "check-code-indexes", triggers: cron("*/5 * * * *"), retries: 1 },
  async ({ step }) => {
    const due = await step.run("claim", () =>
      convex.mutation(api.codeIndex.claimDue, {
        internalKey: getInternalKey(),
      }),
    );
    if (due.length > 0) {
      await step.sendEvent(
        "start",
        due.map((indexId) => indexDue.create({ indexId })),
      );
    }
    return { started: due.length };
  },
);

/** Builds an index or brings it up to date, a part at a time. */
export const syncCodeIndex = inngest.createFunction(
  {
    id: "sync-code-index",
    triggers: indexDue,
    retries: 3,
    concurrency: [{ key: "event.data.indexId", limit: 1 }, { limit: 3 }],
    onFailure: async ({ event, step }) => {
      const { indexId } = event.data.event.data as {
        indexId: Id<"codeIndexes">;
      };
      await step.run("mark-failed", () => failSync(indexId));
    },
  },
  async ({ event, step }) => {
    const { indexId, from } = event.data;
    let position: SyncPosition | null =
      from ?? (await step.run("begin", () => beginSync(indexId)));
    if (!position) return { status: "skipped" };
    const { syncTo } = position;

    let waits = 0;
    for (let part = 0; position; part++) {
      if (part === MAX_PARTS) {
        await step.sendEvent(
          "go-on",
          indexDue.create({ indexId, from: position }),
        );
        return { status: "continued" };
      }
      const at: SyncPosition = position;
      const result = await step.run(`part-${part}`, () =>
        syncPart(indexId, at),
      );
      if (result.status === "gone") return { status: "gone" };
      if (result.status === "wait") {
        if (result.moved) waits = 0;
        if (waits < WAITS.length) {
          await step.sleep(`wait-${part}`, WAITS[waits++]);
          continue;
        }
      }
      if (result.status !== "next") {
        const { reason } = result;
        await step.run("fail", () => failSync(indexId, reason));
        return { status: "failed" };
      }
      waits = 0;
      position = result.position;
    }
    await step.run("finish", () => finishSync(indexId, syncTo));
    return { status: "ready" };
  },
);
