"use client";

import type { ConvexReactClient } from "convex/react";
import { useConvex, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

type GitChanges = FunctionReturnType<typeof api.git.changes>;

/** One fetch per project revision, shared by every mounted consumer. */
const pending = new Map<
  Id<"projects">,
  { revision: string; changes: Promise<GitChanges> }
>();

const fetchChanges = (
  convex: ConvexReactClient,
  projectId: Id<"projects">,
  revision: string,
) => {
  const cached = pending.get(projectId);
  if (cached?.revision === revision) return cached.changes;
  const changes = convex.action(api.git.changes, { projectId });
  pending.set(projectId, { revision, changes });
  changes.catch(() => {
    if (pending.get(projectId)?.changes === changes) pending.delete(projectId);
  });
  return changes;
};

/**
 * The project's repository link and local changes; undefined while loading.
 * The link is reactive; changes are refetched whenever its `revision` moves
 * (the previous list stays visible meanwhile).
 */
export const useGitStatus = (projectId: Id<"projects">) => {
  const convex = useConvex();
  const status = useQuery(api.git.status, { projectId });
  const [loaded, setLoaded] = useState<{
    projectId: Id<"projects">;
    changes: GitChanges;
  } | null>(null);
  const revision = status?.connected ? status.revision : null;

  useEffect(() => {
    if (revision === null) return;
    let cancelled = false;
    fetchChanges(convex, projectId, revision).then(
      (changes) => {
        if (!cancelled) setLoaded({ projectId, changes });
      },
      (error: unknown) => {
        console.error("Failed to load source control changes", error);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [convex, projectId, revision]);

  if (!status?.connected) return status;
  if (loaded?.projectId !== projectId) return undefined;
  return { ...status, changes: loaded.changes };
};

export type GitStatus = NonNullable<ReturnType<typeof useGitStatus>>;
export type ConnectedGitStatus = Extract<GitStatus, { connected: true }>;
