"use client";

import type { ConvexReactClient } from "convex/react";
import { useConvex, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";

import { useProjectAccess } from "@/features/members/hooks/use-project-access";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

type GitChanges = FunctionReturnType<typeof api.git.changes>;

/** One fetch per project revision, shared by every mounted consumer. */
const pending = new Map<
  Id<"projects">,
  { revision: string; changes: Promise<GitChanges> }
>();

const MAX_CACHED_PROJECTS = 8;

const fetchChanges = (
  convex: ConvexReactClient,
  projectId: Id<"projects">,
  revision: string,
) => {
  const cached = pending.get(projectId);
  if (cached?.revision === revision) return cached.changes;
  const changes = convex.action(api.git.changes, { projectId });
  // Re-insert so the Map's order is least-recently-fetched first.
  pending.delete(projectId);
  pending.set(projectId, { revision, changes });
  // Keep the cache bounded: one entry per project visited would pile up.
  while (pending.size > MAX_CACHED_PROJECTS) {
    const oldest = pending.keys().next().value;
    if (oldest === undefined) break;
    pending.delete(oldest);
  }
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
  const { isOwner, isLoading } = useProjectAccess(projectId);
  const status = useQuery(api.git.status, isOwner ? { projectId } : "skip");
  const [loaded, setLoaded] = useState<{
    projectId: Id<"projects">;
    changes: GitChanges;
  } | null>(null);
  const [failed, setFailed] = useState<{
    projectId: Id<"projects">;
    revision: string;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const revision = status?.connected ? status.revision : null;

  useEffect(() => {
    if (revision === null) return;
    let cancelled = false;
    fetchChanges(convex, projectId, revision).then(
      (changes) => {
        if (cancelled) return;
        setFailed(null);
        setLoaded({ projectId, changes });
      },
      (error: unknown) => {
        console.error("Failed to load source control changes", error);
        if (!cancelled) setFailed({ projectId, revision });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [convex, projectId, revision, attempt]);

  if (!isLoading && !isOwner) {
    return { connected: false as const, ownerOnly: true as const };
  }
  if (!status?.connected) return status;
  if (loaded?.projectId === projectId) {
    // A failed refresh keeps showing the previous list.
    return { ...status, changes: loaded.changes };
  }
  if (failed?.projectId === projectId && failed.revision === revision) {
    return {
      connected: false as const,
      loadError: true as const,
      retry: () => {
        setFailed(null);
        setAttempt((count) => count + 1);
      },
    };
  }
  return undefined;
};

export type GitStatus = NonNullable<ReturnType<typeof useGitStatus>>;
export type ConnectedGitStatus = Extract<GitStatus, { connected: true }>;
