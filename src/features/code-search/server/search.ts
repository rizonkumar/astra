import "server-only";

import { budgetStop } from "@/features/usage/server/budget";
import { inngest } from "@/inngest/client";
import { parseModelRef, toAiHttpError } from "@/lib/ai";
import { HttpError } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { INDEX_SETTINGS } from "../lib/status";
import { embedQuestion, resolveEmbedder } from "./embed";
import { indexDue } from "./events";
import { failSync } from "./sync";

export const MAX_QUESTION_CHARS = 500;

/** Starts bringing an index up to date, if it needs that and nobody is. */
export const startSync = async (
  projectId: Id<"projects">,
  userId: string,
  retry = false,
) => {
  const indexId = await convex.mutation(api.codeIndex.claim, {
    internalKey: getInternalKey(),
    projectId,
    userId,
    retry,
  });
  if (indexId) await sendSync(indexId);
  return indexId !== null;
};

/** Starts work on an index that is already marked as being worked on. */
export const sendSync = async (indexId: Id<"codeIndexes">) => {
  try {
    await inngest.send(indexDue.create({ indexId }));
  } catch (error) {
    await failSync(indexId, "Couldn't start indexing. Try again.").catch(
      (cause) => console.error("[code-index] couldn't mark it failed", cause),
    );
    throw error;
  }
};

/** Whether `userId` can search the project by meaning, with their own key. */
export const canSearchByMeaning = async (
  projectId: Id<"projects">,
  userId: string,
) => {
  try {
    const found = await convex.query(api.codeIndex.forSearch, {
      internalKey: getInternalKey(),
      projectId,
      userId,
    });
    if (!found?.index) return false;
    await resolveEmbedder(userId, found.index.modelRef);
    return true;
  } catch {
    // The run goes on with the text search alone.
    return false;
  }
};

/**
 * The code closest to a question. The question goes to the index's model with
 * the asker's own key, and counts in their usage.
 */
export const searchByMeaning = async ({
  projectId,
  userId,
  question,
  branchId,
  signal,
}: {
  projectId: Id<"projects">;
  userId: string;
  question: string;
  branchId?: Id<"branches">;
  signal?: AbortSignal;
}) => {
  const internalKey = getInternalKey();
  const found = await convex.query(api.codeIndex.forSearch, {
    internalKey,
    projectId,
    userId,
  });
  if (!found) throw new HttpError(404, "Project not found");
  const { index } = found;
  if (!index) throw new HttpError(409, "The index isn't ready yet.");

  const stop = await budgetStop(userId, index.modelRef);
  if (stop) throw new HttpError(402, stop);
  const embedder = await resolveEmbedder(userId, index.modelRef);
  let embedded: Awaited<ReturnType<typeof embedQuestion>>;
  try {
    embedded = await embedQuestion(embedder, question, signal);
  } catch (error) {
    throw toAiHttpError(
      error,
      parseModelRef(index.modelRef)?.provider,
      INDEX_SETTINGS,
    );
  }
  const hits = await convex.action(api.codeIndex.search, {
    internalKey,
    projectId,
    userId,
    indexId: index.id,
    branchId,
    ...embedded,
  });
  if (!hits) throw new HttpError(409, "The index changed. Search again.");
  if (index.behind) {
    // Not worth failing a search for; the regular check does it too.
    await startSync(projectId, userId).catch((error) =>
      console.warn("[code-index] couldn't start an update", error),
    );
  }
  return hits;
};
