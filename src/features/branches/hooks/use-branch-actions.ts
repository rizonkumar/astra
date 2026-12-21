"use client";

import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { useState } from "react";
import { toast } from "sonner";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/** What a merge refused on: the files main changed too. */
export interface MergeConflicts {
  message: string;
  paths: string[];
}

/** The user-facing text of a failed call. */
export const branchErrorText = (error: unknown) => {
  if (error instanceof ConvexError) {
    const data: unknown = error.data;
    if (typeof data === "string") return data;
    if (data && typeof data === "object" && "message" in data) {
      return String(data.message);
    }
  }
  return error instanceof Error ? error.message : "Something went wrong.";
};

/** The conflicts a merge was refused for, or null for any other failure. */
export const conflictsOf = (error: unknown): MergeConflicts | null => {
  if (!(error instanceof ConvexError)) return null;
  const data: unknown = error.data;
  if (
    data &&
    typeof data === "object" &&
    "code" in data &&
    data.code === "conflicts" &&
    "paths" in data &&
    Array.isArray(data.paths)
  ) {
    return {
      message: branchErrorText(error),
      paths: data.paths.map(String),
    };
  }
  return null;
};

type Busy = "merge" | "discard" | "pr" | null;

/**
 * Merge, discard and "Open pull request" for one branch, with toasts. A
 * merge refused for conflicts calls `onConflicts` instead of toasting.
 */
export const useBranchActions = (
  branchId: Id<"branches"> | null | undefined,
  { onConflicts }: { onConflicts?: (conflicts: MergeConflicts) => void } = {},
) => {
  const mergeBranch = useMutation(api.branches.merge);
  const discardBranch = useMutation(api.branches.discard);
  const [busy, setBusy] = useState<Busy>(null);

  const run = async <T>(
    kind: Exclude<Busy, null>,
    action: () => Promise<T>,
  ) => {
    if (!branchId || busy) return null;
    setBusy(kind);
    try {
      return await action();
    } finally {
      setBusy(null);
    }
  };

  const merge = () =>
    run("merge", async () => {
      try {
        const { changed } = await mergeBranch({ branchId: branchId! });
        toast.success(
          changed === 0
            ? "Merged. Main already had these changes."
            : `Merged ${changed} ${changed === 1 ? "file" : "files"} into main`,
        );
        return true;
      } catch (error) {
        const conflicts = conflictsOf(error);
        if (conflicts && onConflicts) onConflicts(conflicts);
        else toast.error(branchErrorText(error));
        return false;
      }
    });

  const discard = () =>
    run("discard", async () => {
      try {
        await discardBranch({ branchId: branchId! });
        toast.success("Discarded the branch's changes");
        return true;
      } catch (error) {
        toast.error(branchErrorText(error));
        return false;
      }
    });

  const openPullRequest = () =>
    run("pr", async () => {
      try {
        const response = await fetch("/api/branches/pull-request", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ branchId }),
        });
        const data = (await response.json().catch(() => null)) as {
          url?: string;
          number?: number;
          error?: string;
        } | null;
        if (!response.ok || !data?.url) {
          throw new Error(data?.error ?? "Couldn't open the pull request.");
        }
        toast.success(`Pull request #${data.number} is open`, {
          action: {
            label: "View",
            onClick: () => window.open(data.url, "_blank", "noopener"),
          },
        });
        return data;
      } catch (error) {
        toast.error(branchErrorText(error));
        return null;
      }
    });

  return { merge, discard, openPullRequest, busy };
};
