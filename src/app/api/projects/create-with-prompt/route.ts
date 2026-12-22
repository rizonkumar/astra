import { NextResponse } from "next/server";
import { z } from "zod";

import { DEFAULT_CONVERSATION_TITLE } from "@/features/conversations/constants";
import { randomProjectName } from "@/features/projects/utils/random-project-name";
import { requireBudget } from "@/features/usage/server/budget";
import { resolveModel } from "@/lib/ai";
import { sharedRateLimiter } from "@/lib/api/rate-limit";
import { dispatchAgentRunOrFail } from "@/lib/api/dispatch";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";

const limit = sharedRateLimiter("run");

const bodySchema = z.object({
  prompt: z.string().trim().min(1, "Describe what to build").max(20_000),
  modelRef: z.string().min(1).optional(),
});

const FILLER_WORDS = new Set([
  "a",
  "an",
  "the",
  "build",
  "create",
  "make",
  "me",
  "please",
  "simple",
  "with",
  "and",
  "for",
  "that",
  "using",
  "app",
  "application",
  "i",
  "want",
  "to",
  "of",
  "in",
  "my",
  "new",
  "write",
  "generate",
]);

/** "Build me a pomodoro timer with React" → "pomodoro-timer-react". */
const nameFromPrompt = (prompt: string) => {
  const words = prompt
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !FILLER_WORDS.has(word))
    .slice(0, 4);

  const name = words.join("-").slice(0, 40).replace(/-+$/, "");
  return name || randomProjectName();
};

/** Creates a project from a prompt and starts the agent scaffolding it. */
export const POST = handleRoute(
  "projects/create-with-prompt",
  async (request: Request) => {
    const userId = await requireUserId();
    await limit(userId);
    const { prompt, modelRef } = await parseBody(request, bodySchema);
    await requireBudget(userId, modelRef);
    // Fails here, before anything is saved, when there is no key for the model.
    await resolveModel({ userId, purpose: "chat", modelRef: modelRef });

    const { projectId, conversationId, assistantMessageId, runId } =
      await convex.mutation(api.system.createProjectForServer, {
        internalKey: getInternalKey(),
        ownerId: userId,
        name: nameFromPrompt(prompt),
        conversationTitle: DEFAULT_CONVERSATION_TITLE,
        prompt,
      });

    await dispatchAgentRunOrFail({
      messageId: assistantMessageId,
      runId,
      conversationId,
      projectId,
      userId,
      modelRef,
    });

    return NextResponse.json({ projectId, conversationId });
  },
);
