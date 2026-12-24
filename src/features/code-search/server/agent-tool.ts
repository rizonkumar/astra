import "server-only";

import { z } from "zod";

import {
  defineTool,
  readArgs,
  type AgentTool,
} from "@/features/conversations/inngest/tool-kit";
import { HttpError } from "@/lib/api/route";
import { isMatch } from "@/lib/code-index/closeness";
import { convex } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import { combineMatches } from "../lib/combine";
import { searchByMeaning } from "./search";

const BRANCH_NOTE =
  "Note: you are on a branch. In files it changed, only unchanged parts are found by meaning, and new files only by words. Read those files yourself if they matter.";

const WEAK_NOTE =
  "Note: no code is close in meaning to this question. What follows may have nothing to do with it, so check it, or say that you found nothing.";

/** Only given to a run when the project's index is ready (`canSearchByMeaning`). */
export const meaningTools = {
  searchByMeaning: defineTool({
    description:
      'Find code by what it does, when you don\'t know the names used in it: "where are payments handled", "how do we retry failed uploads". Returns short snippets with paths and line numbers, best first, and also counts matching words. For an exact name or text use searchFiles. Read a file before you edit it.',
    inputSchema: z.object({
      question: z
        .string()
        .trim()
        .min(1)
        .max(300)
        .describe('What the code does, e.g. "check the user\'s permissions"'),
    }),
    failureSummary: ({ question }) => `Failed to search for "${question}"`,
    run: async ({ question }, ctx) => {
      const [meaning, words] = await Promise.all([
        searchByMeaning({
          projectId: ctx.projectId,
          userId: ctx.userId,
          question,
          branchId: ctx.branchId,
        }).catch((error) => {
          // Shown to the model; the words are still worth having.
          if (error instanceof HttpError) return error.message;
          throw error;
        }),
        convex.query(api.system.searchFiles, {
          ...readArgs(ctx),
          query: question,
        }),
      ]);
      const failed = typeof meaning === "string";
      const found = combineMatches(failed ? [] : meaning, words);
      const paths = [...new Set(found.map(({ path }) => path))];
      const parts = [
        failed && `Searching by meaning didn't work: ${meaning} By words:`,
        !failed && meaning.length > 0 && !meaning.some(isMatch) && WEAK_NOTE,
        found.length > 0
          ? found.map(({ text }) => text).join("\n\n")
          : "Nothing found. Try other words, or look at listFiles.",
        ctx.branchId && BRANCH_NOTE,
      ];
      return {
        summary: `Searched for "${question}" (${paths.length} ${paths.length === 1 ? "file" : "files"})`,
        output: parts.filter(Boolean).join("\n\n"),
        paths,
      };
    },
  }),
} satisfies Record<string, AgentTool>;
