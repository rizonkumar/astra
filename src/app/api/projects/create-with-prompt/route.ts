import { NextResponse } from "next/server";
import {
  adjectives,
  animals,
  uniqueNamesGenerator,
} from "unique-names-generator";
import { z } from "zod";

import { DEFAULT_CONVERSATION_TITLE } from "@/features/conversations/constants";
import { dispatchAgentRun } from "@/features/conversations/server/agent-runs";
import { handleRoute, parseBody, requireUserId } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../../convex/_generated/api";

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
  return (
    name ||
    uniqueNamesGenerator({
      dictionaries: [adjectives, animals],
      separator: "-",
    })
  );
};

/** Creates a project from a prompt and starts the agent scaffolding it. */
export const POST = handleRoute(
  "projects/create-with-prompt",
  async (request: Request) => {
    const userId = await requireUserId();
    const { prompt, modelRef } = await parseBody(request, bodySchema);

    const { projectId, conversationId, assistantMessageId, runId } =
      await convex.mutation(api.system.createProjectForServer, {
        internalKey: getInternalKey(),
        ownerId: userId,
        name: nameFromPrompt(prompt),
        conversationTitle: DEFAULT_CONVERSATION_TITLE,
        prompt,
      });

    await dispatchAgentRun({
      messageId: assistantMessageId,
      runId,
      conversationId,
      projectId,
      userId,
      modelRef,
    });

    return NextResponse.json({ projectId });
  },
);
