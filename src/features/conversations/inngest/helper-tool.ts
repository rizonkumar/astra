import "server-only";

import { tool } from "ai";
import { z } from "zod";

import { MAX_HELPERS_PER_RUN } from "../lib/helpers";
import type { AgentMode } from "../types";

const fields = {
  title: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .describe('What it does, in a few words, e.g. "Find every use of the API"'),
  instructions: z
    .string()
    .trim()
    .min(1)
    .max(12_000)
    .describe(
      "The full task. The helper sees nothing else: give the goal, the paths, the decisions made, what not to touch and what to report back",
    ),
};

const RESEARCH_AND_WORK = z.object({
  ...fields,
  kind: z
    .enum(["research", "work"])
    .describe('"research" can only read; "work" may change files'),
});
const RESEARCH = z.object({ ...fields, kind: z.literal("research") });

/** Ask and Plan mode change nothing, so neither do their helpers. */
export const helperInput = (mode: AgentMode) =>
  mode === "agent" ? RESEARCH_AND_WORK : RESEARCH;

/** Starts a helper; the agent loop runs it (see `helper-run.ts`). */
export const helperTool = (mode: AgentMode) =>
  tool({
    description: `Hand one large, self-contained piece of the task to a helper that works in its own context and returns a short report. Only for big tasks; do small ones yourself. At most ${MAX_HELPERS_PER_RUN} per reply.`,
    inputSchema: helperInput(mode),
  });
