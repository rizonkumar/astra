import "server-only";

import { dispatchAgentRun } from "@/features/conversations/server/agent-runs";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../convex/_generated/api";

type AgentRun = Parameters<typeof dispatchAgentRun>[0];

/**
 * `dispatchAgentRun`, but when Inngest can't be reached the reply is settled
 * as failed instead of staying "processing" forever (the same recovery the
 * deploy route does). The original error is rethrown.
 */
export const dispatchAgentRunOrFail = async (run: AgentRun) => {
  try {
    await dispatchAgentRun(run);
  } catch (error) {
    try {
      await convex.mutation(api.system.finishMessage, {
        internalKey: getInternalKey(),
        messageId: run.messageId,
        runId: run.runId,
        status: "failed",
        error: "Couldn't start the agent. Try again.",
      });
    } catch (cleanupError) {
      console.error("[dispatch] couldn't mark the reply failed", cleanupError);
    }
    throw error;
  }
};
