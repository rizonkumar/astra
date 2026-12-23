import ky from "ky";

import { ensureModel } from "@/features/onboarding/store/use-connect-model";

import type { Id } from "../../../../convex/_generated/dataModel";

/** Starter ideas offered next to the prompt box. */
export const PROMPT_EXAMPLES = [
  "A pomodoro timer with a settings panel",
  "A markdown notes app that saves locally",
  "A landing page for a coffee roaster with a menu section",
];

/** Longest prompt the project-creation route accepts. */
export const MAX_PROMPT_LENGTH = 4000;

/** Request timeout: the route creates the project and starts the run. */
const REQUEST_TIMEOUT_MS = 60_000;

/** Creates a project from a description; the agent starts building it. */
export const createProjectFromPrompt = async (
  prompt: string,
  modelRef?: string,
) =>
  ky
    .post("/api/projects/create-with-prompt", {
      json: { prompt, modelRef: await ensureModel(modelRef) },
      timeout: REQUEST_TIMEOUT_MS,
    })
    .json<{
      projectId: Id<"projects">;
      conversationId?: Id<"conversations">;
    }>();
