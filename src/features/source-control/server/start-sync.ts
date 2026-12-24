import "server-only";

import { inngest } from "@/inngest/client";
import { HttpError } from "@/lib/api/route";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { gitSyncRequested, type SyncOperation } from "./events";
import type { GithubReadAccess } from "./github";

/** Marks the project as syncing and queues the background job, or a 409. */
export const startSync = async ({
  projectId,
  userId,
  access = "user",
  operation,
  syncId,
}: {
  projectId: Id<"projects">;
  userId: string;
  access?: GithubReadAccess;
  operation: SyncOperation;
  /** The asking tab's name for it (see `use-started-syncs.ts`). */
  syncId?: string;
}) => {
  const started = await convex.mutation(api.git.startSync, {
    internalKey: getInternalKey(),
    projectId,
    operation: operation.kind === "pull" ? "pull" : "push",
    paths: operation.kind === "push" ? operation.paths : undefined,
    id: syncId,
  });
  if (!started) {
    throw new HttpError(409, "A push or pull is already running.");
  }
  try {
    await inngest.send(
      gitSyncRequested.create({ projectId, userId, access, operation }),
    );
  } catch (error) {
    // Clearing the flag must not hide why the send failed.
    await convex
      .mutation(api.git.failSync, {
        internalKey: getInternalKey(),
        projectId,
        error: "Couldn't start the sync. Try again.",
      })
      .catch(() => undefined);
    throw error;
  }
};
