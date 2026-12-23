import "server-only";

import { cron } from "inngest";

import { inngest } from "@/inngest/client";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { drainQueue } from "../server/drain-queue";
import { queueReady } from "./events";

/** Pages of waiting messages looked at in one check. */
const MAX_PAGES = 20;

/** A reply ended or a message was queued: send the next one. */
export const drainQueued = inngest.createFunction(
  {
    id: "drain-queued",
    triggers: queueReady,
    retries: 2,
    concurrency: [{ key: "event.data.conversationId", limit: 1 }],
  },
  async ({ event, step }) => {
    const { conversationId } = event.data;
    const result = await step.run("send", () => drainQueue(conversationId));
    // Rate limited: try again once there is room.
    if (result === "later") {
      await step.sleep("wait", "1m");
      await step.sendEvent("again", queueReady.create({ conversationId }));
    }
    return { result };
  },
);

/**
 * Catches queues nothing else woke: a run that was interrupted, or a lost
 * event.
 */
export const checkQueues = inngest.createFunction(
  { id: "check-queues", triggers: cron("*/5 * * * *"), retries: 1 },
  async ({ step }) => {
    let cursor: string | null = null;
    let threads = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      const found: { threads: Id<"conversations">[]; cursor: string | null } =
        await step.run(`waiting-${page}`, () =>
          convex.query(api.queue.waiting, {
            internalKey: getInternalKey(),
            cursor,
          }),
        );
      if (found.threads.length > 0) {
        await step.sendEvent(
          `drain-${page}`,
          found.threads.map((conversationId) =>
            queueReady.create({ conversationId }),
          ),
        );
      }
      threads += found.threads.length;
      cursor = found.cursor;
      if (cursor === null) break;
    }
    return { threads };
  },
);
