import "server-only";

import { cron, eventType, staticSchema } from "inngest";

import { openPullRequest } from "@/features/branches/server/pull-request";
import { processMessage } from "@/features/conversations/inngest/process-message";
import { requireBudget } from "@/features/usage/server/budget";
import { inngest } from "@/inngest/client";
import { HttpError } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/** The time of a schedule came, or its owner pressed Run now. */
export const scheduleDue = eventType("schedule/due", {
  schema: staticSchema<{ scheduleId: Id<"schedules"> }>(),
});

const recordError = (id: Id<"schedules">, error: string) =>
  convex.mutation(api.schedules.recordError, {
    internalKey: getInternalKey(),
    id,
    error,
  });

/** Every few minutes: starts the schedules that are due. */
export const checkSchedules = inngest.createFunction(
  { id: "check-schedules", triggers: cron("*/5 * * * *"), retries: 1 },
  async ({ step }) => {
    const due = await step.run("claim", () =>
      convex.mutation(api.schedules.claimDue, {
        internalKey: getInternalKey(),
      }),
    );
    if (due.length > 0) {
      await step.sendEvent(
        "start",
        due.map((scheduleId) => scheduleDue.create({ scheduleId })),
      );
    }
    return { started: due.length };
  },
);

/** One run: a new thread, the agent's work in it, then the pull request. */
export const runSchedule = inngest.createFunction(
  {
    id: "run-schedule",
    triggers: scheduleDue,
    retries: 2,
    concurrency: [{ key: "event.data.scheduleId", limit: 1 }],
    onFailure: async ({ event, step }) => {
      const { scheduleId } = event.data.event.data as {
        scheduleId: Id<"schedules">;
      };
      await step.run("record-error", () =>
        recordError(scheduleId, "The run couldn't start. Try Run now."),
      );
    },
  },
  async ({ event, step, runId: runKey }) => {
    const { scheduleId } = event.data;
    const internalKey = getInternalKey();

    const started = await step.run("start", async () => {
      const found = await convex.query(api.schedules.getForServer, {
        internalKey,
        id: scheduleId,
      });
      if (!found) return null;
      const { schedule, ownerId } = found;
      try {
        await requireBudget(ownerId, schedule.modelRef);
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        await recordError(scheduleId, error.message);
        return null;
      }
      const conversationId = await convex.mutation(api.schedules.startThread, {
        internalKey,
        id: scheduleId,
        runKey,
      });
      if (!conversationId) return null;
      const { assistantMessageId, runId, branchId } = await convex.mutation(
        api.system.startExchange,
        {
          internalKey,
          conversationId,
          content: schedule.prompt,
          mode: "agent",
        },
      );
      return {
        run: {
          messageId: assistantMessageId,
          runId,
          conversationId,
          projectId: schedule.projectId,
          userId: ownerId,
          modelRef: schedule.modelRef,
        },
        branchId: schedule.openPr ? branchId : null,
      };
    });
    if (!started) return { status: "skipped" };

    let status: string;
    try {
      const result = await step.invoke("work", {
        function: processMessage,
        data: started.run,
      });
      status = "status" in result ? result.status : "cancelled";
    } catch {
      // The thread shows what went wrong, or that it was stopped.
      return { status: "failed" };
    }
    const { branchId } = started;
    if (status !== "completed" || !branchId) return { status };

    return await step.run("open-pull-request", async () => {
      try {
        const found = await convex.query(api.branches.getForPush, {
          internalKey,
          branchId,
        });
        // Nothing needed changing.
        if (!found || found.files.length === 0) return { status };
        const { url } = await openPullRequest(started.run.userId, branchId);
        return { status, url };
      } catch (error) {
        const reason =
          error instanceof HttpError ? error.message : "GitHub didn't answer.";
        await recordError(
          scheduleId,
          `Couldn't open the pull request. ${reason}`,
        );
        // Not thrown: `onFailure` would replace the reason just recorded.
        return { status: "failed" };
      }
    });
  },
);
