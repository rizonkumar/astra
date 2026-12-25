import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { query } from "./_generated/server";
import { sizeOf, takeBatch } from "./lib/batches";
import { searchSnippet, searchTerms } from "./lib/searchSnippet";
import { cutText } from "./lib/text";
import { listProjects } from "./projects";

/** Projects searched, the most recently changed first. */
const MAX_PROJECTS = 30;
/** Matching messages looked at per project, and threads returned. */
const MATCHES_PER_PROJECT = 12;
const MAX_RESULTS = 20;
/** Messages can be large: this keeps one search within a query's read limit. */
const SEARCH_BYTES = 8 * 1024 * 1024;
const MAX_QUERY_LENGTH = 200;

/**
 * Threads whose messages match the words typed, one result per thread. Only
 * projects the reader owns or is a member of are searched, each through the
 * index's project filter, so nothing from anywhere else is ever read; deleted
 * projects and threads are left out.
 */
export const messages = query({
  args: { query: v.string() },
  handler: async (ctx, args) => {
    const text = cutText(args.query.trim(), 0, MAX_QUERY_LENGTH);
    const empty = { results: [], partial: false };
    if (!(await ctx.auth.getUserIdentity())) return empty;
    if (text.length < 2 || searchTerms(text).length === 0) return empty;

    const all = await listProjects(ctx);
    const projects = [...all]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_PROJECTS);
    let partial = projects.length < all.length;
    const share = Math.floor(SEARCH_BYTES / Math.max(1, projects.length));
    let spare = 0;

    const perProject: {
      project: (typeof projects)[number];
      matches: { message: Doc<"messages">; thread: Doc<"conversations"> }[];
    }[] = [];
    const threads = new Map<Id<"conversations">, Doc<"conversations"> | null>();
    for (const project of projects) {
      const budget = share + spare;
      const { batch, done } = await takeBatch(
        ctx.db
          .query("messages")
          .withSearchIndex("search_content", (q) =>
            q.search("content", text).eq("projectId", project._id),
          ),
        MATCHES_PER_PROJECT,
        budget,
      );
      // What a quiet project didn't use goes to the ones after it.
      spare = done
        ? Math.max(
            0,
            budget - batch.reduce((sum, message) => sum + sizeOf(message), 0),
          )
        : 0;
      if (!done) partial = true;

      const matches: (typeof perProject)[number]["matches"] = [];
      const seen = new Set<Id<"conversations">>();
      for (const message of batch) {
        const id = message.conversationId;
        if (seen.has(id)) continue;
        let thread = threads.get(id);
        if (thread === undefined) {
          thread = await ctx.db.get(id);
          threads.set(id, thread);
        }
        if (
          !thread ||
          thread.deletedAt !== undefined ||
          thread.projectId !== project._id
        ) {
          continue;
        }
        seen.add(id);
        matches.push({ message, thread });
      }
      if (matches.length > 0) perProject.push({ project, matches });
    }

    // Each project's best match first: scores don't compare across searches.
    const ranked: {
      project: (typeof projects)[number];
      message: Doc<"messages">;
      thread: Doc<"conversations">;
    }[] = [];
    for (let rank = 0; rank < MATCHES_PER_PROJECT; rank++) {
      for (const { project, matches } of perProject) {
        if (matches[rank]) ranked.push({ project, ...matches[rank] });
      }
    }
    if (ranked.length > MAX_RESULTS) partial = true;

    return {
      partial,
      results: ranked
        .slice(0, MAX_RESULTS)
        .map(({ project, message, thread }) => ({
          messageId: message._id,
          conversationId: thread._id,
          projectId: project._id,
          title: thread.title,
          projectName: project.name,
          role: message.role,
          archived: thread.archivedAt !== undefined,
          snippet: searchSnippet(message.content, text),
        })),
    };
  },
});
